-- =============================================================================
-- ShelfHelp — 0034_fix_paid_renewal_claim.sql
-- Fixes FORBIDDEN_ROLE (42501) in rpc_pay_and_renew_loan_for_user when called
-- via service_role from Edge Function `renew-loan`:
--   Sets request.jwt.claim.sub = p_user_id before calling resolve_entitlements.
-- =============================================================================

create or replace function public.rpc_pay_and_renew_loan_for_user(
  p_user_id         uuid,
  p_loan_item_id    uuid,
  p_method          text default 'mobile_banking',
  p_idempotency_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now              timestamptz := public.app_now();
  v_existing_payment record;
  v_profile          record;
  v_item             record;
  v_book             record;
  v_waiting_count    integer;
  v_entitlements     jsonb;
  v_max_renewals     integer;
  v_current_renewals integer;
  v_renewal_days     integer;
  v_due_ts           timestamptz;
  v_new_due_date     timestamptz;
  v_renewal_fee      integer;
  v_payment_id       uuid;
  v_receipt_number   text;
begin
  if p_user_id is null then
    return jsonb_build_object('success', false, 'error', 'UNAUTHORIZED', 'message', 'Please sign in.');
  end if;

  -- Bind JWT sub claim for downstream auth.uid() checks (resolve_entitlements)
  perform set_config('request.jwt.claim.sub', p_user_id::text, true);

  if p_method not in ('mobile_banking', 'card', 'online') then
    return jsonb_build_object('success', false, 'error', 'VALIDATION_FAILED', 'message', 'Unsupported payment method.');
  end if;

  if p_idempotency_key is not null and btrim(p_idempotency_key) <> '' then
    select * into v_existing_payment
    from public.payments
    where idempotency_key = btrim(p_idempotency_key)
      and uid = p_user_id
    limit 1;

    if found and v_existing_payment.status = 'succeeded' then
      select * into v_item from public.loan_items where id = p_loan_item_id;
      return jsonb_build_object(
        'success', true,
        'idempotent_replay', true,
        'loan_item_id', p_loan_item_id,
        'payment_id', v_existing_payment.id,
        'renewal_fee', v_existing_payment.amount,
        'new_due_date', coalesce(v_item.due_at, v_item.due_date),
        'renew_count', greatest(coalesce(v_item.renew_count, 0), coalesce(v_item.renewals_used, 0)),
        'message', 'Renewal payment already completed.'
      );
    end if;
  end if;

  select * into v_profile from public.profiles where id = p_user_id;
  if not found or v_profile.status <> 'active' then
    return jsonb_build_object('success', false, 'error', 'ACCOUNT_NOT_ACTIVE', 'message', 'Your account must be active to renew a loan.');
  end if;
  if coalesce(v_profile.debt_outstanding, 0) > 0 then
    return jsonb_build_object('success', false, 'error', 'DEBT_HOLD', 'message', 'Please settle your outstanding balance first.');
  end if;

  select * into v_item from public.loan_items where id = p_loan_item_id for update;
  if not found or v_item.uid <> p_user_id then
    return jsonb_build_object('success', false, 'error', 'LOAN_NOT_FOUND', 'message', 'Loan not found.');
  end if;
  if v_item.status <> 'borrowed' then
    return jsonb_build_object('success', false, 'error', 'INVALID_STATUS', 'message', 'Only borrowed loans can be renewed.');
  end if;

  v_due_ts := coalesce(v_item.due_at, v_item.due_date);
  if v_due_ts is null or v_due_ts < v_now then
    return jsonb_build_object('success', false, 'error', 'LOAN_OVERDUE', 'message', 'Overdue loans cannot be renewed.');
  end if;

  v_entitlements := public.resolve_entitlements(p_user_id);
  v_max_renewals := coalesce((v_entitlements ->> 'renewals_per_loan')::integer, 1);
  v_current_renewals := greatest(coalesce(v_item.renew_count, 0), coalesce(v_item.renewals_used, 0));
  if v_current_renewals >= v_max_renewals then
    return jsonb_build_object('success', false, 'error', 'RENEWAL_LIMIT_REACHED', 'message', 'Renewal limit reached.');
  end if;

  select count(*) into v_waiting_count
  from public.reservations
  where book_id = v_item.book_id and status = 'waiting' and uid <> p_user_id;
  if v_waiting_count > 0 then
    return jsonb_build_object('success', false, 'error', 'RESERVATION_HOLD', 'message', 'Another reader is waiting for this book.');
  end if;

  select id, title into v_book from public.books where id = v_item.book_id;

  select coalesce(max(value::integer), 7)
  into v_renewal_days
  from jsonb_array_elements_text(v_entitlements -> 'loan_days_options') value;

  v_renewal_fee := greatest(1, ceil(v_renewal_days::numeric / 7.0))::integer * 5000;
  v_new_due_date := greatest(coalesce(v_item.due_date, v_due_ts), coalesce(v_item.due_at, v_due_ts)) + make_interval(days => v_renewal_days);

  insert into public.payments (uid, request_id, purpose, amount, method, status, provider, idempotency_key)
  values (
    p_user_id,
    v_item.request_id,
    'borrow_fee',
    v_renewal_fee,
    p_method,
    'succeeded',
    'simulated',
    nullif(btrim(p_idempotency_key), '')
  )
  returning id into v_payment_id;

  v_receipt_number := 'RCP-' || to_char(v_now, 'YYYYMMDD') || '-' || upper(substring(gen_random_uuid()::text, 1, 6));
  insert into public.receipts (
    number, uid, amount, method, type, ref_type, ref_id, notes, created_by_type
  ) values (
    v_receipt_number,
    p_user_id,
    v_renewal_fee,
    p_method,
    'borrow_fee',
    'loan_item',
    p_loan_item_id,
    format('Premium loan renewal (%s days) for "%s"', v_renewal_days, coalesce(v_book.title, 'Book')),
    'system'
  );

  update public.loan_items
  set due_date = v_new_due_date,
      due_at = v_new_due_date,
      renew_count = v_current_renewals + 1,
      renewals_used = v_current_renewals + 1,
      updated_at = v_now
  where id = p_loan_item_id;

  insert into public.notifications (uid, type, title, body, ref_type, ref_id, dedupe_key, created_by)
  values (
    p_user_id,
    'general',
    'Premium loan renewed',
    format('Paid %s VND and renewed "%s" for %s days. New due date: %s.', v_renewal_fee, coalesce(v_book.title, 'Book'), v_renewal_days, to_char(v_new_due_date, 'DD Mon YYYY')),
    'loan_item',
    p_loan_item_id,
    'loan-renewed:' || p_loan_item_id::text || ':' || (v_current_renewals + 1)::text,
    p_user_id
  )
  on conflict (uid, dedupe_key) where dedupe_key is not null do nothing;

  insert into public.audit_logs (actor, action, entity_type, entity_id, after)
  values (
    p_user_id,
    'renew_loan_paid',
    'loan_item',
    p_loan_item_id,
    jsonb_build_object(
      'book_id', v_item.book_id,
      'payment_id', v_payment_id,
      'receipt_number', v_receipt_number,
      'renewal_fee', v_renewal_fee,
      'renewal_days', v_renewal_days,
      'new_due_date', v_new_due_date
    )
  );

  return jsonb_build_object(
    'success', true,
    'loan_item_id', p_loan_item_id,
    'payment_id', v_payment_id,
    'receipt_number', v_receipt_number,
    'renewal_fee', v_renewal_fee,
    'new_due_date', v_new_due_date,
    'renew_count', v_current_renewals + 1,
    'renewal_limit', v_max_renewals,
    'message', format('Paid %s VND and renewed for %s days.', v_renewal_fee, v_renewal_days)
  );
end;
$$;

revoke execute on function public.rpc_pay_and_renew_loan_for_user(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.rpc_pay_and_renew_loan_for_user(uuid, uuid, text, text) to service_role;
