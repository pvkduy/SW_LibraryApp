-- =============================================================================
-- Migration 0037: Fix Active Sessions Revocation (UC-04 / UC-32)
--
-- Fixes three bugs in rpc_list_own_sessions_for_user,
-- rpc_revoke_own_session_for_user, and rpc_revoke_other_sessions_for_user:
--   1. Include `extensions` in `search_path` so `digest(..., 'sha256')` from
--      pgcrypto resolves in Supabase Postgres (where pgcrypto lives in schema
--      `extensions`), preventing HTTP 500 errors on session revocation.
--   2. Delete revoked rows from `auth.sessions` (after revoking their
--      `auth.refresh_tokens` and recording the audit log) so GoTrue
--      immediately invalidates the target device's `session_id` (`getUser()`
--      returns `session_not_found`) instead of letting Machine B stay active
--      until its 1-hour JWT expires.
--   3. Keep the caller's `p_current_session_id` (Machine A) strictly untouched
--      and anchor `is_current = true` first in the returned session list.
-- =============================================================================

create or replace function public.rpc_list_own_sessions_for_user(
  p_user_id uuid,
  p_current_session_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, extensions
as $$
declare
  v_sessions jsonb;
begin
  if p_user_id is null or p_current_session_id is null then
    return '[]'::jsonb;
  end if;

  select coalesce(
    jsonb_agg(
      row_to_json(item)::jsonb
      order by item.is_current desc, item.last_active_at desc
    ),
    '[]'::jsonb
  )
  into v_sessions
  from (
    select
      s.id,
      s.created_at,
      s.updated_at as last_active_at,
      case
        when s.ip is not null and family(s.ip) = 4
          then set_masklen(s.ip, 24)::text
        when s.ip is not null and family(s.ip) = 6
          then set_masklen(s.ip, 48)::text
        else null
      end as approximate_ip,
      left(coalesce(s.user_agent, ''), 256) as user_agent,
      s.id = p_current_session_id as is_current
    from auth.sessions s
    where s.user_id = p_user_id
      and (s.not_after is null or s.not_after > app_now())
      and (
        s.id = p_current_session_id
        or exists (
          select 1 from auth.refresh_tokens rt
          where rt.session_id = s.id
            and rt.user_id = p_user_id::text
            and not coalesce(rt.revoked, false)
        )
      )
  ) item;

  return v_sessions;
end;
$$;

create or replace function public.rpc_revoke_own_session_for_user(
  p_user_id uuid,
  p_session_id uuid,
  p_current_session_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, extensions
as $$
declare
  v_hash            text;
  v_session_found   boolean;
  v_revoked_tokens  integer := 0;
  v_deleted_session integer := 0;
begin
  if p_user_id is null or p_session_id is null or p_current_session_id is null then
    return jsonb_build_object(
      'success', false,
      'reason', 'VALIDATION_FAILED',
      'message', 'Valid user and session identifiers are required.'
    );
  end if;

  if p_session_id = p_current_session_id then
    return jsonb_build_object(
      'success', false,
      'reason', 'VALIDATION_FAILED',
      'message', 'The current session must be ended through sign out.'
    );
  end if;

  v_hash := encode(digest(p_session_id::text, 'sha256'), 'hex');

  select exists(
    select 1 from auth.sessions where id = p_session_id and user_id = p_user_id
  ) into v_session_found;

  if not v_session_found then
    if exists (
      select 1 from public.audit_logs a
      where a.actor = p_user_id
        and a.action = 'session_revoked'
        and a.entity_type = 'auth_session'
        and a.after ->> 'session_id_sha256' = v_hash
    ) then
      return jsonb_build_object(
        'success', true,
        'status', 'already_revoked',
        'session_id', p_session_id
      );
    end if;
    return jsonb_build_object(
      'success', false,
      'reason', 'NOT_FOUND',
      'message', 'Session not found.'
    );
  end if;

  update auth.refresh_tokens
  set revoked = true, updated_at = app_now()
  where session_id = p_session_id
    and user_id = p_user_id::text
    and not coalesce(revoked, false);
  get diagnostics v_revoked_tokens = row_count;

  delete from auth.sessions
  where id = p_session_id
    and user_id = p_user_id
    and id <> p_current_session_id;
  get diagnostics v_deleted_session = row_count;

  if not exists (
    select 1 from public.audit_logs a
    where a.actor = p_user_id
      and a.action = 'session_revoked'
      and a.entity_type = 'auth_session'
      and a.after ->> 'session_id_sha256' = v_hash
  ) then
    insert into public.audit_logs (actor, action, entity_type, after)
    values (
      p_user_id,
      'session_revoked',
      'auth_session',
      jsonb_build_object(
        'session_id_sha256', v_hash,
        'outcome', case when (v_revoked_tokens + v_deleted_session) > 0 then 'revoked' else 'already_revoked' end
      )
    );
  end if;

  return jsonb_build_object(
    'success', true,
    'status', case when (v_revoked_tokens + v_deleted_session) > 0 then 'revoked' else 'already_revoked' end,
    'session_id', p_session_id
  );
end;
$$;

create or replace function public.rpc_revoke_other_sessions_for_user(
  p_user_id uuid,
  p_current_session_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, extensions
as $$
declare
  v_session       record;
  v_revoked       integer := 0;
  v_revoked_Ids   jsonb := '[]'::jsonb;
  v_refresh_count integer;
  v_deleted_count integer;
begin
  if p_user_id is null or p_current_session_id is null then
    return jsonb_build_object(
      'success', false,
      'reason', 'VALIDATION_FAILED',
      'message', 'Valid user and current session identifiers are required.'
    );
  end if;

  for v_session in
    select distinct s.id as session_id
    from auth.sessions s
    where s.user_id = p_user_id
      and s.id is distinct from p_current_session_id
    union
    select distinct rt.session_id
    from auth.refresh_tokens rt
    where rt.user_id = p_user_id::text
      and rt.session_id is not null
      and rt.session_id is distinct from p_current_session_id
      and not coalesce(rt.revoked, false)
  loop
    update auth.refresh_tokens
    set revoked = true, updated_at = app_now()
    where session_id = v_session.session_id
      and user_id = p_user_id::text
      and not coalesce(revoked, false);
    get diagnostics v_refresh_count = row_count;

    delete from auth.sessions
    where id = v_session.session_id
      and user_id = p_user_id
      and id <> p_current_session_id;
    get diagnostics v_deleted_count = row_count;

    if (v_refresh_count + v_deleted_count) > 0 then
      insert into public.audit_logs (actor, action, entity_type, after)
      values (
        p_user_id,
        'session_revoked',
        'auth_session',
        jsonb_build_object(
          'session_id_sha256', encode(digest(v_session.session_id::text, 'sha256'), 'hex'),
          'outcome', 'revoked_bulk'
        )
      );
      v_revoked := v_revoked + 1;
      v_revoked_Ids := v_revoked_Ids || to_jsonb(v_session.session_id::text);
    end if;
  end loop;

  return jsonb_build_object(
    'success', true,
    'status', 'revoked',
    'revoked_count', v_revoked,
    'revoked_session_ids', v_revoked_Ids,
    'current_session_preserved', true
  );
end;
$$;

revoke execute on function public.rpc_list_own_sessions_for_user(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.rpc_revoke_own_session_for_user(uuid, uuid, uuid) from public, anon, authenticated;
revoke execute on function public.rpc_revoke_other_sessions_for_user(uuid, uuid) from public, anon, authenticated;
grant execute on function public.rpc_list_own_sessions_for_user(uuid, uuid) to service_role;
grant execute on function public.rpc_revoke_own_session_for_user(uuid, uuid, uuid) to service_role;
grant execute on function public.rpc_revoke_other_sessions_for_user(uuid, uuid) to service_role;
