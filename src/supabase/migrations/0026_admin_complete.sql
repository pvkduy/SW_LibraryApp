-- =============================================================================
-- ShelfHelp — 0026_admin_complete.sql
-- Completes all remaining Admin backend schemas and server-authoritative RPCs:
--   * UC-23 (FR-RCPT-02..06): Manual receipts & general receipt reversals/refunds
--   * UC-24 / UC-25 (FR-SUGG-03..09): suggestion_groups, suggestions, batches,
--     batch_lines, batch_activity tables + full review/order/receive RPCs
--   * UC-27 (FR-ANLY-01, 02): get_dashboard_kpis & get_rankings RPCs
--   * UC-31 (FR-SET-03, FR-AUTH-07, FR-AUTH-08, FR-MEM-07, FR-MEM-10):
--     Student directory audit-on-open, Set Inactive checklist, Restore checklist,
--     and Counter Membership registration / renewal
-- =============================================================================

-- Ensure unique reversal constraint on receipts (FR-RCPT-05: reversed at most once)
create unique index if not exists receipts_reverses_receipt_id_uniq
  on public.receipts (reverses_receipt_id)
  where reverses_receipt_id is not null;

-- Expand notifications.type constraint to support membership, account lifecycle, and acquisition notices
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications
  add constraint notifications_type_check
  check (type in (
    'handover', 'return', 'reminder',
    'reservation_ready', 'reservation_cancelled',
    'lost', 'general',
    'membership_activated', 'membership_terminated',
    'account_inactive', 'account_restored',
    'suggestion_rejected', 'suggestion_in_batch', 'suggestion_received'
  ));

-- =============================================================================
-- 1. ACQUISITIONS & SUGGESTIONS SCHEMA (UC-24, UC-25)
-- =============================================================================

create table if not exists public.suggestion_groups (
  id                uuid primary key default gen_random_uuid(),
  canonical_title   text not null,
  canonical_author  text,
  isbn_norm         text,
  category          text,
  book_id           uuid references public.books (id) on delete set null,
  demand            integer not null default 0 check (demand >= 0),
  status            text not null default 'pending'
                      check (status in ('pending', 'in_batch', 'received', 'rejected')),
  rejection_reason  text,
  created_at        timestamptz not null default app_now(),
  updated_at        timestamptz not null default app_now()
);

create index if not exists suggestion_groups_status_demand_idx
  on public.suggestion_groups (status, demand desc, created_at desc);
create index if not exists suggestion_groups_isbn_idx
  on public.suggestion_groups (isbn_norm) where isbn_norm is not null;

drop trigger if exists trg_suggestion_groups_updated_at on public.suggestion_groups;
create trigger trg_suggestion_groups_updated_at
  before update on public.suggestion_groups
  for each row execute function public.set_updated_at();

create table if not exists public.suggestions (
  id                uuid primary key default gen_random_uuid(),
  uid               uuid not null references public.profiles (id) on delete cascade,
  group_id          uuid references public.suggestion_groups (id) on delete set null,
  title             text not null,
  author            text,
  isbn_norm         text,
  link              text,
  reason            text not null,
  status            text not null default 'pending'
                      check (status in ('pending', 'in_batch', 'received', 'rejected', 'withdrawn')),
  rejection_reason  text,
  created_at        timestamptz not null default app_now(),
  updated_at        timestamptz not null default app_now()
);

create index if not exists suggestions_group_idx on public.suggestions (group_id);
create index if not exists suggestions_uid_status_idx on public.suggestions (uid, status);

drop trigger if exists trg_suggestions_updated_at on public.suggestions;
create trigger trg_suggestions_updated_at
  before update on public.suggestions
  for each row execute function public.set_updated_at();

create table if not exists public.batches (
  id                      uuid primary key default gen_random_uuid(),
  name                    text not null,
  status                  text not null default 'draft'
                            check (status in ('draft', 'ordered', 'closed', 'cancelled')),
  expected_fulfillment_at timestamptz,
  created_by              uuid references public.profiles (id) on delete set null,
  ordered_at              timestamptz,
  closed_at               timestamptz,
  cancelled_at            timestamptz,
  cancellation_reason     text,
  created_at              timestamptz not null default app_now(),
  updated_at              timestamptz not null default app_now()
);

create index if not exists batches_status_created_idx on public.batches (status, created_at desc);

drop trigger if exists trg_batches_updated_at on public.batches;
create trigger trg_batches_updated_at
  before update on public.batches
  for each row execute function public.set_updated_at();

create table if not exists public.batch_lines (
  id                   uuid primary key default gen_random_uuid(),
  batch_id             uuid not null references public.batches (id) on delete cascade,
  suggestion_group_id  uuid references public.suggestion_groups (id) on delete set null,
  book_id              uuid references public.books (id) on delete set null,
  title                text not null,
  author               text,
  isbn13               text,
  qty_expected         integer not null check (qty_expected > 0),
  status               text not null default 'pending'
                         check (status in ('pending', 'received')),
  staging_location     text,
  discrepancy_note     text,
  received_by          uuid references public.profiles (id) on delete set null,
  received_at          timestamptz,
  created_at           timestamptz not null default app_now(),
  updated_at           timestamptz not null default app_now()
);

create index if not exists batch_lines_batch_idx on public.batch_lines (batch_id, created_at asc);

drop trigger if exists trg_batch_lines_updated_at on public.batch_lines;
create trigger trg_batch_lines_updated_at
  before update on public.batch_lines
  for each row execute function public.set_updated_at();

create table if not exists public.batch_activity (
  id            uuid primary key default gen_random_uuid(),
  batch_id      uuid not null references public.batches (id) on delete cascade,
  batch_line_id uuid references public.batch_lines (id) on delete set null,
  actor_id      uuid references public.profiles (id) on delete set null,
  actor_label   text not null default 'staff',
  action        text not null,
  details       text,
  at            timestamptz not null default app_now()
);

create index if not exists batch_activity_batch_at_idx on public.batch_activity (batch_id, at desc);

drop trigger if exists trg_batch_activity_reject_mutation on public.batch_activity;
create trigger trg_batch_activity_reject_mutation
  before update or delete on public.batch_activity
  for each row execute function public.reject_mutation();

-- RLS (deny-by-default; server-authoritative writes only)
alter table public.suggestion_groups enable row level security;
alter table public.suggestions enable row level security;
alter table public.batches enable row level security;
alter table public.batch_lines enable row level security;
alter table public.batch_activity enable row level security;

revoke all on public.suggestion_groups from public, anon, authenticated;
revoke all on public.suggestions from public, anon, authenticated;
revoke all on public.batches from public, anon, authenticated;
revoke all on public.batch_lines from public, anon, authenticated;
revoke all on public.batch_activity from public, anon, authenticated;

grant select on public.suggestion_groups to authenticated;
grant select on public.suggestions to authenticated;
grant select on public.batches to authenticated;
grant select on public.batch_lines to authenticated;
grant select on public.batch_activity to authenticated;

drop policy if exists suggestion_groups_select_admin on public.suggestion_groups;
create policy suggestion_groups_select_admin on public.suggestion_groups
  for select to authenticated
  using (public.is_admin() or exists (
    select 1 from public.suggestions s where s.group_id = suggestion_groups.id and s.uid = auth.uid()
  ));

drop policy if exists suggestions_select_own_or_admin on public.suggestions;
create policy suggestions_select_own_or_admin on public.suggestions
  for select to authenticated
  using (uid = auth.uid() or public.is_admin());

drop policy if exists batches_select_admin on public.batches;
create policy batches_select_admin on public.batches
  for select to authenticated
  using (public.is_admin());

drop policy if exists batch_lines_select_admin on public.batch_lines;
create policy batch_lines_select_admin on public.batch_lines
  for select to authenticated
  using (public.is_admin());

drop policy if exists batch_activity_select_admin on public.batch_activity;
create policy batch_activity_select_admin on public.batch_activity
  for select to authenticated
  using (public.is_admin());

-- =============================================================================
-- 2. UC-23 RECEIPTS RPCs (Manual Receipt & General Reversal/Refund)
-- =============================================================================

create or replace function public.rpc_create_manual_receipt_for_admin(
  p_admin_id uuid,
  p_uid uuid,
  p_amount integer,
  p_method text,
  p_type text,
  p_reason text,
  p_ref_type text default null,
  p_ref_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_method text;
  v_type text;
  v_number text;
  v_receipt record;
begin
  if not exists (
    select 1 from public.profiles
    where id = p_admin_id and role = 'admin' and status = 'active'
  ) then
    raise exception 'FORBIDDEN_ROLE' using errcode = '42501';
  end if;

  if not exists (select 1 from public.profiles where id = p_uid) then
    return jsonb_build_object('success', false, 'reason', 'NOT_FOUND', 'error', 'Selected student profile was not found.');
  end if;

  if p_amount is null or p_amount <= 0 then
    return jsonb_build_object('success', false, 'reason', 'VALIDATION_FAILED', 'error', 'Amount must be a positive integer.');
  end if;

  if length(coalesce(btrim(p_reason), '')) < 10 then
    return jsonb_build_object('success', false, 'reason', 'VALIDATION_FAILED', 'error', 'A mandatory explanation of at least 10 characters is required for a manual receipt.');
  end if;

  v_method := lower(coalesce(nullif(btrim(p_method), ''), 'cash'));
  if v_method not in ('cash', 'card', 'transfer', 'counter', 'online', 'ewallet', 'mobile_banking') then
    return jsonb_build_object('success', false, 'reason', 'VALIDATION_FAILED', 'error', 'Invalid payment method.');
  end if;

  v_type := lower(coalesce(nullif(btrim(p_type), ''), 'manual'));
  if v_type not in ('fine', 'damage', 'loss', 'borrow_fee', 'membership', 'overdue_fine', 'damage_fee', 'loss_fee', 'premium_fee', 'manual') then
    return jsonb_build_object('success', false, 'reason', 'VALIDATION_FAILED', 'error', 'Invalid receipt type.');
  end if;

  v_number := 'RCP-' || to_char(app_now(), 'YYYYMMDD') || '-M' || upper(substring(gen_random_uuid()::text, 1, 5));

  insert into public.receipts (
    number, uid, amount, method, type, ref_type, ref_id, manual,
    notes, status, created_by_type, created_by_id
  ) values (
    v_number, p_uid, p_amount, v_method, v_type,
    nullif(btrim(coalesce(p_ref_type, '')), ''), p_ref_id, true,
    btrim(p_reason), 'valid', 'admin', p_admin_id
  )
  returning * into v_receipt;

  insert into public.audit_logs (actor, action, entity_type, entity_id, before, after)
  values (
    p_admin_id,
    'create_manual_receipt',
    'receipt',
    v_receipt.id,
    null,
    jsonb_build_object(
      'number', v_receipt.number,
      'uid', p_uid,
      'amount', p_amount,
      'method', v_method,
      'type', v_type,
      'reason', btrim(p_reason)
    )
  );

  return jsonb_build_object(
    'success', true,
    'receipt_id', v_receipt.id,
    'number', v_receipt.number,
    'amount', v_receipt.amount,
    'manual', true
  );
end;
$$;

create or replace function public.rpc_reverse_receipt_for_admin(
  p_admin_id uuid,
  p_receipt_id uuid,
  p_reason_code text,
  p_notes text,
  p_waive_charge boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_orig record;
  v_loan record;
  v_membership record;
  v_charge_id uuid;
  v_rev_number text;
  v_rev record;
  v_remaining_debt integer := 0;
  v_membership_terminated boolean := false;
begin
  if not exists (
    select 1 from public.profiles
    where id = p_admin_id and role = 'admin' and status = 'active'
  ) then
    raise exception 'FORBIDDEN_ROLE' using errcode = '42501';
  end if;

  if p_reason_code is null or p_reason_code not in ('entry_error', 'refund_exception', 'lost_returned', 'cancellation') then
    return jsonb_build_object('success', false, 'reason', 'VALIDATION_FAILED', 'error', 'Select a valid reversal reason code.');
  end if;

  if coalesce(btrim(p_notes), '') = '' then
    return jsonb_build_object('success', false, 'reason', 'VALIDATION_FAILED', 'error', 'A mandatory explanation note is required for reversal.');
  end if;

  select * into v_orig from public.receipts where id = p_receipt_id for update;
  if not found then
    return jsonb_build_object('success', false, 'reason', 'NOT_FOUND', 'error', 'Receipt not found.');
  end if;

  if v_orig.type = 'reversal' or v_orig.amount <= 0 or v_orig.reverses_receipt_id is not null then
    return jsonb_build_object('success', false, 'reason', 'VALIDATION_FAILED', 'error', 'A reversal receipt cannot be reversed.');
  end if;

  if exists (select 1 from public.receipts where reverses_receipt_id = v_orig.id) then
    return jsonb_build_object('success', false, 'reason', 'STATUS_CHANGED', 'error', 'This receipt has already been reversed.');
  end if;

  -- FR-RCPT-05 / EC-26: Refuse borrow/premium fee reversal while loan is borrowed or overdue
  if v_orig.ref_type = 'loan_item' and v_orig.ref_id is not null
     and v_orig.type in ('borrow_fee', 'premium_fee') then
    select * into v_loan from public.loan_items where id = v_orig.ref_id;
    if found and v_loan.status in ('borrowed', 'overdue') then
      return jsonb_build_object(
        'success', false,
        'reason', 'STATUS_CHANGED',
        'error', 'Cannot reverse a borrow/premium fee while the loan is ' || v_loan.status || '. Issue a manual receipt instead.'
      );
    end if;
  end if;

  v_rev_number := 'RCP-' || to_char(app_now(), 'YYYYMMDD') || '-RV' || upper(substring(gen_random_uuid()::text, 1, 4));

  insert into public.receipts (
    number, uid, amount, method, type, ref_type, ref_id, charge_id,
    reverses_receipt_id, reason_code, notes, status, created_by_type, created_by_id
  ) values (
    v_rev_number, v_orig.uid, -v_orig.amount, v_orig.method, 'reversal',
    'receipt', v_orig.id, v_orig.charge_id, v_orig.id, p_reason_code,
    btrim(p_notes), 'valid', 'admin', p_admin_id
  )
  returning * into v_rev;

  -- Revert linked charge if any
  v_charge_id := coalesce(v_orig.charge_id, case when v_orig.ref_type = 'charge' then v_orig.ref_id else null end);
  if v_charge_id is not null then
    update public.charges
    set status = case when p_waive_charge then 'waived' else 'unpaid' end,
        paid_at = null,
        updated_at = app_now()
    where id = v_charge_id;

    select coalesce(sum(amount), 0) into v_remaining_debt
    from public.charges
    where uid = v_orig.uid and status = 'unpaid';

    update public.profiles
    set debt_outstanding = v_remaining_debt, updated_at = app_now()
    where id = v_orig.uid;
  end if;

  -- Mark linked online payment refunded if applicable
  if v_orig.ref_type = 'payment' and v_orig.ref_id is not null then
    update public.payments
    set status = 'refunded', updated_at = app_now()
    where id = v_orig.ref_id and status = 'succeeded';
  end if;

  -- FR-MEM-07: Terminate linked membership immediately (existing loans keep their due dates)
  select * into v_membership
  from public.memberships
  where receipt_id = v_orig.id and terminated_at is null
  for update;

  if found then
    update public.memberships
    set terminated_at = app_now()
    where id = v_membership.id;
    v_membership_terminated := true;

    insert into public.notifications (uid, type, title, body, ref_type, ref_id, created_by, dedupe_key)
    values (
      v_orig.uid,
      'membership_terminated',
      'Membership refunded and terminated',
      'Your ' || v_membership.plan_name || ' membership was refunded (Receipt ' || v_rev_number || '). Standard entitlements now apply; existing loans keep their due dates.',
      'membership',
      v_membership.id,
      p_admin_id,
      'membership_terminated:' || v_membership.id::text
    )
    on conflict (uid, dedupe_key) where dedupe_key is not null do nothing;
  end if;

  insert into public.audit_logs (actor, action, entity_type, entity_id, before, after)
  values (
    p_admin_id,
    'reverse_receipt',
    'receipt',
    v_orig.id,
    jsonb_build_object('number', v_orig.number, 'amount', v_orig.amount, 'type', v_orig.type),
    jsonb_build_object(
      'reversal_number', v_rev.number,
      'reversal_amount', v_rev.amount,
      'reason_code', p_reason_code,
      'notes', btrim(p_notes),
      'waive_charge', p_waive_charge,
      'membership_terminated', v_membership_terminated
    )
  );

  return jsonb_build_object(
    'success', true,
    'reversal_receipt_id', v_rev.id,
    'reversal_number', v_rev.number,
    'amount', v_rev.amount,
    'membership_terminated', v_membership_terminated
  );
end;
$$;

-- =============================================================================
-- 3. UC-31 PEOPLE & STUDENT ACCOUNT / COUNTER MEMBERSHIP RPCs
-- =============================================================================

create or replace function public.rpc_log_student_view_for_admin(
  p_admin_id uuid,
  p_student_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.profiles
    where id = p_admin_id and role = 'admin' and status = 'active'
  ) then
    raise exception 'FORBIDDEN_ROLE' using errcode = '42501';
  end if;

  if not exists (select 1 from public.profiles where id = p_student_id) then
    return jsonb_build_object('success', false, 'reason', 'NOT_FOUND', 'error', 'Student not found.');
  end if;

  insert into public.audit_logs (actor, action, entity_type, entity_id, before, after)
  values (
    p_admin_id,
    'view_student',
    'profile',
    p_student_id,
    null,
    jsonb_build_object('viewed_at', app_now())
  );

  return jsonb_build_object('success', true);
end;
$$;

create or replace function public.rpc_set_student_inactive_for_admin(
  p_admin_id uuid,
  p_student_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_student record;
  v_open_loans integer := 0;
  v_ready_res integer := 0;
  v_unpaid_debt integer := 0;
  v_blockers text[] := '{}';
  v_cancelled_res integer := 0;
  v_book_ids uuid[];
  v_bid uuid;
begin
  if not exists (
    select 1 from public.profiles
    where id = p_admin_id and role = 'admin' and status = 'active'
  ) then
    raise exception 'FORBIDDEN_ROLE' using errcode = '42501';
  end if;

  if coalesce(btrim(p_reason), '') = '' then
    return jsonb_build_object('success', false, 'reason', 'VALIDATION_FAILED', 'error', 'A mandatory reason is required to deactivate an account.');
  end if;

  select * into v_student from public.profiles where id = p_student_id for update;
  if not found or v_student.role <> 'student' then
    return jsonb_build_object('success', false, 'reason', 'NOT_FOUND', 'error', 'Student account not found.');
  end if;

  if v_student.status = 'inactive' then
    return jsonb_build_object('success', false, 'reason', 'STATUS_CHANGED', 'error', 'Student account is already inactive.');
  end if;

  -- POL-02 Inactivation checklist
  select count(*) into v_open_loans
  from public.loan_items
  where uid = p_student_id
    and status in ('awaiting_payment', 'payment_failed', 'ready_for_pickup', 'borrowed', 'overdue', 'lost');

  select count(*) into v_ready_res
  from public.reservations
  where uid = p_student_id and status = 'ready_for_pickup';

  select coalesce(sum(amount), 0) into v_unpaid_debt
  from public.charges
  where uid = p_student_id and status = 'unpaid';

  if v_open_loans > 0 then
    v_blockers := array_append(v_blockers, v_open_loans || ' open loan/request item(s) not returned or closed');
  end if;
  if v_ready_res > 0 then
    v_blockers := array_append(v_blockers, v_ready_res || ' ready-for-pickup reservation(s) must be resolved first');
  end if;
  if v_unpaid_debt > 0 then
    v_blockers := array_append(v_blockers, 'Unpaid balance of ' || v_unpaid_debt || ' VND must be settled first');
  end if;

  if array_length(v_blockers, 1) > 0 then
    return jsonb_build_object(
      'success', false,
      'reason', 'VALIDATION_FAILED',
      'error', 'Inactivation checklist failed: ' || array_to_string(v_blockers, '; '),
      'blockers', v_blockers
    );
  end if;

  -- Cancel waiting reservations, clear wishlist, end active membership, set inactive
  select array_agg(distinct book_id) into v_book_ids
  from public.reservations
  where uid = p_student_id and status = 'waiting';

  update public.reservations
  set status = 'cancelled',
      cancelled_by = p_admin_id,
      cancelled_at = app_now(),
      cancellation_reason = 'account_inactive',
      outcome = 'cancelled_account_inactive',
      queue_position = null,
      updated_at = app_now()
  where uid = p_student_id and status = 'waiting';
  get diagnostics v_cancelled_res = row_count;

  if v_book_ids is not null then
    foreach v_bid in array v_book_ids loop
      perform public.sync_book_queue_state(v_bid);
    end loop;
  end if;

  delete from public.wishlists where uid = p_student_id;

  update public.memberships
  set terminated_at = app_now()
  where uid = p_student_id and terminated_at is null and end_date > app_now();

  update public.profiles
  set status = 'inactive', updated_at = app_now()
  where id = p_student_id;

  insert into public.notifications (uid, type, title, body, ref_type, ref_id, created_by)
  values (
    p_student_id,
    'account_inactive',
    'Library account set to Inactive',
    'Your library account has been deactivated by staff. Reason: ' || btrim(p_reason),
    'profile',
    p_student_id,
    p_admin_id
  );

  insert into public.audit_logs (actor, action, entity_type, entity_id, before, after)
  values (
    p_admin_id,
    'set_student_inactive',
    'profile',
    p_student_id,
    jsonb_build_object('status', v_student.status),
    jsonb_build_object('status', 'inactive', 'reason', btrim(p_reason), 'cancelled_reservations', v_cancelled_res)
  );

  return jsonb_build_object(
    'success', true,
    'student_id', p_student_id,
    'status', 'inactive',
    'cancelled_reservations', v_cancelled_res
  );
end;
$$;

create or replace function public.rpc_restore_student_for_admin(
  p_admin_id uuid,
  p_student_id uuid,
  p_note text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_student record;
  v_unpaid_debt integer := 0;
  v_unresolved_lost integer := 0;
  v_blockers text[] := '{}';
begin
  if not exists (
    select 1 from public.profiles
    where id = p_admin_id and role = 'admin' and status = 'active'
  ) then
    raise exception 'FORBIDDEN_ROLE' using errcode = '42501';
  end if;

  if coalesce(btrim(p_note), '') = '' then
    return jsonb_build_object('success', false, 'reason', 'VALIDATION_FAILED', 'error', 'A mandatory restore note is required.');
  end if;

  select * into v_student from public.profiles where id = p_student_id for update;
  if not found or v_student.role <> 'student' then
    return jsonb_build_object('success', false, 'reason', 'NOT_FOUND', 'error', 'Student account not found.');
  end if;

  if v_student.status not in ('restricted', 'inactive') then
    return jsonb_build_object('success', false, 'reason', 'STATUS_CHANGED', 'error', 'Only restricted or inactive student accounts can be restored.');
  end if;

  if v_student.status = 'restricted' then
    select coalesce(sum(amount), 0) into v_unpaid_debt
    from public.charges
    where uid = p_student_id and status = 'unpaid';

    select count(*) into v_unresolved_lost
    from public.loan_items
    where uid = p_student_id and status = 'lost' and lost_resolved_at is null;

    if v_unpaid_debt > 0 then
      v_blockers := array_append(v_blockers, 'Unpaid charges remaining: ' || v_unpaid_debt || ' VND');
    end if;
    if v_unresolved_lost > 0 then
      v_blockers := array_append(v_blockers, v_unresolved_lost || ' unresolved lost loan item(s)');
    end if;

    if array_length(v_blockers, 1) > 0 then
      return jsonb_build_object(
        'success', false,
        'reason', 'VALIDATION_FAILED',
        'error', 'Restore checklist failed: ' || array_to_string(v_blockers, '; '),
        'blockers', v_blockers
      );
    end if;
  end if;

  update public.profiles
  set status = 'active', updated_at = app_now()
  where id = p_student_id;

  insert into public.notifications (uid, type, title, body, ref_type, ref_id, created_by)
  values (
    p_student_id,
    'account_restored',
    'Library account restored to Active',
    'Your library account has been restored by library staff. Note: ' || btrim(p_note),
    'profile',
    p_student_id,
    p_admin_id
  );

  insert into public.audit_logs (actor, action, entity_type, entity_id, before, after)
  values (
    p_admin_id,
    'restore_student',
    'profile',
    p_student_id,
    jsonb_build_object('status', v_student.status),
    jsonb_build_object('status', 'active', 'note', btrim(p_note))
  );

  return jsonb_build_object(
    'success', true,
    'student_id', p_student_id,
    'previous_status', v_student.status,
    'status', 'active'
  );
end;
$$;

create or replace function public.rpc_counter_membership_for_admin(
  p_admin_id uuid,
  p_student_id uuid,
  p_method text default 'cash',
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_student record;
  v_plan record;
  v_current record;
  v_start timestamptz;
  v_end timestamptz;
  v_method text;
  v_payment_id uuid;
  v_receipt_no text;
  v_receipt record;
  v_membership record;
  v_loan_days integer[];
begin
  if not exists (
    select 1 from public.profiles
    where id = p_admin_id and role = 'admin' and status = 'active'
  ) then
    raise exception 'FORBIDDEN_ROLE' using errcode = '42501';
  end if;

  v_method := lower(coalesce(nullif(btrim(p_method), ''), 'cash'));
  if v_method not in ('cash', 'transfer', 'card', 'counter') then
    return jsonb_build_object('success', false, 'reason', 'VALIDATION_FAILED', 'error', 'Counter payment method must be cash, transfer, card, or counter.');
  end if;

  select * into v_student from public.profiles where id = p_student_id for update;
  if not found or v_student.role <> 'student' then
    return jsonb_build_object('success', false, 'reason', 'NOT_FOUND', 'error', 'Student account not found.');
  end if;

  if v_student.status <> 'active' then
    return jsonb_build_object('success', false, 'reason', 'ACCOUNT_NOT_ACTIVE', 'error', 'Student account must be active to purchase or renew membership (current: ' || v_student.status || ').');
  end if;

  select * into v_plan
  from public.membership_plans
  where tier = 'yearly_premium' and active = true
  limit 1;

  if not found then
    return jsonb_build_object('success', false, 'reason', 'NOT_FOUND', 'error', 'Active Yearly Premium membership plan not found.');
  end if;

  -- Check existing active membership (DEC-42: renew only within 30 days before expiry or after expiry)
  select * into v_current
  from public.memberships
  where uid = p_student_id
    and terminated_at is null
    and end_date > app_now()
  order by end_date desc
  limit 1;

  if found then
    if v_current.end_date > app_now() + interval '30 days' then
      return jsonb_build_object(
        'success', false,
        'reason', 'VALIDATION_FAILED',
        'error', 'Student already has an active membership valid until ' || to_char(v_current.end_date at time zone 'Asia/Ho_Chi_Minh', 'DD/MM/YYYY') || '. Renewal opens within 30 days of expiry.'
      );
    end if;
    v_start := v_current.end_date;
  else
    v_start := app_now();
  end if;

  v_end := v_start + make_interval(days => v_plan.duration_days);

  select array_agg((val)::integer order by (val)::integer)
  into v_loan_days
  from jsonb_array_elements_text(v_plan.privileges -> 'loan_days_options') as val;

  insert into public.payments (
    uid, purpose, amount, method, status, provider, reference_code,
    membership_plan_id, membership_context, created_at, updated_at
  ) values (
    p_student_id, 'membership', v_plan.price, 'counter', 'succeeded', 'counter',
    'MEM-' || upper(substring(gen_random_uuid()::text, 1, 8)),
    v_plan.id,
    jsonb_build_object('plan_name', v_plan.name, 'price', v_plan.price, 'start_date', v_start, 'end_date', v_end),
    app_now(), app_now()
  )
  returning id into v_payment_id;

  v_receipt_no := 'RCP-' || to_char(app_now(), 'YYYYMMDD') || '-' || upper(substring(gen_random_uuid()::text, 1, 6));

  insert into public.receipts (
    number, uid, amount, method, type, ref_type, ref_id, status, notes, created_by_type, created_by_id
  ) values (
    v_receipt_no, p_student_id, v_plan.price, v_method, 'membership', 'payment', v_payment_id, 'valid',
    coalesce(nullif(btrim(coalesce(p_notes, '')), ''), 'Counter membership registration: ' || v_plan.name),
    'admin', p_admin_id
  )
  returning * into v_receipt;

  insert into public.memberships (
    uid, plan_id, payment_id, receipt_id, plan_name, price_paid,
    privileges_snapshot, max_items, loan_day_options, renewals_per_loan,
    can_reserve, start_date, end_date
  ) values (
    p_student_id, v_plan.id, v_payment_id, v_receipt.id, v_plan.name, v_plan.price,
    v_plan.privileges,
    (v_plan.privileges ->> 'max_items')::integer,
    coalesce(v_loan_days, array[7, 14]),
    (v_plan.privileges ->> 'renewals_per_loan')::integer,
    (v_plan.privileges ->> 'can_reserve')::boolean,
    v_start, v_end
  )
  returning * into v_membership;

  insert into public.notifications (uid, type, title, body, ref_type, ref_id, created_by, dedupe_key)
  values (
    p_student_id,
    'membership_activated',
    'Premium membership activated at counter',
    'Your ' || v_plan.name || ' membership is active until ' || to_char(v_end at time zone 'Asia/Ho_Chi_Minh', 'DD/MM/YYYY') || ' (Receipt ' || v_receipt_no || ').',
    'membership',
    v_membership.id,
    p_admin_id,
    'membership_activated:' || v_membership.id::text
  )
  on conflict (uid, dedupe_key) where dedupe_key is not null do nothing;

  insert into public.audit_logs (actor, action, entity_type, entity_id, before, after)
  values (
    p_admin_id,
    'counter_membership',
    'membership',
    v_membership.id,
    null,
    jsonb_build_object(
      'uid', p_student_id,
      'plan_name', v_plan.name,
      'price_paid', v_plan.price,
      'receipt_number', v_receipt_no,
      'start_date', v_start,
      'end_date', v_end
    )
  );

  return jsonb_build_object(
    'success', true,
    'membership_id', v_membership.id,
    'receipt_id', v_receipt.id,
    'receipt_number', v_receipt_no,
    'plan_name', v_plan.name,
    'price_paid', v_plan.price,
    'start_date', v_start,
    'end_date', v_end
  );
end;
$$;

-- =============================================================================
-- 4. UC-24 & UC-25 ACQUISITIONS RPCs (Suggestions & Batches)
-- =============================================================================

create or replace function public.rpc_reject_suggestion_group_for_admin(
  p_admin_id uuid,
  p_group_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_group record;
  v_req record;
  v_notified integer := 0;
begin
  if not exists (
    select 1 from public.profiles
    where id = p_admin_id and role = 'admin' and status = 'active'
  ) then
    raise exception 'FORBIDDEN_ROLE' using errcode = '42501';
  end if;

  if coalesce(btrim(p_reason), '') = '' then
    return jsonb_build_object('success', false, 'reason', 'VALIDATION_FAILED', 'error', 'A mandatory rejection justification is required.');
  end if;

  select * into v_group from public.suggestion_groups where id = p_group_id for update;
  if not found then
    return jsonb_build_object('success', false, 'reason', 'NOT_FOUND', 'error', 'Suggestion group not found.');
  end if;

  if v_group.status <> 'pending' then
    return jsonb_build_object('success', false, 'reason', 'STATUS_CHANGED', 'error', 'Only pending suggestion groups can be rejected (current: ' || v_group.status || ').');
  end if;

  update public.suggestion_groups
  set status = 'rejected', rejection_reason = btrim(p_reason), updated_at = app_now()
  where id = p_group_id;

  update public.suggestions
  set status = 'rejected', rejection_reason = btrim(p_reason), updated_at = app_now()
  where group_id = p_group_id and status = 'pending';

  for v_req in
    select distinct uid from public.suggestions where group_id = p_group_id and status = 'rejected'
  loop
    insert into public.notifications (uid, type, title, body, ref_type, ref_id, created_by, dedupe_key)
    values (
      v_req.uid,
      'suggestion_rejected',
      'Book suggestion not approved: ' || v_group.canonical_title,
      'Your suggestion for "' || v_group.canonical_title || '" was declined. Reason: ' || btrim(p_reason),
      'suggestion_group',
      p_group_id,
      p_admin_id,
      'suggestion_rejected:' || p_group_id::text || ':' || v_req.uid::text
    )
    on conflict (uid, dedupe_key) where dedupe_key is not null do nothing;
    v_notified := v_notified + 1;
  end loop;

  insert into public.audit_logs (actor, action, entity_type, entity_id, before, after)
  values (
    p_admin_id, 'reject_suggestion_group', 'suggestion_group', p_group_id,
    jsonb_build_object('status', v_group.status),
    jsonb_build_object('status', 'rejected', 'reason', btrim(p_reason), 'notified_requesters', v_notified)
  );

  return jsonb_build_object('success', true, 'group_id', p_group_id, 'status', 'rejected', 'notified', v_notified);
end;
$$;

create or replace function public.rpc_save_batch_for_admin(
  p_admin_id uuid,
  p_batch_id uuid default null,
  p_name text default null,
  p_expected_fulfillment_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin_name text;
  v_batch record;
begin
  select full_name into v_admin_name
  from public.profiles
  where id = p_admin_id and role = 'admin' and status = 'active';
  if not found then
    raise exception 'FORBIDDEN_ROLE' using errcode = '42501';
  end if;

  if coalesce(btrim(p_name), '') = '' then
    return jsonb_build_object('success', false, 'reason', 'VALIDATION_FAILED', 'error', 'Batch name is required.');
  end if;

  if p_batch_id is null then
    insert into public.batches (name, status, expected_fulfillment_at, created_by)
    values (btrim(p_name), 'draft', p_expected_fulfillment_at, p_admin_id)
    returning * into v_batch;

    insert into public.batch_activity (batch_id, actor_id, actor_label, action, details)
    values (v_batch.id, p_admin_id, coalesce(v_admin_name, 'Staff'), 'created', 'Created draft batch "' || v_batch.name || '"');
  else
    select * into v_batch from public.batches where id = p_batch_id for update;
    if not found then
      return jsonb_build_object('success', false, 'reason', 'NOT_FOUND', 'error', 'Batch not found.');
    end if;
    if v_batch.status <> 'draft' then
      return jsonb_build_object('success', false, 'reason', 'STATUS_CHANGED', 'error', 'Only draft batches can be edited.');
    end if;

    update public.batches
    set name = btrim(p_name),
        expected_fulfillment_at = p_expected_fulfillment_at,
        updated_at = app_now()
    where id = p_batch_id
    returning * into v_batch;

    insert into public.batch_activity (batch_id, actor_id, actor_label, action, details)
    values (v_batch.id, p_admin_id, coalesce(v_admin_name, 'Staff'), 'updated', 'Updated draft batch details');
  end if;

  return jsonb_build_object('success', true, 'batch_id', v_batch.id, 'name', v_batch.name, 'status', v_batch.status);
end;
$$;

create or replace function public.rpc_add_suggestion_to_batch_for_admin(
  p_admin_id uuid,
  p_group_id uuid,
  p_batch_id uuid,
  p_qty integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin_name text;
  v_group record;
  v_batch record;
  v_line record;
  v_req record;
begin
  select full_name into v_admin_name
  from public.profiles
  where id = p_admin_id and role = 'admin' and status = 'active';
  if not found then
    raise exception 'FORBIDDEN_ROLE' using errcode = '42501';
  end if;

  if p_qty is null or p_qty < 1 or p_qty > 500 then
    return jsonb_build_object('success', false, 'reason', 'VALIDATION_FAILED', 'error', 'Quantity must be between 1 and 500.');
  end if;

  select * into v_batch from public.batches where id = p_batch_id for update;
  if not found then
    return jsonb_build_object('success', false, 'reason', 'NOT_FOUND', 'error', 'Target batch not found.');
  end if;
  if v_batch.status <> 'draft' then
    return jsonb_build_object('success', false, 'reason', 'STATUS_CHANGED', 'error', 'Cannot add titles to an ordered or closed batch.');
  end if;

  select * into v_group from public.suggestion_groups where id = p_group_id for update;
  if not found then
    return jsonb_build_object('success', false, 'reason', 'NOT_FOUND', 'error', 'Suggestion group not found.');
  end if;
  if v_group.status not in ('pending', 'in_batch') then
    return jsonb_build_object('success', false, 'reason', 'STATUS_CHANGED', 'error', 'Cannot add a ' || v_group.status || ' suggestion group to a batch.');
  end if;

  select * into v_line
  from public.batch_lines
  where batch_id = p_batch_id and suggestion_group_id = p_group_id
  for update;

  if found then
    update public.batch_lines
    set qty_expected = p_qty, updated_at = app_now()
    where id = v_line.id
    returning * into v_line;
  else
    insert into public.batch_lines (
      batch_id, suggestion_group_id, book_id, title, author, isbn13, qty_expected, status
    ) values (
      p_batch_id, p_group_id, v_group.book_id, v_group.canonical_title,
      v_group.canonical_author, v_group.isbn_norm, p_qty, 'pending'
    )
    returning * into v_line;
  end if;

  update public.suggestion_groups
  set status = 'in_batch', updated_at = app_now()
  where id = p_group_id;

  update public.suggestions
  set status = 'in_batch', updated_at = app_now()
  where group_id = p_group_id and status = 'pending';

  for v_req in
    select distinct uid from public.suggestions where group_id = p_group_id and status = 'in_batch'
  loop
    insert into public.notifications (uid, type, title, body, ref_type, ref_id, created_by, dedupe_key)
    values (
      v_req.uid,
      'suggestion_in_batch',
      'Book suggestion approved for acquisition',
      'Your suggested title "' || v_group.canonical_title || '" has been added to acquisition batch "' || v_batch.name || '" (qty: ' || p_qty || ').',
      'suggestion_group',
      p_group_id,
      p_admin_id,
      'suggestion_in_batch:' || p_group_id::text || ':' || p_batch_id::text || ':' || v_req.uid::text
    )
    on conflict (uid, dedupe_key) where dedupe_key is not null do nothing;
  end loop;

  insert into public.batch_activity (batch_id, batch_line_id, actor_id, actor_label, action, details)
  values (
    p_batch_id, v_line.id, p_admin_id, coalesce(v_admin_name, 'Staff'),
    'line_added', 'Added "' || v_group.canonical_title || '" (qty: ' || p_qty || ')'
  );

  return jsonb_build_object('success', true, 'batch_line_id', v_line.id, 'batch_id', p_batch_id, 'qty_expected', p_qty);
end;
$$;

create or replace function public.rpc_update_batch_line_qty_for_admin(
  p_admin_id uuid,
  p_line_id uuid,
  p_qty integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin_name text;
  v_line record;
  v_batch record;
begin
  select full_name into v_admin_name
  from public.profiles
  where id = p_admin_id and role = 'admin' and status = 'active';
  if not found then
    raise exception 'FORBIDDEN_ROLE' using errcode = '42501';
  end if;

  select * into v_line from public.batch_lines where id = p_line_id for update;
  if not found then
    return jsonb_build_object('success', false, 'reason', 'NOT_FOUND', 'error', 'Batch line not found.');
  end if;

  select * into v_batch from public.batches where id = v_line.batch_id for update;
  if v_batch.status <> 'draft' then
    return jsonb_build_object('success', false, 'reason', 'STATUS_CHANGED', 'error', 'Batch lines are locked once a batch is marked ordered.');
  end if;

  if p_qty is null or p_qty <= 0 then
    delete from public.batch_lines where id = p_line_id;
    if v_line.suggestion_group_id is not null and not exists (
      select 1 from public.batch_lines where suggestion_group_id = v_line.suggestion_group_id
    ) then
      update public.suggestion_groups set status = 'pending', updated_at = app_now() where id = v_line.suggestion_group_id;
      update public.suggestions set status = 'pending', updated_at = app_now() where group_id = v_line.suggestion_group_id and status = 'in_batch';
    end if;

    insert into public.batch_activity (batch_id, actor_id, actor_label, action, details)
    values (v_batch.id, p_admin_id, coalesce(v_admin_name, 'Staff'), 'line_removed', 'Removed "' || v_line.title || '" from draft batch');

    return jsonb_build_object('success', true, 'removed', true);
  end if;

  update public.batch_lines set qty_expected = p_qty, updated_at = app_now() where id = p_line_id;
  insert into public.batch_activity (batch_id, batch_line_id, actor_id, actor_label, action, details)
  values (v_batch.id, p_line_id, p_admin_id, coalesce(v_admin_name, 'Staff'), 'qty_updated', 'Updated "' || v_line.title || '" qty to ' || p_qty);

  return jsonb_build_object('success', true, 'batch_line_id', p_line_id, 'qty_expected', p_qty);
end;
$$;

create or replace function public.rpc_mark_batch_ordered_for_admin(
  p_admin_id uuid,
  p_batch_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin_name text;
  v_batch record;
  v_line_count integer := 0;
begin
  select full_name into v_admin_name
  from public.profiles
  where id = p_admin_id and role = 'admin' and status = 'active';
  if not found then
    raise exception 'FORBIDDEN_ROLE' using errcode = '42501';
  end if;

  select * into v_batch from public.batches where id = p_batch_id for update;
  if not found then
    return jsonb_build_object('success', false, 'reason', 'NOT_FOUND', 'error', 'Batch not found.');
  end if;

  if v_batch.status <> 'draft' then
    return jsonb_build_object('success', false, 'reason', 'STATUS_CHANGED', 'error', 'Only draft batches can be marked ordered.');
  end if;

  select count(*) into v_line_count from public.batch_lines where batch_id = p_batch_id;
  if v_line_count = 0 then
    return jsonb_build_object('success', false, 'reason', 'VALIDATION_FAILED', 'error', 'Add at least one title to the batch before marking it ordered.');
  end if;

  update public.batches
  set status = 'ordered', ordered_at = app_now(), updated_at = app_now()
  where id = p_batch_id;

  insert into public.batch_activity (batch_id, actor_id, actor_label, action, details)
  values (p_batch_id, p_admin_id, coalesce(v_admin_name, 'Staff'), 'ordered', 'Marked batch ordered (' || v_line_count || ' title(s) locked)');

  insert into public.audit_logs (actor, action, entity_type, entity_id, before, after)
  values (p_admin_id, 'mark_batch_ordered', 'batch', p_batch_id, jsonb_build_object('status', 'draft'), jsonb_build_object('status', 'ordered', 'line_count', v_line_count));

  return jsonb_build_object('success', true, 'batch_id', p_batch_id, 'status', 'ordered');
end;
$$;

create or replace function public.rpc_cancel_batch_for_admin(
  p_admin_id uuid,
  p_batch_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin_name text;
  v_batch record;
  v_received_count integer := 0;
  v_group_ids uuid[];
  v_gid uuid;
begin
  select full_name into v_admin_name
  from public.profiles
  where id = p_admin_id and role = 'admin' and status = 'active';
  if not found then
    raise exception 'FORBIDDEN_ROLE' using errcode = '42501';
  end if;

  if coalesce(btrim(p_reason), '') = '' then
    return jsonb_build_object('success', false, 'reason', 'VALIDATION_FAILED', 'error', 'A mandatory reason is required to cancel a batch.');
  end if;

  select * into v_batch from public.batches where id = p_batch_id for update;
  if not found then
    return jsonb_build_object('success', false, 'reason', 'NOT_FOUND', 'error', 'Batch not found.');
  end if;

  if v_batch.status in ('closed', 'cancelled') then
    return jsonb_build_object('success', false, 'reason', 'STATUS_CHANGED', 'error', 'Cannot cancel a ' || v_batch.status || ' batch.');
  end if;

  select count(*) into v_received_count
  from public.batch_lines
  where batch_id = p_batch_id and status = 'received';

  if v_received_count > 0 then
    return jsonb_build_object('success', false, 'reason', 'STATUS_CHANGED', 'error', 'Cannot cancel a batch that already has received shipment lines.');
  end if;

  select array_agg(distinct suggestion_group_id) into v_group_ids
  from public.batch_lines
  where batch_id = p_batch_id and suggestion_group_id is not null;

  update public.batches
  set status = 'cancelled',
      cancellation_reason = btrim(p_reason),
      cancelled_at = app_now(),
      updated_at = app_now()
  where id = p_batch_id;

  -- Return linked suggestion groups to pending if not in another active batch
  if v_group_ids is not null then
    foreach v_gid in array v_group_ids loop
      if not exists (
        select 1
        from public.batch_lines bl
        join public.batches b on b.id = bl.batch_id
        where bl.suggestion_group_id = v_gid
          and b.id <> p_batch_id
          and b.status in ('draft', 'ordered')
      ) then
        update public.suggestion_groups
        set status = 'pending', updated_at = app_now()
        where id = v_gid and status = 'in_batch';

        update public.suggestions
        set status = 'pending', updated_at = app_now()
        where group_id = v_gid and status = 'in_batch';
      end if;
    end loop;
  end if;

  insert into public.batch_activity (batch_id, actor_id, actor_label, action, details)
  values (p_batch_id, p_admin_id, coalesce(v_admin_name, 'Staff'), 'cancelled', 'Batch cancelled. Reason: ' || btrim(p_reason));

  insert into public.audit_logs (actor, action, entity_type, entity_id, before, after)
  values (
    p_admin_id, 'cancel_batch', 'batch', p_batch_id,
    jsonb_build_object('status', v_batch.status),
    jsonb_build_object('status', 'cancelled', 'reason', btrim(p_reason))
  );

  return jsonb_build_object('success', true, 'batch_id', p_batch_id, 'status', 'cancelled');
end;
$$;

create or replace function public.rpc_receive_batch_line_for_admin(
  p_admin_id uuid,
  p_line_id uuid,
  p_staging_location text default null,
  p_discrepancy_note text default null,
  p_book_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin_name text;
  v_line record;
  v_batch record;
  v_book_id uuid;
  v_book_shelf text;
  v_copy_id uuid;
  v_barcode text;
  v_barcodes text[] := '{}';
  v_i integer;
  v_remaining integer := 0;
  v_batch_closed boolean := false;
  v_req record;
  v_waiting_res record;
  v_pickup_code text;
  v_promoted_count integer := 0;
  v_loc text;
begin
  select full_name into v_admin_name
  from public.profiles
  where id = p_admin_id and role = 'admin' and status = 'active';
  if not found then
    raise exception 'FORBIDDEN_ROLE' using errcode = '42501';
  end if;

  select * into v_line from public.batch_lines where id = p_line_id for update;
  if not found then
    return jsonb_build_object('success', false, 'reason', 'NOT_FOUND', 'error', 'Batch line not found.');
  end if;

  if v_line.status = 'received' then
    return jsonb_build_object('success', false, 'reason', 'STATUS_CHANGED', 'error', 'This batch line has already been received.');
  end if;

  select * into v_batch from public.batches where id = v_line.batch_id for update;
  if v_batch.status <> 'ordered' then
    return jsonb_build_object('success', false, 'reason', 'STATUS_CHANGED', 'error', 'Mark the batch as ordered before receiving shipment lines.');
  end if;

  -- Resolve or create catalog Book record
  v_book_id := coalesce(p_book_id, v_line.book_id);
  if v_book_id is null and v_line.isbn13 is not null then
    select id into v_book_id from public.books where isbn13 = v_line.isbn13 limit 1;
  end if;

  if v_book_id is not null then
    select shelf_location into v_book_shelf from public.books where id = v_book_id;
  end if;

  -- UC-25 §2.1 Step 4: target shelf staging location is optional (fallback to book shelf or STAGING)
  v_loc := coalesce(nullif(btrim(coalesce(p_staging_location, '')), ''), nullif(btrim(coalesce(v_book_shelf, '')), ''), 'STAGING');

  if v_book_id is null then
    insert into public.books (
      title, authors, isbn13, category, collection, replacement_price, shelf_location, status
    ) values (
      v_line.title,
      array[coalesce(nullif(btrim(coalesce(v_line.author, '')), ''), 'Unknown Author')],
      nullif(btrim(coalesce(v_line.isbn13, '')), ''),
      coalesce((select category from public.suggestion_groups where id = v_line.suggestion_group_id), 'General'),
      'standard',
      150000,
      v_loc,
      'active'
    )
    returning id into v_book_id;
  end if;

  -- Create copies via batch_receipt inventory transactions
  perform public.inventory_set_context(
    p_admin_id,
    'batch_receipt',
    'Received in batch "' || v_batch.name || '"' || case when coalesce(btrim(p_discrepancy_note), '') <> '' then ' · Note: ' || btrim(p_discrepancy_note) else '' end,
    'batch',
    v_batch.id
  );

  for v_i in 1..v_line.qty_expected loop
    v_barcode := public.next_copy_barcode(v_book_id);
    insert into public.copies (book_id, barcode, status, shelf_location, condition, source_type, source_ref)
    values (v_book_id, v_barcode, 'available', v_loc, 'good', 'batch_receipt', v_batch.id)
    returning id into v_copy_id;
    v_barcodes := array_append(v_barcodes, v_barcode);

    -- UC-25 §6.1 Extension Point: auto-promote next eligible waiting reservation
    select r.* into v_waiting_res
    from public.reservations r
    join public.profiles p on p.id = r.uid
    where r.book_id = v_book_id
      and r.status = 'waiting'
      and p.status = 'active'
      and p.debt_outstanding = 0
    order by r.created_at asc, r.id asc
    limit 1
    for update of r skip locked;

    if found then
      v_pickup_code := 'RES-' || upper(substring(gen_random_uuid()::text, 1, 6));
      update public.reservations
      set status = 'ready_for_pickup',
          copy_id = v_copy_id,
          hold_until = app_now() + interval '48 hours',
          pickup_code = v_pickup_code,
          queue_position = null,
          updated_at = app_now()
      where id = v_waiting_res.id;

      update public.copies
      set status = 'held',
          held_for_type = 'reservation',
          held_for_id = v_waiting_res.id,
          held_until = app_now() + interval '48 hours',
          updated_at = app_now()
      where id = v_copy_id;

      insert into public.notifications (uid, type, title, body, ref_type, ref_id, created_by, dedupe_key)
      values (
        v_waiting_res.uid,
        'reservation_ready',
        'Reserved book ready for pickup!',
        '"' || v_line.title || '" is now held for you at the Circulation Desk. Pickup code: ' || v_pickup_code || ' (valid 48h).',
        'reservation',
        v_waiting_res.id,
        p_admin_id,
        'res_ready_batch:' || v_waiting_res.id::text
      )
      on conflict (uid, dedupe_key) where dedupe_key is not null do nothing;

      v_promoted_count := v_promoted_count + 1;
    end if;
  end loop;

  perform public.sync_book_queue_state(v_book_id);

  update public.batch_lines
  set status = 'received',
      book_id = v_book_id,
      staging_location = v_loc,
      discrepancy_note = nullif(btrim(coalesce(p_discrepancy_note, '')), ''),
      received_by = p_admin_id,
      received_at = app_now(),
      updated_at = app_now()
  where id = p_line_id;

  if v_line.suggestion_group_id is not null then
    update public.suggestion_groups
    set status = 'received', book_id = v_book_id, updated_at = app_now()
    where id = v_line.suggestion_group_id;

    update public.suggestions
    set status = 'received', updated_at = app_now()
    where group_id = v_line.suggestion_group_id and status in ('pending', 'in_batch');

    for v_req in
      select distinct uid from public.suggestions where group_id = v_line.suggestion_group_id and status = 'received'
    loop
      insert into public.notifications (uid, type, title, body, ref_type, ref_id, created_by, dedupe_key)
      values (
        v_req.uid,
        'suggestion_received',
        'Suggested book is now available!',
        '"' || v_line.title || '" has arrived in the library (' || v_line.qty_expected || ' copy/copies at ' || v_loc || ').',
        'book',
        v_book_id,
        p_admin_id,
        'suggestion_received:' || v_line.suggestion_group_id::text || ':' || v_req.uid::text
      )
      on conflict (uid, dedupe_key) where dedupe_key is not null do nothing;
    end loop;
  end if;

  insert into public.batch_activity (batch_id, batch_line_id, actor_id, actor_label, action, details)
  values (
    v_batch.id, p_line_id, p_admin_id, coalesce(v_admin_name, 'Staff'),
    'line_received',
    'Received "' || v_line.title || '" (' || v_line.qty_expected || ' copy/copies at ' || v_loc || ')'
      || case when v_promoted_count > 0 then ' · Promoted ' || v_promoted_count || ' waiting reservation(s)' else '' end
      || case when coalesce(btrim(p_discrepancy_note), '') <> '' then ' — ' || btrim(p_discrepancy_note) else '' end
  );

  -- Auto-close batch if every row is received (FR-SUGG-08)
  select count(*) into v_remaining
  from public.batch_lines
  where batch_id = v_batch.id and status = 'pending';

  if v_remaining = 0 then
    update public.batches
    set status = 'closed', closed_at = app_now(), updated_at = app_now()
    where id = v_batch.id;
    v_batch_closed := true;

    insert into public.batch_activity (batch_id, actor_id, actor_label, action, details)
    values (v_batch.id, p_admin_id, coalesce(v_admin_name, 'Staff'), 'closed', 'All shipment lines received; batch automatically closed');
  end if;

  return jsonb_build_object(
    'success', true,
    'batch_line_id', p_line_id,
    'book_id', v_book_id,
    'copies_created', v_line.qty_expected,
    'barcodes', v_barcodes,
    'promoted_reservations', v_promoted_count,
    'batch_closed', v_batch_closed
  );
end;
$$;

create or replace function public.rpc_log_report_export_for_admin(
  p_admin_id uuid,
  p_module text,
  p_format text,
  p_date_range text,
  p_row_count integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.profiles
    where id = p_admin_id and role = 'admin' and status = 'active'
  ) then
    raise exception 'FORBIDDEN_ROLE' using errcode = '42501';
  end if;

  insert into public.audit_logs (actor, action, entity_type, entity_id, before, after)
  values (
    p_admin_id,
    'export_report',
    'report',
    p_admin_id,
    null,
    jsonb_build_object(
      'module', coalesce(p_module, 'unknown'),
      'format', coalesce(p_format, 'csv'),
      'date_range', coalesce(p_date_range, ''),
      'row_count', coalesce(p_row_count, 0),
      'exported_at', app_now()
    )
  );

  return jsonb_build_object('success', true);
end;
$$;

-- =============================================================================
-- 5. UC-27 ANALYTICS RPCs (get_dashboard_kpis & get_rankings)
-- =============================================================================

create or replace function public.get_dashboard_kpis(
  p_from timestamptz default (app_now() - interval '30 days'),
  p_to   timestamptz default app_now()
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_items_on_loan integer := 0;
  v_total_stock integer := 0;
  v_overdue_count integer := 0;
  v_damaged_copies integer := 0;
  v_lost_copies integer := 0;
  v_active_reservations integer := 0;
  v_premium_revenue integer := 0;
  v_fines_collected integer := 0;
  v_membership_revenue integer := 0;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN_ROLE' using errcode = '42501';
  end if;

  select
    count(*) filter (where status in ('borrowed', 'overdue')),
    count(*) filter (where status = 'overdue')
  into v_items_on_loan, v_overdue_count
  from public.loan_items;

  select
    count(*) filter (where status not in ('retired', 'lost')),
    count(*) filter (where status in ('damaged', 'under_repair')),
    count(*) filter (where status = 'lost')
  into v_total_stock, v_damaged_copies, v_lost_copies
  from public.copies;

  select count(*) into v_active_reservations
  from public.reservations
  where status in ('waiting', 'ready_for_pickup');

  -- Net signed revenue per category including linked reversals (DEC-41)
  select
    coalesce(sum(r.amount) filter (
      where r.type in ('borrow_fee', 'premium_fee')
         or (r.type = 'reversal' and orig.type in ('borrow_fee', 'premium_fee'))
    ), 0),
    coalesce(sum(r.amount) filter (
      where r.type in ('fine', 'overdue_fine', 'damage', 'damage_fee', 'loss', 'loss_fee')
         or (r.type = 'reversal' and orig.type in ('fine', 'overdue_fine', 'damage', 'damage_fee', 'loss', 'loss_fee'))
    ), 0),
    coalesce(sum(r.amount) filter (
      where r.type = 'membership'
         or (r.type = 'reversal' and orig.type = 'membership')
    ), 0)
  into v_premium_revenue, v_fines_collected, v_membership_revenue
  from public.receipts r
  left join public.receipts orig on orig.id = r.reverses_receipt_id
  where r.created_at >= p_from and r.created_at <= p_to;

  return jsonb_build_object(
    'items_on_loan', v_items_on_loan,
    'total_stock', v_total_stock,
    'overdue_count', v_overdue_count,
    'damaged_copies', v_damaged_copies,
    'lost_copies', v_lost_copies,
    'premium_loan_revenue', v_premium_revenue,
    'fines_collected', v_fines_collected,
    'membership_revenue', v_membership_revenue,
    'active_reservations', v_active_reservations
  );
end;
$$;

create or replace function public.get_rankings(
  p_from timestamptz default (app_now() - interval '30 days'),
  p_to   timestamptz default app_now()
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_top_titles jsonb := '[]'::jsonb;
  v_category_trends jsonb := '[]'::jsonb;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN_ROLE' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb)
  into v_top_titles
  from (
    select
      b.id as book_id,
      b.title,
      coalesce(array_to_string(b.authors, ', '), 'Unknown') as authors,
      coalesce(b.category, 'Uncategorized') as category,
      count(li.id)::integer as loan_count
    from public.loan_items li
    join public.books b on b.id = li.book_id
    where coalesce(li.handover_at, li.created_at) >= p_from
      and coalesce(li.handover_at, li.created_at) <= p_to
      and li.status in ('borrowed', 'overdue', 'returned', 'lost')
    group by b.id, b.title, b.authors, b.category
    order by loan_count desc, b.title asc
    limit 10
  ) t;

  select coalesce(jsonb_agg(row_to_json(c)), '[]'::jsonb)
  into v_category_trends
  from (
    select
      coalesce(b.category, 'Uncategorized') as category,
      to_char(date_trunc('month', coalesce(li.handover_at, li.created_at) at time zone 'Asia/Ho_Chi_Minh'), 'YYYY-MM') as month,
      count(li.id)::integer as loan_count
    from public.books b
    left join public.loan_items li
      on li.book_id = b.id
     and coalesce(li.handover_at, li.created_at) >= p_from
     and coalesce(li.handover_at, li.created_at) <= p_to
     and li.status in ('borrowed', 'overdue', 'returned', 'lost')
    where b.status = 'active'
    group by coalesce(b.category, 'Uncategorized'),
             to_char(date_trunc('month', coalesce(li.handover_at, li.created_at) at time zone 'Asia/Ho_Chi_Minh'), 'YYYY-MM')
    order by category asc, month asc nulls last
  ) c;

  return jsonb_build_object(
    'top_titles', v_top_titles,
    'category_trends', v_category_trends
  );
end;
$$;

-- =============================================================================
-- 6. SERVER-AUTHORITATIVE EXECUTE PERMISSIONS
-- =============================================================================

-- Mutation RPCs: service_role ONLY (invoked by Edge Functions)
revoke execute on function public.rpc_create_manual_receipt_for_admin(uuid, uuid, integer, text, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.rpc_create_manual_receipt_for_admin(uuid, uuid, integer, text, text, text, text, uuid) to service_role;

revoke execute on function public.rpc_reverse_receipt_for_admin(uuid, uuid, text, text, boolean) from public, anon, authenticated;
grant execute on function public.rpc_reverse_receipt_for_admin(uuid, uuid, text, text, boolean) to service_role;

revoke execute on function public.rpc_log_student_view_for_admin(uuid, uuid) from public, anon, authenticated;
grant execute on function public.rpc_log_student_view_for_admin(uuid, uuid) to service_role;

revoke execute on function public.rpc_set_student_inactive_for_admin(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.rpc_set_student_inactive_for_admin(uuid, uuid, text) to service_role;

revoke execute on function public.rpc_restore_student_for_admin(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.rpc_restore_student_for_admin(uuid, uuid, text) to service_role;

revoke execute on function public.rpc_counter_membership_for_admin(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.rpc_counter_membership_for_admin(uuid, uuid, text, text) to service_role;

revoke execute on function public.rpc_reject_suggestion_group_for_admin(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.rpc_reject_suggestion_group_for_admin(uuid, uuid, text) to service_role;

revoke execute on function public.rpc_save_batch_for_admin(uuid, uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.rpc_save_batch_for_admin(uuid, uuid, text, timestamptz) to service_role;

revoke execute on function public.rpc_add_suggestion_to_batch_for_admin(uuid, uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.rpc_add_suggestion_to_batch_for_admin(uuid, uuid, uuid, integer) to service_role;

revoke execute on function public.rpc_update_batch_line_qty_for_admin(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.rpc_update_batch_line_qty_for_admin(uuid, uuid, integer) to service_role;

revoke execute on function public.rpc_mark_batch_ordered_for_admin(uuid, uuid) from public, anon, authenticated;
grant execute on function public.rpc_mark_batch_ordered_for_admin(uuid, uuid) to service_role;

revoke execute on function public.rpc_cancel_batch_for_admin(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.rpc_cancel_batch_for_admin(uuid, uuid, text) to service_role;

revoke execute on function public.rpc_receive_batch_line_for_admin(uuid, uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function public.rpc_receive_batch_line_for_admin(uuid, uuid, text, text, uuid) to service_role;

revoke execute on function public.rpc_log_report_export_for_admin(uuid, text, text, text, integer) from public, anon, authenticated;
grant execute on function public.rpc_log_report_export_for_admin(uuid, text, text, text, integer) to service_role;

-- Read-only Analytics RPCs: authenticated (guarded by is_admin() inside function) + service_role
revoke execute on function public.get_dashboard_kpis(timestamptz, timestamptz) from public, anon;
grant execute on function public.get_dashboard_kpis(timestamptz, timestamptz) to authenticated, service_role;

revoke execute on function public.get_rankings(timestamptz, timestamptz) from public, anon;
grant execute on function public.get_rankings(timestamptz, timestamptz) to authenticated, service_role;
