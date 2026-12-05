-- =============================================================================
-- UC-04, UC-05 and UC-32: profiles, memberships and active sessions
-- =============================================================================

-- Fixed membership catalogue. Standard is a display-only entitlement baseline.
create table if not exists public.membership_plans (
  id            uuid primary key default gen_random_uuid(),
  tier          text not null unique check (tier in ('standard', 'yearly_premium')),
  name          text not null unique,
  price         integer not null check (price >= 0),
  duration_days integer not null check (duration_days > 0),
  privileges    jsonb not null,
  active        boolean not null default true,
  created_at    timestamptz not null default app_now(),
  updated_at    timestamptz not null default app_now(),
  constraint membership_plans_privileges_check check (
    jsonb_typeof(privileges) = 'object'
    and (privileges ->> 'max_items') ~ '^[0-9]+$'
    and jsonb_typeof(privileges -> 'loan_days_options') = 'array'
    and (privileges ->> 'renewals_per_loan') ~ '^[0-9]+$'
    and jsonb_typeof(privileges -> 'can_reserve') = 'boolean'
  )
);

drop trigger if exists trg_membership_plans_updated_at on public.membership_plans;
create trigger trg_membership_plans_updated_at
  before update on public.membership_plans
  for each row execute function public.set_updated_at();

insert into public.membership_plans (id, tier, name, price, duration_days, privileges)
values
  (
    'eeee1111-1111-4111-8111-111111111111',
    'standard',
    'Standard',
    0,
    36500,
    '{"max_items":3,"loan_days_options":[7],"renewals_per_loan":1,"can_reserve":false}'::jsonb
  ),
  (
    'eeee2222-2222-4222-8222-222222222222',
    'yearly_premium',
    'Academic Year Premium',
    150000,
    365,
    '{"max_items":7,"loan_days_options":[7,14],"renewals_per_loan":2,"can_reserve":true}'::jsonb
  )
on conflict (tier) do update set
  name = excluded.name,
  price = excluded.price,
  duration_days = excluded.duration_days,
  privileges = excluded.privileges,
  active = true;

create table if not exists public.memberships (
  id                  uuid primary key default gen_random_uuid(),
  uid                 uuid not null references public.profiles(id) on delete cascade,
  plan_id             uuid not null references public.membership_plans(id) on delete restrict,
  payment_id          uuid not null unique references public.payments(id) on delete restrict,
  receipt_id          uuid not null unique references public.receipts(id) on delete restrict,
  plan_name           text not null,
  price_paid          integer not null check (price_paid >= 0),
  privileges_snapshot jsonb not null,
  max_items           integer not null check (max_items > 0),
  loan_day_options    integer[] not null,
  renewals_per_loan   integer not null check (renewals_per_loan >= 0),
  can_reserve         boolean not null,
  start_date          timestamptz not null,
  end_date            timestamptz not null,
  terminated_at       timestamptz,
  created_at          timestamptz not null default app_now(),
  check (end_date > start_date)
);

create index if not exists memberships_uid_coverage_idx
  on public.memberships (uid, start_date, end_date);
create index if not exists memberships_active_uid_idx
  on public.memberships (uid, end_date)
  where terminated_at is null;
create unique index if not exists notifications_dedupe_key_idx
  on public.notifications (dedupe_key);

alter table public.membership_plans enable row level security;
alter table public.memberships enable row level security;

drop policy if exists membership_plans_select_authenticated on public.membership_plans;
create policy membership_plans_select_authenticated on public.membership_plans
  for select to authenticated
  using (active);

drop policy if exists memberships_select_own_or_admin on public.memberships;
create policy memberships_select_own_or_admin on public.memberships
  for select to authenticated
  using (uid = auth.uid() or public.is_admin());

revoke all on public.membership_plans from public, anon, authenticated;
revoke all on public.memberships from public, anon, authenticated;
grant select on public.membership_plans to authenticated;
grant select on public.memberships to authenticated;

-- Membership snapshots and their financial linkage are immutable. A future
-- administrative reversal may only set terminated_at.
create or replace function public.reject_membership_snapshot_mutation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Membership records are immutable' using errcode = '42501';
  end if;
  if (to_jsonb(new) - 'terminated_at')
     is distinct from (to_jsonb(old) - 'terminated_at') then
    raise exception 'Membership snapshot fields are immutable' using errcode = '42501';
  end if;
  if old.terminated_at is not null and new.terminated_at is distinct from old.terminated_at then
    raise exception 'A terminated membership cannot be modified' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_memberships_reject_mutation on public.memberships;
create trigger trg_memberships_reject_mutation
  before update or delete on public.memberships
  for each row execute function public.reject_membership_snapshot_mutation();

-- The pending payment carries a point-in-time copy of the plan so plan edits
-- cannot change the purchased entitlement or price before payment completion.
alter table public.payments
  add column if not exists membership_plan_id uuid references public.membership_plans(id) on delete restrict,
  add column if not exists membership_context jsonb;

alter table public.receipts
  add column if not exists status text not null default 'valid'
  check (status in ('valid', 'void', 'reversed'));

-- One server-side source for all entitlement decisions.
create or replace function public.resolve_entitlements(p_user_id uuid default auth.uid())
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_membership record;
  v_defaults   constant jsonb :=
    '{"tier":"standard","plan_name":"Standard","membership_status":"non_member","max_items":3,"loan_days_options":[7],"loan_day_options":[7],"renewals_per_loan":1,"renewals":1,"can_reserve":false}'::jsonb;
begin
  if p_user_id is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  if auth.uid() is distinct from p_user_id and not public.is_admin() then
    raise exception 'FORBIDDEN_ROLE' using errcode = '42501';
  end if;

  select m.*
  into v_membership
  from public.memberships m
  where m.uid = p_user_id
    and m.terminated_at is null
    and m.start_date <= app_now()
    and m.end_date >= app_now()
  order by m.end_date desc, m.created_at desc
  limit 1;

  if found then
    return jsonb_build_object(
      'tier', 'yearly_premium',
      'plan_name', v_membership.plan_name,
      'membership_status', 'active',
      'membership_id', v_membership.id,
      'start_date', v_membership.start_date,
      'end_date', v_membership.end_date,
      'max_items', v_membership.max_items,
      'loan_days_options', to_jsonb(v_membership.loan_day_options),
      'loan_day_options', to_jsonb(v_membership.loan_day_options),
      'renewals_per_loan', v_membership.renewals_per_loan,
      'renewals', v_membership.renewals_per_loan,
      'can_reserve', v_membership.can_reserve,
      'privileges_snapshot', v_membership.privileges_snapshot
    );
  end if;

  return v_defaults;
end;
$$;

revoke execute on function public.resolve_entitlements(uuid) from public, anon;
grant execute on function public.resolve_entitlements(uuid) to authenticated, service_role;

-- Create the online payment/order, enforcing account standing and the renewal
-- window while retaining an idempotent retry key.
create or replace function public.rpc_purchase_membership_for_user(
  p_user_id       uuid,
  p_plan_id       uuid,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile       record;
  v_plan          record;
  v_latest_end    timestamptz;
  v_start         timestamptz;
  v_end           timestamptz;
  v_existing      record;
  v_payment_id    uuid;
  v_context       jsonb;
begin
  perform set_config('request.jwt.claim.sub', p_user_id::text, true);

  if p_idempotency_key is null
     or length(btrim(p_idempotency_key)) < 8
     or length(p_idempotency_key) > 128 then
    return jsonb_build_object('success', false, 'reason', 'VALIDATION_FAILED', 'message', 'A valid idempotency key is required.');
  end if;

  select * into v_profile
  from public.profiles
  where id = p_user_id
  for update;

  if not found or v_profile.role <> 'student' or v_profile.status <> 'active' then
    return jsonb_build_object(
      'success', false,
      'reason', case when v_profile.status = 'restricted' then 'ACCOUNT_RESTRICTED' else 'ACCOUNT_NOT_ACTIVE' end,
      'message', 'Membership purchases require an active student account.'
    );
  end if;

  select * into v_existing
  from public.payments
  where uid = p_user_id
    and idempotency_key = p_idempotency_key
    and purpose = 'membership';

  if found then
    return jsonb_build_object(
      'success', true,
      'idempotent_replay', true,
      'payment_id', v_existing.id,
      'status', v_existing.status,
      'amount', v_existing.amount,
      'starts_at', v_existing.membership_context ->> 'start_date',
      'ends_at', v_existing.membership_context ->> 'end_date'
    );
  end if;

  select * into v_plan
  from public.membership_plans
  where id = p_plan_id and active;

  if not found or v_plan.tier <> 'yearly_premium' then
    return jsonb_build_object('success', false, 'reason', 'NOT_FOUND', 'message', 'The selected membership plan is not purchasable.');
  end if;

  -- Serialize purchases for one reader to prevent concurrent renewal races.
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));

  select max(m.end_date) into v_latest_end
  from public.memberships m
  where m.uid = p_user_id
    and m.terminated_at is null
    and m.end_date >= app_now();

  if v_latest_end is not null and v_latest_end > app_now() + interval '30 days' then
    return jsonb_build_object(
      'success', false,
      'reason', 'RENEWAL_NOT_ALLOWED',
      'message', 'Renewal is available starting 30 days before expiration.',
      'earliest_renewal_date', v_latest_end - interval '30 days',
      'current_end_date', v_latest_end
    );
  end if;

  v_start := case
    when v_latest_end is not null then v_latest_end + interval '1 second'
    else app_now()
  end;
  if extract(month from v_start) = 2 and extract(day from v_start) = 29 then
    v_end := (make_date(extract(year from v_start)::integer + 1, 3, 1)::timestamp + v_start::time)::timestamptz;
  else
    v_end := v_start + interval '1 year';
  end if;

  v_context := jsonb_build_object(
    'plan_id', v_plan.id,
    'plan_name', v_plan.name,
    'price', v_plan.price,
    'duration_days', v_plan.duration_days,
    'privileges', v_plan.privileges,
    'start_date', v_start,
    'end_date', v_end
  );

  insert into public.payments (
    uid, purpose, amount, method, status, provider, deadline,
    idempotency_key, membership_plan_id, membership_context
  )
  values (
    p_user_id, 'membership', v_plan.price, 'online', 'pending', 'simulated',
    app_now() + interval '30 minutes', p_idempotency_key, v_plan.id, v_context
  )
  returning id into v_payment_id;

  return jsonb_build_object(
    'success', true,
    'payment_id', v_payment_id,
    'status', 'pending',
    'amount', v_plan.price,
    'currency', 'VND',
    'plan_id', v_plan.id,
    'plan_name', v_plan.name,
    'starts_at', v_start,
    'ends_at', v_end,
    'privileges', v_plan.privileges,
    'deadline', app_now() + interval '30 minutes'
  );
end;
$$;

revoke execute on function public.rpc_purchase_membership_for_user(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.rpc_purchase_membership_for_user(uuid, uuid, text) to service_role;

-- Keep the old cart completion behavior intact under a private name.
alter function public.rpc_complete_simulated_payment(uuid, text)
  rename to rpc_complete_simulated_payment_cart_legacy;

create or replace function public.rpc_complete_membership_payment(
  p_payment_id uuid,
  p_outcome    text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid          uuid := auth.uid();
  v_payment      record;
  v_profile      record;
  v_membership   record;
  v_receipt      record;
  v_privileges   jsonb;
  v_receipt_no   text;
  v_loan_days    integer[];
  v_email        text;
begin
  select * into v_payment
  from public.payments
  where id = p_payment_id
  for update;

  if not found or v_payment.uid is distinct from v_uid or v_payment.purpose <> 'membership' then
    return jsonb_build_object('success', false, 'reason', 'NOT_FOUND', 'message', 'Membership payment not found.');
  end if;

  select * into v_membership from public.memberships where payment_id = p_payment_id;
  if found and v_payment.status = 'succeeded' then
    select id, number into v_receipt from public.receipts where id = v_membership.receipt_id;
    return jsonb_build_object(
      'success', true, 'idempotent_replay', true, 'status', 'succeeded',
      'membership_id', v_membership.id, 'receipt_id', v_receipt.id,
      'receipt_number', v_receipt.number, 'ends_at', v_membership.end_date
    );
  end if;

  if p_outcome in ('fail', 'cancel') then
    update public.payments
    set status = case p_outcome when 'fail' then 'failed' else 'cancelled' end
    where id = p_payment_id
      and status = 'pending';
    return jsonb_build_object(
      'success', p_outcome = 'cancel',
      'status', case p_outcome when 'fail' then 'failed' else 'cancelled' end,
      'reason', case p_outcome when 'fail' then 'VALIDATION_FAILED' else null end,
      'message', case p_outcome
        when 'fail' then 'Simulated payment declined.'
        else 'Membership payment cancelled.'
      end
    );
  end if;

  if p_outcome <> 'succeed' then
    return jsonb_build_object('success', false, 'reason', 'VALIDATION_FAILED', 'message', 'Unsupported payment outcome.');
  end if;
  if v_payment.status = 'cancelled' then
    return jsonb_build_object('success', false, 'reason', 'STATUS_CHANGED', 'message', 'This payment has been cancelled.');
  end if;
  if v_payment.deadline < app_now() then
    update public.payments set status = 'expired' where id = p_payment_id and status = 'pending';
    return jsonb_build_object('success', false, 'reason', 'PAYMENT_EXPIRED', 'message', 'Payment window has expired.');
  end if;

  select * into v_profile from public.profiles where id = v_uid for update;
  if not found or v_profile.role <> 'student' or v_profile.status <> 'active' then
    return jsonb_build_object(
      'success', false,
      'reason', case when v_profile.status = 'restricted' then 'ACCOUNT_RESTRICTED' else 'ACCOUNT_NOT_ACTIVE' end,
      'message', 'The account is not eligible for membership activation.'
    );
  end if;
  if v_payment.membership_context is null or v_payment.membership_plan_id is null then
    return jsonb_build_object('success', false, 'reason', 'STATUS_CHANGED', 'message', 'Membership payment details are missing.');
  end if;

  v_privileges := v_payment.membership_context -> 'privileges';
  select array_agg(value::integer)
  into v_loan_days
  from jsonb_array_elements_text(v_privileges -> 'loan_days_options') as value;

  v_receipt_no := 'MEM-' || to_char(app_now(), 'YYYYMMDD') || '-' || upper(substring(gen_random_uuid()::text, 1, 8));
  insert into public.receipts (
    number, uid, amount, method, type, ref_type, ref_id, status, notes, created_by_type
  )
  values (
    v_receipt_no, v_uid, v_payment.amount, 'online', 'membership',
    'payment', p_payment_id, 'valid',
    'Membership payment: ' || (v_payment.membership_context ->> 'plan_name'), 'system'
  )
  returning * into v_receipt;

  insert into public.memberships (
    uid, plan_id, payment_id, receipt_id, plan_name, price_paid,
    privileges_snapshot, max_items, loan_day_options, renewals_per_loan,
    can_reserve, start_date, end_date
  )
  values (
    v_uid, v_payment.membership_plan_id, p_payment_id, v_receipt.id,
    v_payment.membership_context ->> 'plan_name',
    (v_payment.membership_context ->> 'price')::integer,
    v_privileges,
    (v_privileges ->> 'max_items')::integer,
    v_loan_days,
    (v_privileges ->> 'renewals_per_loan')::integer,
    (v_privileges ->> 'can_reserve')::boolean,
    (v_payment.membership_context ->> 'start_date')::timestamptz,
    (v_payment.membership_context ->> 'end_date')::timestamptz
  )
  returning * into v_membership;

  update public.payments
  set status = 'succeeded', reference_code = v_receipt.number
  where id = p_payment_id;

  insert into public.notifications (uid, type, title, body, ref_type, ref_id, dedupe_key)
  values (
    v_uid, 'general', 'Premium membership activated',
    'Your ' || v_membership.plan_name || ' membership is active until ' ||
      to_char(v_membership.end_date, 'DD Mon YYYY') || '.',
    'membership', v_membership.id, 'membership-activated:' || v_membership.id::text
  )
  on conflict (uid, dedupe_key) where dedupe_key is not null do nothing;

  insert into public.notifications (uid, type, title, body, ref_type, ref_id, dedupe_key)
  select
    admin_profile.id,
    'general',
    v_profile.full_name || ' activated Premium membership',
    format('%s purchased %s for %s VND. Membership is valid until %s.', v_profile.full_name, v_membership.plan_name, v_payment.amount, to_char(v_membership.end_date, 'DD Mon YYYY')),
    'membership',
    v_membership.id,
    'membership-activated:' || v_membership.id::text || ':admin'
  from public.profiles admin_profile
  where admin_profile.role = 'admin' and admin_profile.status = 'active'
  on conflict (uid, dedupe_key) where dedupe_key is not null do nothing;

  select email into v_email from public.profiles where id = v_uid;
  insert into public.email_outbox ("to", template, payload, dedupe_key)
  values (
    v_email, 'membership_activated',
    jsonb_build_object(
      'membership_id', v_membership.id,
      'plan_name', v_membership.plan_name,
      'end_date', v_membership.end_date,
      'receipt_number', v_receipt.number,
      'privileges', v_membership.privileges_snapshot
    ),
    'membership-activated:' || v_membership.id::text
  )
  on conflict (dedupe_key) do nothing;

  return jsonb_build_object(
    'success', true,
    'status', 'succeeded',
    'membership_id', v_membership.id,
    'receipt_id', v_receipt.id,
    'receipt_number', v_receipt.number,
    'starts_at', v_membership.start_date,
    'ends_at', v_membership.end_date,
    'entitlements', public.resolve_entitlements(v_uid)
  );
end;
$$;

create or replace function public.rpc_complete_simulated_payment(
  p_payment_id uuid,
  p_outcome    text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_purpose text;
begin
  select purpose into v_purpose
  from public.payments
  where id = p_payment_id and uid = auth.uid();
  if not found then
    return jsonb_build_object('success', false, 'reason', 'NOT_FOUND', 'message', 'Payment not found.');
  end if;

  if v_purpose = 'membership' then
    return public.rpc_complete_membership_payment(p_payment_id, p_outcome);
  end if;
  return public.rpc_complete_simulated_payment_cart_legacy(p_payment_id, p_outcome);
end;
$$;

revoke execute on function public.rpc_complete_membership_payment(uuid, text) from public, anon, authenticated;
revoke execute on function public.rpc_complete_simulated_payment(uuid, text) from public, anon, authenticated;
grant execute on function public.rpc_complete_membership_payment(uuid, text) to service_role;
grant execute on function public.rpc_complete_simulated_payment(uuid, text) to service_role;

-- -----------------------------------------------------------------------------
-- UC-32: server-only access to GoTrue's auth session inventory.
-- -----------------------------------------------------------------------------

create or replace function public.rpc_list_own_sessions_for_user(
  p_user_id uuid,
  p_current_session_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_sessions jsonb;
begin
  if p_user_id is null or p_current_session_id is null then
    return '[]'::jsonb;
  end if;

  select coalesce(jsonb_agg(row_to_json(item)::jsonb order by item.last_active_at desc), '[]'::jsonb)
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
      and exists (
        select 1 from auth.refresh_tokens rt
        where rt.session_id = s.id
          and rt.user_id = p_user_id::text
          and not coalesce(rt.revoked, false)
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
set search_path = public, auth
as $$
declare
  v_hash          text := encode(digest(p_session_id::text, 'sha256'), 'hex');
  v_session_found boolean;
  v_revoked       integer := 0;
begin
  if p_session_id = p_current_session_id then
    return jsonb_build_object('success', false, 'reason', 'VALIDATION_FAILED', 'message', 'The current session must be ended through sign out.');
  end if;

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
        'success', true, 'status', 'already_revoked', 'session_id', p_session_id
      );
    end if;
    return jsonb_build_object('success', false, 'reason', 'NOT_FOUND', 'message', 'Session not found.');
  end if;

  update auth.refresh_tokens
  set revoked = true, updated_at = app_now()
  where session_id = p_session_id
    and user_id = p_user_id::text
    and not coalesce(revoked, false);
  get diagnostics v_revoked = row_count;

  if not exists (
    select 1 from public.audit_logs a
    where a.actor = p_user_id
      and a.action = 'session_revoked'
      and a.entity_type = 'auth_session'
      and a.after ->> 'session_id_sha256' = v_hash
  ) then
    insert into public.audit_logs (actor, action, entity_type, after)
    values (
      p_user_id, 'session_revoked', 'auth_session',
      jsonb_build_object(
        'session_id_sha256', v_hash,
        'outcome', case when v_revoked > 0 then 'revoked' else 'already_revoked' end
      )
    );
  end if;

  return jsonb_build_object(
    'success', true,
    'status', case when v_revoked > 0 then 'revoked' else 'already_revoked' end,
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
set search_path = public, auth
as $$
declare
  v_session       record;
  v_revoked       integer := 0;
  v_refresh_count integer;
begin
  for v_session in
    select distinct rt.session_id
    from auth.refresh_tokens rt
    where rt.user_id = p_user_id::text
      and rt.session_id is distinct from p_current_session_id
      and not coalesce(rt.revoked, false)
  loop
    update auth.refresh_tokens
    set revoked = true, updated_at = app_now()
    where session_id = v_session.session_id
      and user_id = p_user_id::text
      and not coalesce(revoked, false);
    get diagnostics v_refresh_count = row_count;

    if v_refresh_count > 0 then
      insert into public.audit_logs (actor, action, entity_type, after)
      values (
        p_user_id, 'session_revoked', 'auth_session',
        jsonb_build_object(
          'session_id_sha256', encode(digest(v_session.session_id::text, 'sha256'), 'hex'),
          'outcome', 'revoked_bulk'
        )
      );
      v_revoked := v_revoked + 1;
    end if;
  end loop;

  return jsonb_build_object(
    'success', true,
    'status', 'revoked',
    'revoked_count', v_revoked,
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

-- Private avatar bucket: owners may manage exactly their own directory.
drop policy if exists shelfhelp_avatars_owner_select on storage.objects;
create policy shelfhelp_avatars_owner_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists shelfhelp_avatars_owner_insert on storage.objects;
create policy shelfhelp_avatars_owner_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists shelfhelp_avatars_owner_update on storage.objects;
create policy shelfhelp_avatars_owner_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists shelfhelp_avatars_owner_delete on storage.objects;
create policy shelfhelp_avatars_owner_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

notify pgrst, 'reload schema';
