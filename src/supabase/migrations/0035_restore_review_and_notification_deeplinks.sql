-- =============================================================================
-- ShelfHelp — 0035_restore_review_and_notification_deeplinks.sql
--
-- 1. Adds 'account_restore_ready' to notifications_type_check so Admin receives
--    an actionable, deep-linked alert (ref_type='profile', ref_id=student_id)
--    the moment a restricted student settles all charges and lost-book cases.
-- 2. Updates rpc_pay_reader_charges:
--    * Closes the split-payment loophole where paying a loss_fee first and a
--      separate fine second could silently auto-restore a restricted account.
--    * Populates ref_type / ref_id on both reader ('fines', v_uid) and admin
--      ('profile', v_uid) notifications for direct deep-linking.
--    * Emits 'account_restore_ready' to active admins when a restricted account
--      reaches debt = 0 and 0 unresolved lost items.
--    * Returns ready_for_restore alongside requires_staff_restore.
-- 3. Updates rpc_settle_counter_charge to mirror Path B loss_fee resolution
--    (stamping lost_resolved_at and waiving linked unpaid overdue_fine) and
--    prevent silent auto-unlock of restricted accounts at counter settlement.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Expand notifications.type constraint
-- -----------------------------------------------------------------------------
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications
  add constraint notifications_type_check
  check (type in (
    'handover', 'return', 'reminder',
    'reservation_ready', 'reservation_cancelled',
    'lost', 'general',
    'membership_activated', 'membership_terminated',
    'account_inactive', 'account_restored', 'account_restore_ready',
    'suggestion_rejected', 'suggestion_in_batch', 'suggestion_received',
    'wishlist_available', 'membership_expiring',
    'pickup_warning', 'payment_expired', 'hold_expired'
  ));

-- -----------------------------------------------------------------------------
-- 2. Update rpc_pay_reader_charges (deep-link refs + restore-ready alerts)
-- -----------------------------------------------------------------------------
create or replace function public.rpc_pay_reader_charges(
  p_charge_ids uuid[],
  p_method text default 'online'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid                 uuid := auth.uid();
  v_total_amount        integer := 0;
  v_charge              record;
  v_receipt_number      text;
  v_remaining_debt      integer;
  v_has_unresolved_lost boolean := false;
  v_paid_loss_fee       boolean := false;
  v_ready_for_restore   boolean := false;
  v_reader              record;
  v_event_key           text;
  v_paid_count          integer := 0;
begin
  if v_uid is null then
    return jsonb_build_object('success', false, 'error', 'UNAUTHORIZED');
  end if;
  if p_charge_ids is null or array_length(p_charge_ids, 1) = 0 then
    return jsonb_build_object('success', false, 'error', 'NO_CHARGES_SELECTED', 'message', 'Select at least one charge to pay.');
  end if;

  for v_charge in
    select * from public.charges
    where id = any(p_charge_ids) and uid = v_uid and status = 'unpaid'
    order by id
    for update
  loop
    v_total_amount := v_total_amount + v_charge.amount;
    v_paid_count := v_paid_count + 1;

    update public.charges
    set status = 'paid', paid_at = app_now(), updated_at = app_now()
    where id = v_charge.id;

    v_receipt_number := 'RCP-' || to_char(app_now(), 'YYYYMMDD') || '-' || upper(substring(gen_random_uuid()::text, 1, 6));
    insert into public.receipts (
      number, uid, amount, method, type, ref_type, ref_id, charge_id, notes, created_by_type
    ) values (
      v_receipt_number, v_uid, v_charge.amount, p_method, v_charge.type,
      'charge', v_charge.id, v_charge.id, 'Online library fine payment', 'system'
    );

    -- UC-18 Path B: paying loss_fee resolves the lost case & waives linked unpaid overdue_fine
    if v_charge.type = 'loss_fee' then
      v_paid_loss_fee := true;
      if v_charge.loan_item_id is not null then
        update public.loan_items
        set lost_resolved_at = coalesce(lost_resolved_at, app_now()),
            updated_at = app_now()
        where id = v_charge.loan_item_id
          and status = 'lost';

        update public.charges
        set status = 'waived',
            notes = coalesce(notes || ' · ', '') || 'Waived upon loss replacement settlement (UC-18 Path B)',
            updated_at = app_now()
        where loan_item_id = v_charge.loan_item_id
          and type = 'overdue_fine'
          and status = 'unpaid';
      end if;
    end if;
  end loop;

  if v_total_amount = 0 then
    return jsonb_build_object('success', false, 'error', 'NO_PAYABLE_CHARGES', 'message', 'No selected charges are currently payable.');
  end if;

  select coalesce(sum(amount), 0)::integer into v_remaining_debt
  from public.charges where uid = v_uid and status = 'unpaid';

  select exists (
    select 1 from public.loan_items
    where uid = v_uid and status = 'lost' and lost_resolved_at is null
  ) into v_has_unresolved_lost;

  -- Restricted accounts always require staff verification via UC-31 checklist before
  -- returning to active status (never silently auto-unlocked on online payment).
  update public.profiles
  set debt_outstanding = v_remaining_debt,
      updated_at = app_now()
  where id = v_uid
  returning * into v_reader;

  v_ready_for_restore := (
    v_reader.status = 'restricted'
    and v_remaining_debt = 0
    and not v_has_unresolved_lost
  );

  v_event_key := 'fine-payment:' || v_uid::text || ':' || extract(epoch from app_now())::bigint::text || ':' || v_total_amount::text;

  -- Reader notification (deep-linked to Fines / Paid Receipts)
  insert into public.notifications (uid, type, title, body, ref_type, ref_id, dedupe_key, created_by)
  values (
    v_uid,
    'general',
    'Fine payment completed',
    case
      when v_ready_for_restore then
        format('Your payment of %s VND was received. All balances and lost-book cases are settled — your account is now pending librarian verification to restore full access.', v_total_amount)
      when v_reader.status = 'restricted' then
        format('Your payment of %s VND was received. %s unpaid charge(s) remain before your restricted account can be reviewed for restoration.', v_total_amount, (select count(*) from public.charges where uid = v_uid and status = 'unpaid'))
      else
        format('Your payment of %s VND was successful. %s unpaid charge(s) remain.', v_total_amount, (select count(*) from public.charges where uid = v_uid and status = 'unpaid'))
    end,
    'fines',
    v_uid,
    v_event_key,
    v_uid
  )
  on conflict (uid, dedupe_key) where dedupe_key is not null do nothing;

  -- Admin notification (deep-linked to People -> Student detail drawer)
  insert into public.notifications (uid, type, title, body, ref_type, ref_id, dedupe_key, created_by)
  select
    admin_profile.id,
    case when v_ready_for_restore then 'account_restore_ready' else 'general' end,
    case
      when v_ready_for_restore then
        v_reader.full_name || ' is ready for account restoration'
      else
        v_reader.full_name || ' paid library fines'
    end,
    case
      when v_ready_for_restore then
        format('%s settled %s VND (%s charge(s)). Debt is now 0 VND with all lost-book cases resolved — review and restore in People.', v_reader.full_name, v_total_amount, v_paid_count)
      else
        format('%s paid %s VND for %s charge(s). Remaining debt: %s VND.', v_reader.full_name, v_total_amount, v_paid_count, v_remaining_debt)
    end,
    'profile',
    v_uid,
    v_event_key || ':admin',
    v_uid
  from public.profiles admin_profile
  where admin_profile.role = 'admin' and admin_profile.status = 'active'
  on conflict (uid, dedupe_key) where dedupe_key is not null do nothing;

  return jsonb_build_object(
    'success', true,
    'total_paid', v_total_amount,
    'remaining_debt', v_remaining_debt,
    'account_status', v_reader.status,
    'requires_staff_restore', v_reader.status = 'restricted',
    'ready_for_restore', v_ready_for_restore,
    'message', case
      when v_ready_for_restore and v_paid_loss_fee then
        'Loss replacement paid and overdue fine waived. Your account is now pending librarian verification for restoration.'
      when v_ready_for_restore then
        'All balances settled. Your account is now pending librarian verification for restoration.'
      when v_reader.status = 'restricted' then
        'Payment recorded. Resolve all remaining charges and lost-book cases to become eligible for restoration.'
      else
        'Fine payment completed successfully.'
    end
  );
end;
$$;

revoke execute on function public.rpc_pay_reader_charges(uuid[], text) from public, anon, authenticated;
grant execute on function public.rpc_pay_reader_charges(uuid[], text) to service_role;

-- -----------------------------------------------------------------------------
-- 3. Update rpc_settle_counter_charge for consistent Path B & restore readiness
-- -----------------------------------------------------------------------------
create or replace function public.rpc_settle_counter_charge(
  p_charge_id uuid,
  p_amount_collected integer,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_charge              record;
  v_receipt_number      text;
  v_change              integer := 0;
  v_remaining_debt      integer := 0;
  v_has_unresolved_lost boolean := false;
  v_reader              record;
  v_ready_for_restore   boolean := false;
begin
  if auth.uid() is null or not exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'admin'
      and status = 'active'
  ) then
    return jsonb_build_object('success', false, 'error', 'FORBIDDEN_ROLE');
  end if;

  select * into v_charge from public.charges where id = p_charge_id for update;
  if not found then
    return jsonb_build_object('success', false, 'error', 'Charge record not found');
  end if;

  if v_charge.status = 'paid' then
    return jsonb_build_object('success', false, 'error', 'Charge is already paid');
  end if;

  if p_amount_collected < v_charge.amount then
    return jsonb_build_object('success', false, 'error', 'Amount collected (' || p_amount_collected || ') is less than charge (' || v_charge.amount || ')');
  end if;

  v_change := p_amount_collected - v_charge.amount;

  update public.charges
  set status = 'paid',
      paid_at = app_now(),
      notes = coalesce(nullif(btrim(coalesce(p_notes, '')), ''), notes),
      updated_at = app_now()
  where id = p_charge_id;

  -- UC-18 Path B: settling a loss_fee at counter resolves the lost case & waives linked unpaid overdue_fine
  if v_charge.type = 'loss_fee' and v_charge.loan_item_id is not null then
    update public.loan_items
    set lost_resolved_at = coalesce(lost_resolved_at, app_now()),
        updated_at = app_now()
    where id = v_charge.loan_item_id
      and status = 'lost';

    update public.charges
    set status = 'waived',
        notes = coalesce(notes || ' · ', '') || 'Waived upon counter loss replacement settlement (UC-18 Path B)',
        updated_at = app_now()
    where loan_item_id = v_charge.loan_item_id
      and type = 'overdue_fine'
      and status = 'unpaid';
  end if;

  select coalesce(sum(amount), 0)::integer into v_remaining_debt
  from public.charges
  where uid = v_charge.uid and status = 'unpaid';

  select exists (
    select 1 from public.loan_items
    where uid = v_charge.uid and status = 'lost' and lost_resolved_at is null
  ) into v_has_unresolved_lost;

  update public.profiles
  set debt_outstanding = v_remaining_debt,
      updated_at = app_now()
  where id = v_charge.uid
  returning * into v_reader;

  v_ready_for_restore := (
    v_reader.status = 'restricted'
    and v_remaining_debt = 0
    and not v_has_unresolved_lost
  );

  v_receipt_number := 'RCP-' || to_char(app_now(), 'YYYYMMDD') || '-' || upper(substring(gen_random_uuid()::text, 1, 6));
  insert into public.receipts (
    number, uid, amount, method, type, ref_type, ref_id, charge_id, notes, created_by_type, created_by_id
  ) values (
    v_receipt_number, v_charge.uid, v_charge.amount, 'cash', v_charge.type, 'charge', p_charge_id, p_charge_id,
    p_notes, 'admin', auth.uid()
  );

  return jsonb_build_object(
    'success', true,
    'charge_id', p_charge_id,
    'student_id', v_charge.uid,
    'amount_paid', v_charge.amount,
    'amount_collected', p_amount_collected,
    'change', v_change,
    'remaining_debt', v_remaining_debt,
    'account_status', v_reader.status,
    'ready_for_restore', v_ready_for_restore,
    'receipt_number', v_receipt_number
  );
end;
$$;

revoke execute on function public.rpc_settle_counter_charge(uuid, integer, text) from public, anon, authenticated;
grant execute on function public.rpc_settle_counter_charge(uuid, integer, text) to service_role;

notify pgrst, 'reload schema';
