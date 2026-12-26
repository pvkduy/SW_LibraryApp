-- =============================================================================
-- Migration 0039: Support counter handover of promoted reservations directly
-- from Admin Circulation (UC-20 / UC-21 / UC-29).
--
-- Promoted reservations stay on `public.reservations` (`status = 'ready_for_pickup'`)
-- while holding their copy (`copies.held_for_type = 'reservation'`), preserving the
-- single-holder invariant on held copies. At counter handover, this RPC atomically
-- transitions the reservation to `fulfilled`, creates the active `borrowed` loan
-- record (`loan_items.source = 'reservation'`), marks the copy `borrowed`, and
-- updates counters & notifications.
-- =============================================================================

create or replace function public.rpc_confirm_reservation_handover_for_admin(
  p_admin_id uuid,
  p_reservation_id uuid,
  p_condition_out text default 'good',
  p_notes text default null,
  p_condition_out_media text[] default '{}',
  p_expected_barcode text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now          timestamptz := app_now();
  v_res          record;
  v_copy         record;
  v_book         record;
  v_profile      record;
  v_is_member    boolean := false;
  v_duration     integer := 7;
  v_due_date     timestamptz;
  v_pickup_code  text;
  v_request_id   uuid;
  v_loan_item_id uuid;
begin
  if not exists (
    select 1 from public.profiles
    where id = p_admin_id and role = 'admin' and status = 'active'
  ) then
    raise exception 'FORBIDDEN_ROLE' using errcode = '42501';
  end if;

  perform set_config('request.jwt.claim.sub', p_admin_id::text, true);

  -- 1. Lock reservation row
  select * into v_res
  from public.reservations
  where id = p_reservation_id
  for update;

  if not found then
    return jsonb_build_object('success', false, 'reason', 'NOT_FOUND', 'error', 'Reservation not found');
  end if;

  if v_res.status <> 'ready_for_pickup' then
    return jsonb_build_object(
      'success', false,
      'reason', 'STATUS_CHANGED',
      'error', 'Reservation is not ready for pickup (status: ' || v_res.status || ')'
    );
  end if;

  if v_res.copy_id is null then
    return jsonb_build_object(
      'success', false,
      'reason', 'STATUS_CHANGED',
      'error', 'Reservation has no physical copy staged for pickup.'
    );
  end if;

  -- 2. Lock staged physical copy & fetch book
  select * into v_copy
  from public.copies
  where id = v_res.copy_id
  for update;

  if not found then
    return jsonb_build_object('success', false, 'reason', 'NOT_FOUND', 'error', 'Staged physical copy not found');
  end if;

  if v_copy.status not in ('held', 'available') then
    return jsonb_build_object(
      'success', false,
      'reason', 'STATUS_CHANGED',
      'error', 'Staged copy ' || coalesce(v_copy.barcode, '') || ' is no longer held for pickup (status: ' || v_copy.status || ').'
    );
  end if;

  select * into v_book from public.books where id = v_res.book_id;

  -- 3. Optional physical barcode verification (UC-20 §2.2.3)
  if nullif(btrim(coalesce(p_expected_barcode, '')), '') is not null then
    if v_copy.barcode is null or lower(btrim(p_expected_barcode)) <> lower(v_copy.barcode) then
      return jsonb_build_object(
        'success', false,
        'reason', 'VALIDATION_FAILED',
        'error', 'Scanned copy ' || btrim(p_expected_barcode) || ' does not match staged copy ' || coalesce(v_copy.barcode, 'N/A') || ' for this title.'
      );
    end if;
  end if;

  -- 4. Validate patron standing & hold window
  select * into v_profile from public.profiles where id = v_res.uid for update;
  if v_profile.status <> 'active' then
    return jsonb_build_object(
      'success', false,
      'reason', 'ACCOUNT_NOT_ACTIVE',
      'error', 'Student account is not active (' || v_profile.status || ')'
    );
  end if;

  if v_profile.debt_outstanding > 0 then
    return jsonb_build_object(
      'success', false,
      'reason', 'DEBT_HOLD',
      'error', 'Outstanding debt: ' || v_profile.debt_outstanding || ' VND. Settle outstanding charges first.'
    );
  end if;

  if v_res.hold_until is not null and v_res.hold_until < v_now then
    return jsonb_build_object(
      'success', false,
      'reason', 'DEADLINE_PASSED',
      'error', 'Pickup deadline passed. Reservation hold has expired.'
    );
  end if;

  if p_condition_out is null or p_condition_out not in ('good', 'fair', 'poor', 'damaged') then
    return jsonb_build_object(
      'success', false,
      'reason', 'VALIDATION_FAILED',
      'error', 'Outgoing condition must be good, fair, poor, or damaged.'
    );
  end if;

  -- 5. Compute loan term (14d for active Premium members, 7d otherwise) & VN 23:59:59 due date
  select exists (
    select 1
    from public.memberships m
    where m.uid = v_res.uid
      and m.terminated_at is null
      and m.start_date <= v_now
      and m.end_date >= v_now
  ) into v_is_member;

  v_duration := case when v_is_member then 14 else 7 end;
  v_due_date := ((((v_now at time zone 'Asia/Ho_Chi_Minh')::date + v_duration) + time '23:59:59') at time zone 'Asia/Ho_Chi_Minh');
  v_pickup_code := coalesce(nullif(btrim(coalesce(v_res.pickup_code, '')), ''), public.next_pickup_code());

  -- 6. Create completed loan_request & active borrowed loan_item (source = 'reservation')
  insert into public.loan_requests (uid, pickup_code, status, created_at, updated_at)
  values (v_res.uid, v_pickup_code, 'completed', v_now, v_now)
  returning id into v_request_id;

  insert into public.loan_items (
    request_id, uid, book_id, copy_id, source, status,
    is_premium, fee, duration_days, pickup_deadline,
    handover_at, handover_by, due_at, due_date,
    condition_out, condition_out_media, notes, created_at, updated_at
  )
  values (
    v_request_id,
    v_res.uid,
    v_res.book_id,
    v_res.copy_id,
    'reservation',
    'borrowed',
    coalesce(v_book.collection = 'premium', false),
    0,
    v_duration,
    v_res.hold_until,
    v_now,
    p_admin_id,
    v_due_date,
    v_due_date,
    p_condition_out,
    coalesce(p_condition_out_media, '{}'),
    nullif(btrim(coalesce(p_notes, '')), ''),
    v_now,
    v_now
  )
  returning id into v_loan_item_id;

  -- 7. Record inventory audit context & transition copy to borrowed
  perform public.inventory_set_context(
    p_admin_id, 'status_change', 'Reservation pickup handover at circulation desk', 'loan_item', v_loan_item_id
  );

  update public.copies
  set status = 'borrowed',
      condition = p_condition_out,
      held_for_type = null,
      held_for_id = null,
      held_until = null,
      updated_at = v_now
  where id = v_res.copy_id;

  -- 8. Mark reservation fulfilled & update counters
  update public.reservations
  set status = 'fulfilled',
      outcome = 'fulfilled',
      updated_at = v_now
  where id = p_reservation_id;

  perform public.sync_book_queue_state(v_res.book_id);

  update public.books
  set borrow_count = borrow_count + 1,
      updated_at = v_now
  where id = v_res.book_id;

  update public.profiles
  set active_items = active_items + 1,
      updated_at = v_now
  where id = v_res.uid;

  -- 9. Dispatch handover notification (UC-20 step 11)
  insert into public.notifications (uid, type, title, body, ref_type, ref_id, created_by)
  values (
    v_res.uid,
    'handover',
    'Loan confirmed: ' || coalesce(v_book.title, 'Book'),
    'Handover confirmed for "' || coalesce(v_book.title, 'Book') || '" (' || coalesce(v_copy.barcode, 'copy') || '). Due on ' || to_char(v_due_date at time zone 'Asia/Ho_Chi_Minh', 'DD/MM/YYYY HH24:MI') || '.',
    'loan_item',
    v_loan_item_id,
    p_admin_id
  );

  return jsonb_build_object(
    'success', true,
    'loan_item_id', v_loan_item_id,
    'reservation_id', p_reservation_id,
    'status', 'borrowed',
    'due_at', v_due_date,
    'receipt_number', null,
    'change', 0
  );
end;
$$;

revoke execute on function public.rpc_confirm_reservation_handover_for_admin(uuid, uuid, text, text, text[], text) from public, anon, authenticated;
grant execute on function public.rpc_confirm_reservation_handover_for_admin(uuid, uuid, text, text, text[], text) to service_role;
