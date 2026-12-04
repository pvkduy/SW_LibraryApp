-- =============================================================================
-- ShelfHelp — 0019_uc21_return_hardening.sql
-- Completes and hardens UC-21 (Process a book return):
--   * Preserves exact 11-parameter signature of rpc_process_return_with_evidence_for_admin
--   * Enforces server-side mandatory explanatory note when custom damage fee > 0 (DEC-38)
--   * Filters waiting reservation promotion to active students without duplicate active loans
--   * Returns rich response fields (copy_barcode, raw_fine, fine_capped, replacement_price,
--     promoted_reservation_id, promoted_pickup_code) for accurate UI & audit confirmation
--   * Writes descriptive inventory_transactions reasons per UC21.md §2.1 / §2.2.2 / §2.2.4
-- =============================================================================

create or replace function public.rpc_process_return_with_evidence_for_admin(
  p_admin_id uuid,
  p_copy_barcode text,
  p_condition_in text default 'good',
  p_damage_tier integer default 0,
  p_settle_now boolean default false,
  p_amount_collected integer default 0,
  p_condition_in_notes text default null,
  p_condition_in_media text[] default '{}',
  p_next_copy_status text default null,
  p_custom_damage_amount integer default null,
  p_allow_lost_recovery boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_copy record;
  v_book record;
  v_item record;
  v_overdue_days integer := 0;
  v_cap integer;
  v_raw_fine integer := 0;
  v_computed_fine integer := 0;
  v_fine_capped boolean := false;
  v_existing_paid_fine integer := 0;
  v_existing_unpaid_fine integer := 0;
  v_incremental_fine integer := 0;
  v_unpaid_fine_total integer := 0;
  v_damage_amount integer := 0;
  v_total_due_now integer := 0;
  v_fine_charge_id uuid;
  v_damage_charge_id uuid;
  v_receipt_number text;
  v_receipt_numbers text[] := '{}';
  v_change integer := 0;
  v_next_reservation record;
  v_target_copy_status text := 'available';
  v_pickup_code text;
  v_promoted_reservation_id uuid;
  v_remaining_debt integer := 0;
  v_has_other_lost boolean := false;
  v_is_lost_recovery boolean := false;
  v_waived_loss integer := 0;
  v_loss_receipt record;
  v_reversal_number text;
  v_chg record;
  v_effective_due timestamptz;
begin
  if not exists (
    select 1 from public.profiles
    where id = p_admin_id and role = 'admin' and status = 'active'
  ) then
    raise exception 'FORBIDDEN_ROLE' using errcode = '42501';
  end if;

  perform set_config('request.jwt.claim.sub', p_admin_id::text, true);

  if p_condition_in is null or p_condition_in not in ('good', 'fair', 'poor', 'damaged') then
    return jsonb_build_object(
      'success', false,
      'reason', 'VALIDATION_FAILED',
      'error', 'Incoming condition must be good, fair, poor, or damaged.'
    );
  end if;

  if p_custom_damage_amount is not null and p_custom_damage_amount > 0
     and coalesce(btrim(p_condition_in_notes), '') = '' then
    return jsonb_build_object(
      'success', false,
      'reason', 'VALIDATION_FAILED',
      'error', 'Custom damage fee requires a mandatory explanatory condition note.'
    );
  end if;

  -- 1. Lock copy row (concurrency & idempotency guard per UC-21 §3.4)
  select * into v_copy from public.copies where barcode = p_copy_barcode for update;
  if not found then
    return jsonb_build_object(
      'success', false,
      'reason', 'NOT_FOUND',
      'error', 'Copy "' || p_copy_barcode || '" was not found in the library catalog.'
    );
  end if;

  -- 2. Lock active (or lost if Path A recovery enabled) loan item
  select * into v_item
  from public.loan_items
  where copy_id = v_copy.id
    and (
      status in ('borrowed', 'overdue')
      or (p_allow_lost_recovery and status = 'lost')
    )
  order by created_at desc
  limit 1
  for update;

  if not found then
    return jsonb_build_object(
      'success', false,
      'reason', 'NOT_AVAILABLE',
      'error', 'Copy "' || p_copy_barcode || '" is currently marked as ' || v_copy.status || '. No active borrowed loan found for this copy.'
    );
  end if;

  v_is_lost_recovery := (v_item.status = 'lost');
  select * into v_book from public.books where id = v_item.book_id;
  v_effective_due := coalesce(v_item.due_at, v_item.due_date);

  -- 3. Reconciled & capped overdue fine calculation (UC-21 §2.2.1 & §3.2)
  if v_effective_due is not null and app_now() > v_effective_due then
    if v_is_lost_recovery and v_item.lost_at is not null then
      v_overdue_days := greatest(
        0,
        ((v_item.lost_at at time zone 'Asia/Ho_Chi_Minh')::date - (v_effective_due at time zone 'Asia/Ho_Chi_Minh')::date)
      );
    else
      v_overdue_days := greatest(
        1,
        ((app_now() at time zone 'Asia/Ho_Chi_Minh')::date - (v_effective_due at time zone 'Asia/Ho_Chi_Minh')::date)
      );
    end if;
    v_raw_fine := v_overdue_days * 5000;
    v_computed_fine := v_raw_fine;
    v_cap := nullif(coalesce(v_book.replacement_price, 0), 0);
    if v_cap is not null and v_computed_fine > v_cap then
      v_computed_fine := v_cap;
      v_fine_capped := true;
    end if;
  end if;

  select
    coalesce(sum(amount) filter (where status = 'paid'), 0),
    coalesce(sum(amount) filter (where status = 'unpaid'), 0)
  into v_existing_paid_fine, v_existing_unpaid_fine
  from public.charges
  where loan_item_id = v_item.id
    and type = 'overdue_fine';

  v_incremental_fine := greatest(0, v_computed_fine - v_existing_paid_fine - v_existing_unpaid_fine);
  v_unpaid_fine_total := v_existing_unpaid_fine + v_incremental_fine;

  -- 4. Damage fee calculation (tier or custom capped at replacement_price, UC-21 §2.2.2)
  if p_custom_damage_amount is not null and p_custom_damage_amount > 0 then
    v_damage_amount := p_custom_damage_amount;
    v_cap := nullif(coalesce(v_book.replacement_price, 0), 0);
    if v_cap is not null then
      v_damage_amount := least(v_damage_amount, v_cap);
    end if;
  elsif coalesce(p_damage_tier, 0) > 0 and coalesce(v_book.replacement_price, 0) > 0 then
    v_damage_amount := round((v_book.replacement_price * p_damage_tier)::numeric / 100)::integer;
  end if;

  -- Determine target copy status (independent of replacement_price)
  if p_next_copy_status in ('available', 'damaged', 'under_repair') then
    v_target_copy_status := p_next_copy_status;
    if p_condition_in = 'damaged' and v_target_copy_status = 'available' then
      v_target_copy_status := 'damaged';
    end if;
  elsif p_condition_in = 'damaged' or coalesce(p_damage_tier, 0) >= 30 then
    v_target_copy_status := 'damaged';
  else
    v_target_copy_status := 'available';
  end if;

  v_total_due_now := v_unpaid_fine_total + v_damage_amount;

  if p_settle_now and v_total_due_now > 0 and p_amount_collected < v_total_due_now then
    return jsonb_build_object(
      'success', false,
      'reason', 'VALIDATION_FAILED',
      'error', 'Collected amount (' || p_amount_collected || ' VND) is less than total charges due (' || v_total_due_now || ' VND).'
    );
  end if;

  -- 5. Path A Lost Recovery: waive unpaid loss_fee or reverse paid loss_fee within 90d
  if v_is_lost_recovery then
    with waived as (
      update public.charges
      set status = 'waived', updated_at = app_now()
      where loan_item_id = v_item.id and type = 'loss_fee' and status = 'unpaid'
      returning amount
    )
    select coalesce(sum(amount), 0) into v_waived_loss from waived;

    select * into v_loss_receipt
    from public.receipts
    where uid = v_item.uid
      and type in ('loss', 'loss_fee')
      and amount > 0
      and created_at >= app_now() - interval '90 days'
      and (ref_id = v_item.id or ref_id in (
        select id from public.charges where loan_item_id = v_item.id and type = 'loss_fee'
      ))
    order by created_at desc
    limit 1;

    if found and not exists (
      select 1 from public.receipts where reverses_receipt_id = v_loss_receipt.id
    ) then
      v_reversal_number := 'RCP-' || to_char(app_now(), 'YYYYMMDD') || '-RV' ||
                           upper(substring(gen_random_uuid()::text, 1, 4));
      insert into public.receipts (
        number, uid, amount, method, type, ref_type, ref_id, reverses_receipt_id,
        reason_code, notes, created_by_type, created_by_id
      ) values (
        v_reversal_number, v_item.uid, -v_loss_receipt.amount, v_loss_receipt.method, 'reversal',
        'receipt', v_loss_receipt.id, v_loss_receipt.id, 'lost_returned',
        'Reversal: lost copy returned within 90 days', 'admin', p_admin_id
      );
    end if;
  end if;

  -- 6. Create incremental fine & damage charges
  if v_incremental_fine > 0 then
    insert into public.charges (
      uid, type, loan_item_id, amount, status, rate, paid_at, notes, created_at, updated_at
    ) values (
      v_item.uid, 'overdue_fine', v_item.id, v_incremental_fine,
      case when p_settle_now then 'paid' else 'unpaid' end,
      5000,
      case when p_settle_now then app_now() else null end,
      'Overdue fine (' || v_overdue_days || ' day(s))' || case when v_fine_capped then ' [capped at replacement price]' else '' end,
      app_now(), app_now()
    )
    returning id into v_fine_charge_id;
  end if;

  if v_damage_amount > 0 then
    insert into public.charges (
      uid, type, loan_item_id, amount, status, paid_at, notes, created_at, updated_at
    ) values (
      v_item.uid, 'damage_fee', v_item.id, v_damage_amount,
      case when p_settle_now then 'paid' else 'unpaid' end,
      case when p_settle_now then app_now() else null end,
      case
        when p_custom_damage_amount is not null and p_custom_damage_amount > 0
          then 'Custom damage assessment: ' || coalesce(nullif(btrim(coalesce(p_condition_in_notes, '')), ''), 'Damaged return')
        else 'Damage assessment tier: ' || p_damage_tier || '%'
      end,
      app_now(), app_now()
    )
    returning id into v_damage_charge_id;
  end if;

  -- 7. Immediate counter settlement (UC-21 §2.2.5)
  if p_settle_now and v_total_due_now > 0 then
    v_change := p_amount_collected - v_total_due_now;

    -- Settle any pre-existing unpaid overdue fines for this loan
    for v_chg in
      select id, amount, type from public.charges
      where loan_item_id = v_item.id and type = 'overdue_fine' and status = 'unpaid'
      for update
    loop
      update public.charges
      set status = 'paid', paid_at = app_now(), updated_at = app_now()
      where id = v_chg.id;

      v_receipt_number := 'RCP-' || to_char(app_now(), 'YYYYMMDD') || '-' || upper(substring(gen_random_uuid()::text, 1, 6));
      insert into public.receipts (
        number, uid, amount, method, type, ref_type, ref_id, charge_id, notes, created_by_type, created_by_id
      ) values (
        v_receipt_number, v_item.uid, v_chg.amount, 'cash', 'overdue_fine', 'charge', v_chg.id, v_chg.id,
        'Counter return settlement (overdue fine)', 'admin', p_admin_id
      );
      v_receipt_numbers := array_append(v_receipt_numbers, v_receipt_number);
    end loop;

    if v_fine_charge_id is not null then
      v_receipt_number := 'RCP-' || to_char(app_now(), 'YYYYMMDD') || '-' || upper(substring(gen_random_uuid()::text, 1, 6));
      insert into public.receipts (
        number, uid, amount, method, type, ref_type, ref_id, charge_id, notes, created_by_type, created_by_id
      ) values (
        v_receipt_number, v_item.uid, v_incremental_fine, 'cash', 'overdue_fine', 'charge', v_fine_charge_id, v_fine_charge_id,
        'Counter return settlement (overdue fine)', 'admin', p_admin_id
      );
      v_receipt_numbers := array_append(v_receipt_numbers, v_receipt_number);
    end if;

    if v_damage_charge_id is not null then
      v_receipt_number := 'RCP-' || to_char(app_now(), 'YYYYMMDD') || '-' || upper(substring(gen_random_uuid()::text, 1, 6));
      insert into public.receipts (
        number, uid, amount, method, type, ref_type, ref_id, charge_id, notes, created_by_type, created_by_id
      ) values (
        v_receipt_number, v_item.uid, v_damage_amount, 'cash', 'damage_fee', 'charge', v_damage_charge_id, v_damage_charge_id,
        'Counter return settlement (damage fee)', 'admin', p_admin_id
      );
      v_receipt_numbers := array_append(v_receipt_numbers, v_receipt_number);
    end if;
  end if;

  -- 8. Update loan_item status to returned
  update public.loan_items
  set status = 'returned',
      condition_in = p_condition_in,
      condition_in_notes = p_condition_in_notes,
      condition_in_media = coalesce(p_condition_in_media, '{}'),
      returned_at = app_now(),
      returned_by = p_admin_id,
      lost_resolved_at = case when v_is_lost_recovery then app_now() else lost_resolved_at end,
      updated_at = app_now()
  where id = v_item.id;

  -- 9. Update copy status + automatic FIFO reservation promotion (UC-21 §3.3 & §6.2)
  if v_target_copy_status = 'available' then
    select r.* into v_next_reservation
    from public.reservations r
    join public.profiles p on p.id = r.uid
    where r.book_id = v_item.book_id
      and r.status = 'waiting'
      and p.status = 'active'
      and not exists (
        select 1 from public.loan_items li
        where li.uid = r.uid
          and li.book_id = v_item.book_id
          and li.status in ('awaiting_payment', 'payment_failed', 'ready_for_pickup', 'borrowed', 'overdue')
      )
    order by r.queue_position asc nulls last, r.created_at asc
    limit 1
    for update of r;

    if found then
      v_pickup_code := public.next_pickup_code();
      v_promoted_reservation_id := v_next_reservation.id;

      perform public.inventory_set_context(
        p_admin_id,
        case when v_is_lost_recovery then 'found' else 'status_change' end,
        case
          when v_is_lost_recovery then 'Lost copy recovered and promoted to waiting reservation'
          else 'Book return check-in (promoted to waiting reservation)'
        end,
        'loan_item',
        v_item.id
      );

      update public.reservations
      set status = 'ready_for_pickup',
          copy_id = v_copy.id,
          hold_until = app_now() + interval '48 hours',
          pickup_code = v_pickup_code,
          queue_position = null,
          updated_at = app_now()
      where id = v_next_reservation.id;

      update public.copies
      set status = 'held',
          condition = p_condition_in,
          held_for_type = 'reservation',
          held_for_id = v_next_reservation.id,
          held_until = app_now() + interval '48 hours',
          updated_at = app_now()
      where id = v_copy.id;

      perform public.sync_book_queue_state(v_item.book_id);

      insert into public.notifications (uid, type, title, body, ref_type, ref_id, created_by)
      values (
        v_next_reservation.uid,
        'reservation_ready',
        'Reserved book ready for pickup',
        'Your reserved book "' || coalesce(v_book.title, 'Book') || '" is ready for pickup. Pickup code: ' || v_pickup_code || ' (48-hour hold).',
        'reservation',
        v_next_reservation.id,
        p_admin_id
      );

      v_target_copy_status := 'held (promoted to reservation)';
    else
      perform public.inventory_set_context(
        p_admin_id,
        case when v_is_lost_recovery then 'found' else 'status_change' end,
        case
          when v_is_lost_recovery then 'Lost copy recovered and returned at counter'
          when v_overdue_days > 0 then 'Book return (' || v_overdue_days || ' day(s) overdue)'
          else 'Book return on time'
        end,
        'loan_item',
        v_item.id
      );

      update public.copies
      set status = 'available',
          condition = p_condition_in,
          held_for_type = null,
          held_for_id = null,
          held_until = null,
          updated_at = app_now()
      where id = v_copy.id;
    end if;
  else
    perform public.inventory_set_context(
      p_admin_id,
      case when v_is_lost_recovery then 'found' else 'status_change' end,
      case
        when v_is_lost_recovery then 'Lost copy recovered with status ' || v_target_copy_status
        else 'Book returned with status ' || v_target_copy_status
      end,
      'loan_item',
      v_item.id
    );

    update public.copies
    set status = v_target_copy_status,
        condition = p_condition_in,
        held_for_type = null,
        held_for_id = null,
        held_until = null,
        updated_at = app_now()
    where id = v_copy.id;
  end if;

  -- 10. Reconcile student debt, active_items, and account status
  select coalesce(sum(amount), 0) into v_remaining_debt
  from public.charges
  where uid = v_item.uid and status = 'unpaid';

  select exists (
    select 1 from public.loan_items where uid = v_item.uid and status = 'lost'
  ) into v_has_other_lost;

  update public.profiles
  set active_items = case when v_is_lost_recovery then active_items else greatest(0, active_items - 1) end,
      debt_outstanding = v_remaining_debt,
      status = case
        when v_remaining_debt = 0 and not v_has_other_lost and status = 'restricted' then 'active'
        else status
      end,
      updated_at = app_now()
  where id = v_item.uid;

  -- 11. Notify student of completed return + review invitation (UC-21 §6.3)
  insert into public.notifications (uid, type, title, body, ref_type, ref_id, created_by)
  values (
    v_item.uid,
    'return',
    'Book returned: ' || coalesce(v_book.title, 'Book'),
    'Your return of "' || coalesce(v_book.title, 'Book') || '" (' || v_copy.barcode || ') has been processed. You can now rate and review this title in My Loans.',
    'loan_item',
    v_item.id,
    p_admin_id
  );

  return jsonb_build_object(
    'success', true,
    'loan_item_id', v_item.id,
    'copy_barcode', v_copy.barcode,
    'overdue_days', v_overdue_days,
    'raw_fine', v_raw_fine,
    'fine_capped', v_fine_capped,
    'replacement_price', coalesce(v_book.replacement_price, 0),
    'fine_amount', v_unpaid_fine_total,
    'incremental_fine', v_incremental_fine,
    'damage_amount', v_damage_amount,
    'total_fee', v_total_due_now,
    'copy_status', v_target_copy_status,
    'promoted_reservation_id', v_promoted_reservation_id,
    'promoted_pickup_code', v_pickup_code,
    'settled', p_settle_now and v_total_due_now > 0,
    'change', v_change,
    'receipt_number', v_receipt_numbers[1],
    'receipt_numbers', v_receipt_numbers,
    'lost_recovery', v_is_lost_recovery,
    'waived_loss_fee', v_waived_loss,
    'reversal_receipt', v_reversal_number
  );
end;
$$;

revoke execute on function public.rpc_process_return_with_evidence_for_admin(
  uuid, text, text, integer, boolean, integer, text, text[], text, integer, boolean
) from public, anon, authenticated;

grant execute on function public.rpc_process_return_with_evidence_for_admin(
  uuid, text, text, integer, boolean, integer, text, text[], text, integer, boolean
) to service_role;
