-- =============================================================================
-- ShelfHelp — 0029_auth_lockout_uc02.sql
-- Implements UC-02 §2.2.3 & §3.5: Server-side failed-attempt throttling and
-- temporary lockout (default: 5 failed attempts in 15 min -> 10 min lockout,
-- plus per-IP throttling across identifiers, with audit_logs entries).
-- =============================================================================

create table if not exists public.auth_login_attempts (
  key_type          text not null check (key_type in ('identifier', 'ip')),
  key_hash          text not null,
  failed_count      integer not null default 0 check (failed_count >= 0),
  window_started_at timestamptz not null default app_now(),
  locked_until      timestamptz,
  updated_at        timestamptz not null default app_now(),
  primary key (key_type, key_hash)
);

create index if not exists auth_login_attempts_locked_idx
  on public.auth_login_attempts (locked_until)
  where locked_until is not null;

-- Strictly server-only table: no client role may read or write lockout state
alter table public.auth_login_attempts enable row level security;
revoke all on public.auth_login_attempts from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 1. Check active lockout before verifying credentials (UC-02 §2.2.3 step 1)
-- -----------------------------------------------------------------------------
create or replace function public.rpc_auth_check_lockout(
  p_identifier_hash text,
  p_ip_hash         text default null,
  p_window_minutes  integer default 15
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now           timestamptz := app_now();
  v_id_row        record;
  v_ip_row        record;
  v_locked_until  timestamptz := null;
  v_retry_seconds integer := 0;
begin
  -- Inspect identifier lockout state
  select * into v_id_row
  from public.auth_login_attempts
  where key_type = 'identifier' and key_hash = p_identifier_hash
  for update;

  if found then
    if v_id_row.locked_until is not null and v_id_row.locked_until > v_now then
      v_locked_until := v_id_row.locked_until;
    elsif v_id_row.locked_until is not null and v_id_row.locked_until <= v_now then
      -- Lockout expired automatically (UC-02 §2.2.3 step 4)
      update public.auth_login_attempts
      set failed_count = 0,
          locked_until = null,
          window_started_at = v_now,
          updated_at = v_now
      where key_type = 'identifier' and key_hash = p_identifier_hash;

      insert into public.audit_logs (actor, action, entity_type, entity_id, before, after)
      values (
        null,
        'auth_lockout_expired',
        'auth',
        null,
        jsonb_build_object('key_hash', left(p_identifier_hash, 12), 'locked_until', v_id_row.locked_until),
        jsonb_build_object('expired_at', v_now)
      );
    elsif v_id_row.window_started_at + make_interval(mins => greatest(1, coalesce(p_window_minutes, 15))) <= v_now then
      update public.auth_login_attempts
      set failed_count = 0,
          window_started_at = v_now,
          updated_at = v_now
      where key_type = 'identifier' and key_hash = p_identifier_hash;
    end if;
  end if;

  -- Inspect per-IP lockout state
  if p_ip_hash is not null and btrim(p_ip_hash) <> '' then
    select * into v_ip_row
    from public.auth_login_attempts
    where key_type = 'ip' and key_hash = p_ip_hash
    for update;

    if found then
      if v_ip_row.locked_until is not null and v_ip_row.locked_until > v_now then
        if v_locked_until is null or v_ip_row.locked_until > v_locked_until then
          v_locked_until := v_ip_row.locked_until;
        end if;
      elsif v_ip_row.locked_until is not null and v_ip_row.locked_until <= v_now then
        update public.auth_login_attempts
        set failed_count = 0,
            locked_until = null,
            window_started_at = v_now,
            updated_at = v_now
        where key_type = 'ip' and key_hash = p_ip_hash;
      end if;
    end if;
  end if;

  if v_locked_until is not null then
    v_retry_seconds := greatest(1, ceil(extract(epoch from (v_locked_until - v_now)))::integer);
    return jsonb_build_object(
      'locked', true,
      'retry_after_seconds', v_retry_seconds,
      'locked_until', v_locked_until
    );
  end if;

  return jsonb_build_object(
    'locked', false,
    'retry_after_seconds', 0,
    'locked_until', null
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Record failed sign-in attempt & enforce lockout threshold (UC-02 §3.5)
-- -----------------------------------------------------------------------------
create or replace function public.rpc_auth_record_failure(
  p_identifier_hash  text,
  p_ip_hash          text default null,
  p_actor_id         uuid default null,
  p_max_attempts     integer default 5,
  p_window_minutes   integer default 15,
  p_lockout_minutes  integer default 10,
  p_ip_max_attempts  integer default 20
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now             timestamptz := app_now();
  v_max             integer := greatest(1, coalesce(p_max_attempts, 5));
  v_win_mins        integer := greatest(1, coalesce(p_window_minutes, 15));
  v_lock_mins       integer := greatest(1, coalesce(p_lockout_minutes, 10));
  v_ip_max          integer := greatest(1, coalesce(p_ip_max_attempts, 20));
  v_id_row          record;
  v_ip_row          record;
  v_next_id_count   integer := 1;
  v_next_ip_count   integer := 0;
  v_id_locked_until timestamptz := null;
  v_ip_locked_until timestamptz := null;
  v_locked_until    timestamptz := null;
  v_retry_seconds   integer := 0;
begin
  -- Upsert identifier counter
  insert into public.auth_login_attempts (key_type, key_hash, failed_count, window_started_at, locked_until, updated_at)
  values ('identifier', p_identifier_hash, 0, v_now, null, v_now)
  on conflict (key_type, key_hash) do nothing;

  select * into v_id_row
  from public.auth_login_attempts
  where key_type = 'identifier' and key_hash = p_identifier_hash
  for update;

  if v_id_row.locked_until is not null and v_id_row.locked_until > v_now then
    v_next_id_count := v_id_row.failed_count;
    v_id_locked_until := v_id_row.locked_until;
  else
    if v_id_row.locked_until is not null
       or v_id_row.window_started_at + make_interval(mins => v_win_mins) <= v_now then
      v_next_id_count := 1;
      update public.auth_login_attempts
      set failed_count = 1,
          window_started_at = v_now,
          locked_until = case when 1 >= v_max then v_now + make_interval(mins => v_lock_mins) else null end,
          updated_at = v_now
      where key_type = 'identifier' and key_hash = p_identifier_hash
      returning locked_until into v_id_locked_until;
    else
      v_next_id_count := v_id_row.failed_count + 1;
      update public.auth_login_attempts
      set failed_count = v_next_id_count,
          locked_until = case when v_next_id_count >= v_max then v_now + make_interval(mins => v_lock_mins) else null end,
          updated_at = v_now
      where key_type = 'identifier' and key_hash = p_identifier_hash
      returning locked_until into v_id_locked_until;
    end if;
  end if;

  -- Upsert per-IP counter (password spraying defense)
  if p_ip_hash is not null and btrim(p_ip_hash) <> '' then
    insert into public.auth_login_attempts (key_type, key_hash, failed_count, window_started_at, locked_until, updated_at)
    values ('ip', p_ip_hash, 0, v_now, null, v_now)
    on conflict (key_type, key_hash) do nothing;

    select * into v_ip_row
    from public.auth_login_attempts
    where key_type = 'ip' and key_hash = p_ip_hash
    for update;

    if v_ip_row.locked_until is not null and v_ip_row.locked_until > v_now then
      v_next_ip_count := v_ip_row.failed_count;
      v_ip_locked_until := v_ip_row.locked_until;
    elsif v_ip_row.locked_until is not null
          or v_ip_row.window_started_at + make_interval(mins => v_win_mins) <= v_now then
      v_next_ip_count := 1;
      update public.auth_login_attempts
      set failed_count = 1,
          window_started_at = v_now,
          locked_until = case when 1 >= v_ip_max then v_now + make_interval(mins => v_lock_mins) else null end,
          updated_at = v_now
      where key_type = 'ip' and key_hash = p_ip_hash
      returning locked_until into v_ip_locked_until;
    else
      v_next_ip_count := v_ip_row.failed_count + 1;
      update public.auth_login_attempts
      set failed_count = v_next_ip_count,
          locked_until = case when v_next_ip_count >= v_ip_max then v_now + make_interval(mins => v_lock_mins) else null end,
          updated_at = v_now
      where key_type = 'ip' and key_hash = p_ip_hash
      returning locked_until into v_ip_locked_until;
    end if;
  end if;

  v_locked_until := greatest(v_id_locked_until, v_ip_locked_until);

  -- Record security audit events without passwords or tokens (UC-02 §3.5)
  insert into public.audit_logs (actor, action, entity_type, entity_id, before, after)
  values (
    p_actor_id,
    'auth_login_failed',
    'auth',
    p_actor_id,
    null,
    jsonb_build_object(
      'key_hash', left(p_identifier_hash, 12),
      'failed_count', v_next_id_count,
      'max_attempts', v_max
    )
  );

  if v_locked_until is not null and v_locked_until > v_now then
    v_retry_seconds := greatest(1, ceil(extract(epoch from (v_locked_until - v_now)))::integer);
    insert into public.audit_logs (actor, action, entity_type, entity_id, before, after)
    values (
      p_actor_id,
      'auth_lockout_started',
      'auth',
      p_actor_id,
      null,
      jsonb_build_object(
        'key_hash', left(p_identifier_hash, 12),
        'locked_until', v_locked_until,
        'retry_after_seconds', v_retry_seconds
      )
    );
  end if;

  return jsonb_build_object(
    'locked', v_locked_until is not null and v_locked_until > v_now,
    'failed_count', v_next_id_count,
    'retry_after_seconds', v_retry_seconds,
    'locked_until', v_locked_until
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Clear lockout & failed attempts on sign-in success or password reset
-- -----------------------------------------------------------------------------
create or replace function public.rpc_auth_clear_lockout(
  p_identifier_hash text,
  p_ip_hash         text default null,
  p_actor_id        uuid default null,
  p_event           text default 'auth_login_succeeded'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := app_now();
begin
  delete from public.auth_login_attempts
  where key_type = 'identifier' and key_hash = p_identifier_hash;

  if p_ip_hash is not null and btrim(p_ip_hash) <> '' then
    update public.auth_login_attempts
    set failed_count = 0,
        locked_until = null,
        window_started_at = v_now,
        updated_at = v_now
    where key_type = 'ip' and key_hash = p_ip_hash;
  end if;

  insert into public.audit_logs (actor, action, entity_type, entity_id, before, after)
  values (
    p_actor_id,
    coalesce(nullif(btrim(p_event), ''), 'auth_login_succeeded'),
    'auth',
    p_actor_id,
    null,
    jsonb_build_object('key_hash', left(p_identifier_hash, 12), 'at', v_now)
  );

  return jsonb_build_object('success', true);
end;
$$;

-- Server-authoritative privileges (0012 convention)
revoke execute on function public.rpc_auth_check_lockout(text, text, integer) from public, anon, authenticated;
grant execute on function public.rpc_auth_check_lockout(text, text, integer) to service_role;

revoke execute on function public.rpc_auth_record_failure(text, text, uuid, integer, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.rpc_auth_record_failure(text, text, uuid, integer, integer, integer, integer) to service_role;

revoke execute on function public.rpc_auth_clear_lockout(text, text, uuid, text) from public, anon, authenticated;
grant execute on function public.rpc_auth_clear_lockout(text, text, uuid, text) to service_role;
