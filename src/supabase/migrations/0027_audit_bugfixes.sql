-- =============================================================================
-- ShelfHelp — 0027_audit_bugfixes.sql
-- Fixes critical database bugs identified in PA5-UC-Completeness-Audit.md §3:
--   * BUG-06 (UC-09, UC-10): rpc_checkout_cart honors student-selected
--     duration_days (validated against entitlement loan_days_options) and
--     includes ready_for_pickup reservations in concurrent active quota.
--   * BUG-07 (UC-13, UC-18): rpc_pay_reader_charges resolves Path B loss_fee
--     (stamps lost_resolved_at, waives linked unpaid overdue_fine) and NEVER
--     auto-unlocks a restricted account while unresolved lost loans remain
--     or after a loss_fee settlement (requires staff Restore per UC-18/UC-31).
--   * BUG-08 (UC-06): Fixes mojibake UTF-8 Vietnamese tone-placement clusters
--     in normalize_vi_exact(text) and refreshes books.search_vector.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. BUG-08 (UC-06): Proper UTF-8 Vietnamese old/new tone placement (POL-17)
-- -----------------------------------------------------------------------------
create or replace function public.normalize_vi_exact(text)
returns text
language sql
immutable
parallel safe
strict
as $$
  select btrim(
    regexp_replace(
      replace(replace(replace(replace(replace(
      replace(replace(replace(replace(replace(
      replace(replace(replace(replace(replace(
        lower(normalize($1, NFC)),
        'oà', 'òa'), 'oá', 'óa'), 'oả', 'ỏa'), 'oã', 'õa'), 'oạ', 'ọa'),
        'oè', 'òe'), 'oé', 'óe'), 'oẻ', 'ỏe'), 'oẽ', 'õe'), 'oẹ', 'ọe'),
        'uỳ', 'ùy'), 'uý', 'úy'), 'uỷ', 'ủy'), 'uỹ', 'ũy'), 'uỵ', 'ụy'),
      '\s+', ' ', 'g'
    )
  )
$$;

-- Recompute stored generated search_vector on existing books with fixed normalize_vi_exact
update public.books set title = title;

-- -----------------------------------------------------------------------------
-- 2. BUG-06 (UC-09, UC-10): Honor student-selected duration_days in checkout
-- -----------------------------------------------------------------------------
create or replace function public.rpc_checkout_cart(
  p_items            jsonb,
  p_payment_method   text default 'mobile_banking',
  p_idempotency_key  text default null,
  p_simulate_failure boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid                uuid := auth.uid();
  v_profile            record;
  v_existing_req       record;
  v_item_in            jsonb;
  v_book_id            uuid;
  v_pref_copy_id       uuid;
  v_requested_duration integer;
  v_duration           integer;
  v_book               record;
  v_copy               record;
  v_copy_found         boolean;
  v_active_loans       integer;
  v_ready_reservations integer;
  v_active_count       integer;
  v_max_items          integer;
  v_entitlements       jsonb;
  v_req_count          integer;
  v_line_fee           integer;
  v_total_fee          integer := 0;
  v_request_id         uuid;
  v_pickup_code        text;
  v_ref_id             text;
  v_payment_id         uuid;
  v_loan_item_id       uuid;
  v_item_status        text;
  v_receipt_method     text;
  v_receipt_no         text;
  v_pickup_location    text := 'Main Library Circulation Desk';
  v_line_errors        jsonb := '[]'::jsonb;
  v_created_items      jsonb := '[]'::jsonb;
  v_locked_copies      jsonb := '[]'::jsonb;
  v_entry              jsonb;
begin
  if v_uid is null then
    return jsonb_build_object('success', false, 'reason', 'UNAUTHENTICATED', 'message', 'Please sign in first.');
  end if;

  -- Idempotency check (FR-CART-03)
  if p_idempotency_key is not null and btrim(p_idempotency_key) <> '' then
    select id, pickup_code, created_at into v_existing_req
    from public.loan_requests
    where uid = v_uid and idempotency_key = p_idempotency_key;

    if found then
      return jsonb_build_object(
        'success', true,
        'idempotent_replay', true,
        'request_id', v_existing_req.id,
        'pickup_code', v_existing_req.pickup_code,
        'reference_id', 'RSH-' || right(v_existing_req.pickup_code, 6),
        'timestamp', v_existing_req.created_at
      );
    end if;
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    return jsonb_build_object('success', false, 'reason', 'VALIDATION_FAILED', 'message', 'Your cart is empty.');
  end if;

  -- 1. Validate reader standing & gating (FR-CART-03)
  select * into v_profile from public.profiles where id = v_uid for update;
  if not found or v_profile.status <> 'active' then
    return jsonb_build_object(
      'success', false,
      'reason', case when v_profile.status = 'restricted' then 'ACCOUNT_RESTRICTED' else 'ACCOUNT_NOT_ACTIVE' end,
      'message', 'Your account is currently ' || coalesce(v_profile.status, 'inactive') || '. Borrowing is disabled.'
    );
  end if;

  if v_profile.debt_outstanding > 0 then
    return jsonb_build_object(
      'success', false,
      'reason', 'DEBT_HOLD',
      'message', 'Please settle your outstanding debt (' || v_profile.debt_outstanding || ' VND) before borrowing.'
    );
  end if;

  select jsonb_build_object(
    'max_items', coalesce(m.max_items, 3),
    'loan_days_options', coalesce(to_jsonb(m.loan_day_options), '[7]'::jsonb),
    'renewals_per_loan', coalesce(m.renewals_per_loan, 1),
    'can_reserve', coalesce(m.can_reserve, false)
  )
  into v_entitlements
  from public.memberships m
  where m.uid = v_uid
    and m.terminated_at is null
    and m.start_date <= app_now()
    and m.end_date >= app_now()
  order by m.end_date desc
  limit 1;
  if v_entitlements is null then
    v_entitlements := '{"max_items":3,"loan_days_options":[7],"renewals_per_loan":1,"can_reserve":false}'::jsonb;
  end if;
  v_max_items := (v_entitlements ->> 'max_items')::integer;

  -- Match concurrent borrowing quota (active loans + ready-for-pickup reservations)
  select count(*) into v_active_loans
  from public.loan_items
  where uid = v_uid
    and status in ('awaiting_payment', 'payment_failed', 'ready_for_pickup', 'borrowed', 'overdue');

  select count(*) into v_ready_reservations
  from public.reservations
  where uid = v_uid
    and status = 'ready_for_pickup';

  v_active_count := v_active_loans + v_ready_reservations;
  v_req_count := jsonb_array_length(p_items);
  if v_active_count + v_req_count > v_max_items then
    return jsonb_build_object(
      'success', false,
      'reason', 'LIMIT_REACHED',
      'message', 'You have reached your limit of ' || v_max_items || ' active items (currently ' || v_active_count || ').'
    );
  end if;

  -- 2. Validate & atomically lock one available copy per line (FOR UPDATE SKIP LOCKED)
  for v_item_in in select * from jsonb_array_elements(p_items)
  loop
    v_book_id := (v_item_in ->> 'book_id')::uuid;
    v_pref_copy_id := nullif(v_item_in ->> 'preferred_copy_id', '')::uuid;

    -- BUG-06 fix: read requested duration_days from payload or cart_items and validate against entitlement
    v_requested_duration := nullif(btrim(coalesce(v_item_in ->> 'duration_days', '')), '')::integer;
    if v_requested_duration is null then
      select ci.duration_days into v_requested_duration
      from public.cart_items ci
      where ci.uid = v_uid and ci.book_id = v_book_id
      limit 1;
    end if;

    if v_requested_duration is not null and exists (
      select 1
      from jsonb_array_elements_text(v_entitlements -> 'loan_days_options') as opt
      where opt::integer = v_requested_duration
    ) then
      v_duration := v_requested_duration;
    else
      select coalesce(max(value::integer), 7)
      into v_duration
      from jsonb_array_elements_text(v_entitlements -> 'loan_days_options') value;
    end if;

    select * into v_book from public.books where id = v_book_id and status = 'active';
    if not found then
      v_line_errors := v_line_errors || jsonb_build_object(
        'book_id', v_book_id, 'reason', 'NOT_FOUND', 'message', 'Book is no longer in the catalog.'
      );
      continue;
    end if;

    -- Prevent duplicate active loan/request for the same book (FR-CART-01)
    if exists (
      select 1 from public.loan_items
      where uid = v_uid and book_id = v_book_id
        and status in ('awaiting_payment', 'payment_failed', 'ready_for_pickup', 'borrowed', 'overdue')
    ) then
      v_line_errors := v_line_errors || jsonb_build_object(
        'book_id', v_book_id, 'reason', 'DUPLICATE_ACTIVE_LOAN', 'message', v_book.title || ' is already in your active loans.'
      );
      continue;
    end if;

    -- Lock preferred copy first if available, else pick lowest barcode available copy
    v_copy_found := false;
    if v_pref_copy_id is not null then
      select * into v_copy
      from public.copies
      where id = v_pref_copy_id and book_id = v_book_id and status = 'available'
      for update skip locked;
      v_copy_found := found;
    end if;

    if not v_copy_found then
      select * into v_copy
      from public.copies
      where book_id = v_book_id and status = 'available'
      order by barcode asc
      limit 1
      for update skip locked;
      v_copy_found := found;
    end if;

    if not v_copy_found then
      v_line_errors := v_line_errors || jsonb_build_object(
        'book_id', v_book_id, 'reason', 'NOT_AVAILABLE', 'message', v_book.title || ' is no longer available.'
      );
      continue;
    end if;

    -- Premium members receive Premium-collection borrowing for free.
    v_line_fee := case
      when v_book.collection = 'premium' and not coalesce((v_entitlements ->> 'can_reserve')::boolean, false)
        then ceil(v_duration::numeric / 7.0)::integer * 5000
      else 0
    end;
    v_total_fee := v_total_fee + v_line_fee;

    if v_copy.shelf_location is not null and v_copy.shelf_location <> '' then
      v_pickup_location := v_copy.shelf_location;
    end if;

    v_locked_copies := v_locked_copies || jsonb_build_object(
      'book_id', v_book.id,
      'title', v_book.title,
      'collection', v_book.collection,
      'copy_id', v_copy.id,
      'barcode', v_copy.barcode,
      'shelf_location', coalesce(v_copy.shelf_location, v_book.shelf_location, 'Circulation Desk'),
      'duration_days', v_duration,
      'fee', v_line_fee
    );
  end loop;

  -- Atomic rejection: if any line failed, keep cart intact and return per-line errors (SC-002)
  if jsonb_array_length(v_line_errors) > 0 then
    return jsonb_build_object(
      'success', false,
      'reason', 'NOT_AVAILABLE',
      'message', 'Some items in your cart could not be checked out.',
      'line_errors', v_line_errors
    );
  end if;

  -- 3. Create Loan Request with 6-digit pickup code (FR-CART-08)
  v_pickup_code := lpad((floor(random() * 900000) + 100000)::integer::text, 6, '0');
  v_ref_id := 'RSH-' || v_pickup_code;

  insert into public.loan_requests (uid, pickup_code, status, idempotency_key)
  values (v_uid, v_pickup_code, 'pending', nullif(btrim(coalesce(p_idempotency_key, '')), ''))
  returning id into v_request_id;

  -- 4. Handle Payment record if total fee > 0 (FR-CART-05, FR-CART-06)
  v_receipt_method := case p_payment_method
    when 'card' then 'card'
    when 'counter' then 'counter'
    else 'transfer'
  end;

  if v_total_fee > 0 then
    insert into public.payments (
      uid, request_id, purpose, amount, method, status, provider, reference_code, deadline, idempotency_key
    )
    values (
      v_uid,
      v_request_id,
      'borrow_fee',
      v_total_fee,
      case when p_payment_method in ('mobile_banking', 'card', 'counter', 'online') then p_payment_method else 'mobile_banking' end,
      case
        when p_payment_method = 'counter' then 'pending'
        when p_simulate_failure then 'failed'
        else 'succeeded'
      end,
      'simulated',
      v_ref_id,
      case
        when p_payment_method = 'counter' then app_now() + interval '48 hours'
        else app_now() + interval '30 minutes'
      end,
      nullif(btrim(coalesce(p_idempotency_key, '')), '')
    )
    returning id into v_payment_id;

    update public.loan_requests set payment_id = v_payment_id where id = v_request_id;
  end if;

  -- 5. Hold copies, create Loan Items, and emit receipts (one per paid line, SC-003)
  for v_entry in select * from jsonb_array_elements(v_locked_copies)
  loop
    v_line_fee := (v_entry ->> 'fee')::integer;
    v_item_status := case
      when v_line_fee = 0 then 'ready_for_pickup'
      when p_payment_method = 'counter' then 'awaiting_payment'
      when p_simulate_failure then 'payment_failed'
      else 'ready_for_pickup'
    end;

    insert into public.loan_items (
      request_id, uid, book_id, copy_id, source, status, is_premium, fee, duration_days,
      payment_deadline, pickup_deadline, created_at, updated_at
    )
    values (
      v_request_id,
      v_uid,
      (v_entry ->> 'book_id')::uuid,
      (v_entry ->> 'copy_id')::uuid,
      'cart',
      v_item_status,
      (v_entry ->> 'collection') = 'premium',
      v_line_fee,
      (v_entry ->> 'duration_days')::integer,
      case
        when v_item_status = 'awaiting_payment' and p_payment_method = 'counter' then app_now() + interval '48 hours'
        when v_item_status in ('awaiting_payment', 'payment_failed') then app_now() + interval '30 minutes'
        else null
      end,
      app_now() + interval '48 hours',
      app_now(),
      app_now()
    )
    returning id into v_loan_item_id;

    update public.copies
    set status = 'held',
        held_for_type = 'loan_item',
        held_for_id = v_loan_item_id,
        held_until = app_now() + interval '48 hours',
        updated_at = app_now()
    where id = (v_entry ->> 'copy_id')::uuid;

    if v_line_fee > 0 and p_payment_method <> 'counter' and not p_simulate_failure then
      v_receipt_no := 'RCP-' || to_char(app_now(), 'YYYYMMDD') || '-' || upper(substring(gen_random_uuid()::text, 1, 6));
      insert into public.receipts (
        number, uid, amount, method, type, ref_type, ref_id, notes, created_by_type
      )
      values (
        v_receipt_no, v_uid, v_line_fee, v_receipt_method, 'borrow_fee',
        'loan_item', v_loan_item_id,
        'Borrow fee for ' || (v_entry ->> 'title') || ' (' || (v_entry ->> 'barcode') || ')',
        'system'
      );
    end if;

    update public.books
    set borrow_count = borrow_count + 1,
        popularity_score = popularity_score + 1
    where id = (v_entry ->> 'book_id')::uuid;

    v_created_items := v_created_items || jsonb_build_object(
      'loan_item_id', v_loan_item_id,
      'book_id', v_entry ->> 'book_id',
      'title', v_entry ->> 'title',
      'barcode', v_entry ->> 'barcode',
      'status', v_item_status,
      'fee', v_line_fee,
      'duration_days', (v_entry ->> 'duration_days')::integer
    );
  end loop;

  delete from public.cart_items where uid = v_uid;

  return jsonb_build_object(
    'success', true,
    'request_id', v_request_id,
    'payment_id', v_payment_id,
    'payment_status', case
      when v_total_fee = 0 then 'free'
      when p_payment_method = 'counter' then 'counter_pending'
      when p_simulate_failure then 'failed'
      else 'succeeded'
    end,
    'pickup_code', v_pickup_code,
    'reference_id', v_ref_id,
    'timestamp', app_now(),
    'patron_name', v_profile.full_name,
    'student_id', v_profile.student_id,
    'pickup_location', v_pickup_location,
    'payment_method', p_payment_method,
    'total_amount', v_total_fee,
    'items', v_created_items
  );
end;
$$;

revoke execute on function public.rpc_checkout_cart(jsonb, text, text, boolean) from public, anon, authenticated;
grant execute on function public.rpc_checkout_cart(jsonb, text, text, boolean) to service_role;

-- -----------------------------------------------------------------------------
-- 3. BUG-07 (UC-13, UC-18): Safe restricted-account handling on fine payment
--    * Paying a loss_fee (Path B) stamps lost_resolved_at and waives any unpaid
--      overdue_fine for that same loan_item (no double-charging).
--    * Never auto-unlock a restricted account if any unresolved lost loan
--      remains OR if a loss_fee was settled (staff Restore required per UC-18/31).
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

  -- BUG-07 fix: Only auto-restore restricted account when debt=0, zero unresolved lost items,
  -- and this payment was NOT a loss_fee (lost-book restrictions require staff Restore review per UC-18/UC-31).
  update public.profiles
  set debt_outstanding = v_remaining_debt,
      status = case
        when v_remaining_debt = 0
         and not v_has_unresolved_lost
         and not v_paid_loss_fee
         and status = 'restricted'
        then 'active'
        else status
      end,
      updated_at = app_now()
  where id = v_uid
  returning * into v_reader;

  v_event_key := 'fine-payment:' || v_uid::text || ':' || extract(epoch from app_now())::bigint::text || ':' || v_total_amount::text;

  insert into public.notifications (uid, type, title, body, dedupe_key, created_by)
  values (
    v_uid,
    'general',
    'Fine payment completed',
    case
      when v_paid_loss_fee and v_reader.status = 'restricted' then
        format('Your loss replacement payment of %s VND was received. Library staff will review and restore your account shortly.', v_total_amount)
      else
        format('Your payment of %s VND was successful. %s unpaid charge(s) remain.', v_total_amount, (select count(*) from public.charges where uid = v_uid and status = 'unpaid'))
    end,
    v_event_key,
    v_uid
  )
  on conflict (uid, dedupe_key) where dedupe_key is not null do nothing;

  insert into public.notifications (uid, type, title, body, dedupe_key, created_by)
  select
    admin_profile.id,
    'general',
    v_reader.full_name || case when v_paid_loss_fee then ' settled lost-book replacement (Restore review needed)' else ' paid library fines' end,
    format('%s paid %s VND for %s charge(s). Remaining debt: %s VND.', v_reader.full_name, v_total_amount, v_paid_count, v_remaining_debt),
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
    'message', case
      when v_paid_loss_fee and v_reader.status = 'restricted'
        then 'Loss replacement paid and overdue fine waived. Your account is now eligible for staff restoration.'
      else 'Fine payment completed successfully.'
    end
  );
end;
$$;

revoke execute on function public.rpc_pay_reader_charges(uuid[], text) from public, anon, authenticated;
grant execute on function public.rpc_pay_reader_charges(uuid[], text) to service_role;

notify pgrst, 'reload schema';
