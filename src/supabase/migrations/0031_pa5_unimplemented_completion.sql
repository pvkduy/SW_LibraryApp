-- =============================================================================
-- ShelfHelp — 0031_pa5_unimplemented_completion.sql
-- Completes remaining PA5 backend targets without altering existing RPC
-- signatures or breaking existing features/tests:
--   1. Expand notifications.type constraint for PA5 automated/wishlist notices
--   2. Add copies, reservations, loan_items to supabase_realtime publication
--   3. Wishlist availability notifications (FR-SRCH-06 / UC-08 §3.1) with 24h dedup
--   4. Renewal eligibility hardening + paid renewal RPC (FR-LOAN-03 / DEC-52)
--   5. Charge payment idempotency wrappers (FR-SYS-02)
--   6. Pure-SQL pg_cron scheduled jobs (FR-SYS-01, FR-NOTIF-02/03, FR-CART-06,
--      FR-RES-03) + email_outbox claim/complete helpers
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 0. Ensure required Storage buckets exist in SQL (covers, avatars, imports)
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values
  ('covers', 'covers', true),
  ('avatars', 'avatars', false),
  ('imports', 'imports', false)
on conflict (id) do nothing;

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
    'account_inactive', 'account_restored',
    'suggestion_rejected', 'suggestion_in_batch', 'suggestion_received',
    'wishlist_available', 'membership_expiring',
    'pickup_warning', 'payment_expired', 'hold_expired'
  ));

-- -----------------------------------------------------------------------------
-- 2. Realtime publication for copies, reservations, and loan_items
-- -----------------------------------------------------------------------------
do $do$
declare
  v_table text;
begin
  foreach v_table in array array['copies', 'reservations', 'loan_items'] loop
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = v_table
    ) then
      execute format('alter publication supabase_realtime add table public.%I', v_table);
    end if;
  end loop;
end;
$do$;

-- -----------------------------------------------------------------------------
-- 3. Wishlist availability notifications (FR-SRCH-06 / UC-08 §3.1)
--    Fires when a copy becomes available (return, receive, unfreeze) and NO
--    waiting reservation exists (POL-07). Enforces 24h dedup per (uid, book_id).
-- -----------------------------------------------------------------------------
create or replace function public.notify_wishlist_book_available(p_book_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_book          record;
  v_now           timestamptz := public.app_now();
  v_day_key       text := to_char(v_now at time zone 'UTC', 'YYYYMMDD');
  v_wish          record;
  v_notified      integer := 0;
  v_dedupe        text;
begin
  if p_book_id is null then
    return 0;
  end if;

  -- POL-07: reservations always take priority over wishlist notifications
  if exists (
    select 1
    from public.reservations
    where book_id = p_book_id
      and status = 'waiting'
  ) then
    return 0;
  end if;

  select id, title, authors
  into v_book
  from public.books
  where id = p_book_id
    and status = 'active';

  if not found then
    return 0;
  end if;

  for v_wish in
    select w.uid, p.email, p.full_name
    from public.wishlists w
    join public.profiles p on p.id = w.uid
    where w.book_id = p_book_id
      and p.status = 'active'
  loop
    -- 24-hour deduplication per reader & book
    if exists (
      select 1
      from public.notifications n
      where n.uid = v_wish.uid
        and n.type = 'wishlist_available'
        and n.ref_id = p_book_id
        and n.created_at > v_now - interval '24 hours'
    ) then
      continue;
    end if;

    v_dedupe := 'wishlist-avail:' || v_wish.uid::text || ':' || p_book_id::text || ':' || v_day_key;

    insert into public.notifications (uid, type, title, body, ref_type, ref_id, dedupe_key)
    values (
      v_wish.uid,
      'wishlist_available',
      'Wishlist book now available',
      format('"%s" from your wishlist now has an available copy on the shelf.', v_book.title),
      'book',
      p_book_id,
      v_dedupe
    )
    on conflict (uid, dedupe_key) where dedupe_key is not null do nothing;

    if v_wish.email is not null then
      insert into public.email_outbox ("to", template, payload, dedupe_key)
      values (
        v_wish.email,
        'wishlist_available',
        jsonb_build_object(
          'student_name', v_wish.full_name,
          'book_id', p_book_id,
          'book_title', v_book.title
        ),
        'email:' || v_dedupe
      )
      on conflict (dedupe_key) do nothing;
    end if;

    v_notified := v_notified + 1;
  end loop;

  return v_notified;
end;
$$;

revoke execute on function public.notify_wishlist_book_available(uuid) from public, anon, authenticated;
grant execute on function public.notify_wishlist_book_available(uuid) to service_role;

create or replace function public.trg_fn_copies_wishlist_available()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'available' and (tg_op = 'INSERT' or old.status is distinct from 'available') then
    perform public.notify_wishlist_book_available(new.book_id);
  end if;
  return new;
end;
$$;

drop trigger if exists trg_copies_wishlist_available on public.copies;
create trigger trg_copies_wishlist_available
  after insert or update of status on public.copies
  for each row
  execute function public.trg_fn_copies_wishlist_available();

-- -----------------------------------------------------------------------------
-- 4. Renewal eligibility hardening & fee-bearing renewal (FR-LOAN-03 / DEC-52)
--    Keeps exact rpc_renew_loan(uuid) signature intact for existing tests.
-- -----------------------------------------------------------------------------
create or replace function public.rpc_renew_loan(
  p_loan_item_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid              uuid := auth.uid();
  v_now              timestamptz := public.app_now();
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
  v_is_member        boolean := false;
  v_is_premium       boolean := false;
  v_renewal_fee      integer := 0;
begin
  if v_uid is null then
    return jsonb_build_object('success', false, 'error', 'UNAUTHORIZED', 'message', 'Please sign in.');
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found or v_profile.status <> 'active' then
    return jsonb_build_object(
      'success', false,
      'error', case when v_profile.status = 'restricted' then 'ACCOUNT_RESTRICTED' else 'ACCOUNT_NOT_ACTIVE' end,
      'message', 'Your account must be active to renew a loan.'
    );
  end if;

  if coalesce(v_profile.debt_outstanding, 0) > 0 then
    return jsonb_build_object(
      'success', false,
      'error', 'DEBT_HOLD',
      'message', 'Please settle your outstanding library balance before renewing.'
    );
  end if;

  -- Lock the loan_item row to prevent concurrent double-renewal
  select *
  into v_item
  from public.loan_items
  where id = p_loan_item_id
  for update;

  if not found then
    return jsonb_build_object('success', false, 'error', 'LOAN_NOT_FOUND', 'message', 'Loan not found.');
  end if;

  if v_item.uid <> v_uid then
    return jsonb_build_object('success', false, 'error', 'FORBIDDEN', 'message', 'You cannot renew this loan.');
  end if;

  if v_item.status <> 'borrowed' then
    return jsonb_build_object('success', false, 'error', 'INVALID_STATUS', 'message', 'Only an active borrowed item can be renewed.');
  end if;

  v_due_ts := coalesce(v_item.due_at, v_item.due_date);
  if v_due_ts is null then
    return jsonb_build_object('success', false, 'error', 'MISSING_DUE_DATE', 'message', 'The loan due date is unavailable.');
  end if;

  if v_due_ts < v_now then
    return jsonb_build_object('success', false, 'error', 'LOAN_OVERDUE', 'message', 'Overdue loans cannot be renewed. Please return the book to the desk.');
  end if;

  select b.id, b.title, b.collection
  into v_book
  from public.books b
  where b.id = v_item.book_id;

  v_entitlements := public.resolve_entitlements(v_uid);
  v_max_renewals := coalesce((v_entitlements ->> 'renewals_per_loan')::integer, 1);
  v_current_renewals := greatest(coalesce(v_item.renew_count, 0), coalesce(v_item.renewals_used, 0));

  if v_current_renewals >= v_max_renewals then
    return jsonb_build_object(
      'success', false,
      'error', 'RENEWAL_LIMIT_REACHED',
      'message', format('You have reached the renewal limit (%s/%s).', v_current_renewals, v_max_renewals)
    );
  end if;

  select count(*) into v_waiting_count
  from public.reservations
  where book_id = v_item.book_id
    and status = 'waiting'
    and uid <> v_uid;

  if v_waiting_count > 0 then
    return jsonb_build_object('success', false, 'error', 'RESERVATION_HOLD', 'message', 'This book cannot be renewed while another reader is waiting.');
  end if;

  select coalesce(max(value::integer), 7)
  into v_renewal_days
  from jsonb_array_elements_text(v_entitlements -> 'loan_days_options') value;

  -- DEC-52: Non-members renewing a Premium book must pay the renewal fee first
  v_is_member := coalesce((v_entitlements ->> 'is_member')::boolean, false)
    or coalesce((v_entitlements ->> 'can_reserve')::boolean, false);
  v_is_premium := coalesce(v_item.is_premium, false) or coalesce(v_book.collection, 'standard') = 'premium';

  if v_is_premium and not v_is_member then
    v_renewal_fee := greatest(1, ceil(v_renewal_days::numeric / 7.0))::integer * 5000;
    return jsonb_build_object(
      'success', false,
      'error', 'PAYMENT_REQUIRED',
      'renewal_fee', v_renewal_fee,
      'duration_days', v_renewal_days,
      'loan_item_id', p_loan_item_id,
      'message', format('Renewing this Premium book requires a renewal fee of %s VND for %s days.', v_renewal_fee, v_renewal_days)
    );
  end if;

  v_new_due_date := greatest(coalesce(v_item.due_date, v_due_ts), coalesce(v_item.due_at, v_due_ts)) + make_interval(days => v_renewal_days);

  update public.loan_items
  set due_date = v_new_due_date,
      due_at = v_new_due_date,
      renew_count = v_current_renewals + 1,
      renewals_used = v_current_renewals + 1,
      updated_at = v_now
  where id = p_loan_item_id;

  insert into public.notifications (uid, type, title, body, ref_type, ref_id, dedupe_key, created_by)
  values (
    v_uid,
    'general',
    'Loan renewed',
    format('%s was renewed for %s days. New due date: %s.', coalesce(v_book.title, 'Book'), v_renewal_days, to_char(v_new_due_date, 'DD Mon YYYY')),
    'loan_item',
    p_loan_item_id,
    'loan-renewed:' || p_loan_item_id::text || ':' || (v_current_renewals + 1)::text,
    v_uid
  )
  on conflict (uid, dedupe_key) where dedupe_key is not null do nothing;

  insert into public.audit_logs (actor, action, entity_type, entity_id, after)
  values (
    v_uid,
    'renew_loan',
    'loan_item',
    p_loan_item_id,
    jsonb_build_object(
      'book_id', v_item.book_id,
      'renew_count', v_current_renewals + 1,
      'renewal_days', v_renewal_days,
      'new_due_date', v_new_due_date
    )
  );

  return jsonb_build_object(
    'success', true,
    'loan_item_id', p_loan_item_id,
    'new_due_date', v_new_due_date,
    'renew_count', v_current_renewals + 1,
    'renewal_limit', v_max_renewals,
    'message', format('Renewed successfully for %s days.', v_renewal_days)
  );
end;
$$;

revoke execute on function public.rpc_renew_loan(uuid) from public, anon, authenticated;
grant execute on function public.rpc_renew_loan(uuid) to service_role;

-- Fee-bearing renewal RPC (DEC-52): pays premium renewal fee + renews atomically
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

-- -----------------------------------------------------------------------------
-- 5. Payment idempotency on charge payments (FR-SYS-02)
--    Preserves existing rpc_pay_reader_charges* & rpc_settle_counter_charge*
--    signatures and adds idempotent service_role wrappers.
-- -----------------------------------------------------------------------------
create table if not exists public.payment_idempotency_keys (
  key        text primary key,
  scope      text not null,
  uid        uuid references public.profiles(id) on delete set null,
  response   jsonb not null,
  created_at timestamptz not null default app_now()
);

alter table public.payment_idempotency_keys enable row level security;
revoke all on public.payment_idempotency_keys from public, anon, authenticated;

create or replace function public.rpc_pay_reader_charges_idempotent(
  p_user_id         uuid,
  p_charge_ids      uuid[],
  p_method          text,
  p_idempotency_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_key      text := nullif(btrim(p_idempotency_key), '');
  v_cached   jsonb;
  v_result   jsonb;
begin
  if v_key is not null then
    perform pg_advisory_xact_lock(hashtext('pay_charges:' || v_key));
    select response into v_cached
    from public.payment_idempotency_keys
    where key = 'pay_charges:' || v_key
      and scope = 'pay_reader_charges'
      and uid = p_user_id;

    if found then
      return v_cached || jsonb_build_object('idempotent_replay', true);
    end if;
  end if;

  v_result := public.rpc_pay_reader_charges_for_user(p_user_id, p_charge_ids, p_method);

  if v_key is not null and coalesce((v_result ->> 'success')::boolean, false) then
    insert into public.payment_idempotency_keys (key, scope, uid, response)
    values ('pay_charges:' || v_key, 'pay_reader_charges', p_user_id, v_result)
    on conflict (key) do nothing;
  end if;

  return v_result;
end;
$$;

revoke execute on function public.rpc_pay_reader_charges_idempotent(uuid, uuid[], text, text) from public, anon, authenticated;
grant execute on function public.rpc_pay_reader_charges_idempotent(uuid, uuid[], text, text) to service_role;

create or replace function public.rpc_settle_counter_charge_idempotent(
  p_admin_id         uuid,
  p_charge_id        uuid,
  p_amount_collected integer,
  p_notes            text default null,
  p_idempotency_key  text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_key      text := nullif(btrim(p_idempotency_key), '');
  v_cached   jsonb;
  v_result   jsonb;
begin
  if v_key is not null then
    perform pg_advisory_xact_lock(hashtext('counter_charge:' || v_key));
    select response into v_cached
    from public.payment_idempotency_keys
    where key = 'counter_charge:' || v_key
      and scope = 'record_counter_payment';

    if found then
      return v_cached || jsonb_build_object('idempotent_replay', true);
    end if;
  end if;

  v_result := public.rpc_settle_counter_charge_for_admin(
    p_admin_id,
    p_charge_id,
    p_amount_collected,
    p_notes
  );

  if v_key is not null and coalesce((v_result ->> 'success')::boolean, false) then
    insert into public.payment_idempotency_keys (key, scope, uid, response)
    values ('counter_charge:' || v_key, 'record_counter_payment', p_admin_id, v_result)
    on conflict (key) do nothing;
  end if;

  return v_result;
end;
$$;

revoke execute on function public.rpc_settle_counter_charge_idempotent(uuid, uuid, integer, text, text) from public, anon, authenticated;
grant execute on function public.rpc_settle_counter_charge_idempotent(uuid, uuid, integer, text, text) to service_role;

-- -----------------------------------------------------------------------------
-- 6. Scheduled pg_cron jobs (FR-SYS-01, FR-NOTIF-02/03, FR-CART-06, FR-RES-03)
--    All functions are pure SQL, idempotent, app_now()-aware, and service_role only.
-- -----------------------------------------------------------------------------

-- 6.1 job_nightly_loans: overdue transitions, daily fine accrual (capped at
--     replacement_price), and 60-day auto-lost conversion.
create or replace function public.job_nightly_loans()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now                timestamptz := public.app_now();
  v_rate               integer := 5000;
  v_transitioned       integer := 0;
  v_fines_updated      integer := 0;
  v_auto_lost          integer := 0;
  v_item               record;
  v_due                timestamptz;
  v_overdue_days       integer;
  v_cap                integer;
  v_paid_overdue       integer;
  v_target_unpaid      integer;
  v_existing_charge_id uuid;
  v_remaining_debt     integer;
begin
  -- Step A: Transition borrowed -> overdue when due_at < app_now()
  update public.loan_items
  set status = 'overdue',
      updated_at = v_now
  where status = 'borrowed'
    and coalesce(due_at, due_date) < v_now;
  get diagnostics v_transitioned = row_count;

  -- Step B: Accrue daily overdue fines & convert >= 60 days overdue to lost
  for v_item in
    select
      li.id, li.uid, li.book_id, li.copy_id, li.due_at, li.due_date,
      b.title as book_title,
      coalesce(b.replacement_price, 150000) as replacement_price,
      p.email, p.full_name
    from public.loan_items li
    join public.books b on b.id = li.book_id
    join public.profiles p on p.id = li.uid
    where li.status = 'overdue'
    for update of li
  loop
    v_due := coalesce(v_item.due_at, v_item.due_date);
    if v_due is null or v_due >= v_now then
      continue;
    end if;

    v_overdue_days := greatest(1, ceil(extract(epoch from (v_now - v_due)) / 86400.0)::integer);
    v_cap := greatest(0, coalesce(v_item.replacement_price, 150000));

    if v_overdue_days >= 60 then
      -- Auto-lost conversion at 60 days overdue (UC-18)
      update public.loan_items
      set status = 'lost',
          lost_at = coalesce(lost_at, v_now),
          updated_at = v_now
      where id = v_item.id;

      if v_item.copy_id is not null then
        update public.copies
        set status = 'lost',
            updated_at = v_now
        where id = v_item.copy_id
          and status <> 'lost';
      end if;

      -- Freeze unpaid overdue_fine on this item
      update public.charges
      set frozen = true,
          updated_at = v_now
      where loan_item_id = v_item.id
        and type = 'overdue_fine'
        and status = 'unpaid';

      -- Create loss_fee charge if not already created
      if not exists (
        select 1 from public.charges
        where loan_item_id = v_item.id
          and type = 'loss_fee'
      ) then
        insert into public.charges (uid, type, loan_item_id, amount, status, rate, notes)
        values (
          v_item.uid,
          'loss_fee',
          v_item.id,
          v_cap,
          'unpaid',
          v_cap,
          format('Auto-converted to lost after %s days overdue', v_overdue_days)
        );
      end if;

      select coalesce(sum(amount), 0)::integer into v_remaining_debt
      from public.charges
      where uid = v_item.uid and status = 'unpaid';

      update public.profiles
      set status = case when status = 'active' then 'restricted' else status end,
          debt_outstanding = v_remaining_debt,
          updated_at = v_now
      where id = v_item.uid;

      insert into public.notifications (uid, type, title, body, ref_type, ref_id, dedupe_key)
      values (
        v_item.uid,
        'lost',
        'Overdue book marked lost',
        format('"%s" reached 60 days overdue and was marked lost. A replacement charge of %s VND has been added and your account is restricted.', v_item.book_title, v_cap),
        'loan_item',
        v_item.id,
        'auto-lost:' || v_item.id::text
      )
      on conflict (uid, dedupe_key) where dedupe_key is not null do nothing;

      if v_item.email is not null then
        insert into public.email_outbox ("to", template, payload, dedupe_key)
        values (
          v_item.email,
          'loan_auto_lost',
          jsonb_build_object(
            'student_name', v_item.full_name,
            'book_title', v_item.book_title,
            'replacement_price', v_cap,
            'loan_item_id', v_item.id
          ),
          'email:auto-lost:' || v_item.id::text
        )
        on conflict (dedupe_key) do nothing;
      end if;

      v_auto_lost := v_auto_lost + 1;
    else
      -- Accrue daily fine capped at replacement_price minus already-paid overdue fines
      select coalesce(sum(amount), 0)::integer into v_paid_overdue
      from public.charges
      where loan_item_id = v_item.id
        and type = 'overdue_fine'
        and status = 'paid';

      v_target_unpaid := greatest(0, least(v_overdue_days * v_rate, v_cap) - v_paid_overdue);

      if v_target_unpaid > 0 then
        select id into v_existing_charge_id
        from public.charges
        where loan_item_id = v_item.id
          and type = 'overdue_fine'
          and status = 'unpaid'
          and frozen = false
        order by created_at desc
        limit 1;

        if v_existing_charge_id is not null then
          update public.charges
          set amount = v_target_unpaid,
              days_to = v_now,
              rate = v_rate,
              updated_at = v_now
          where id = v_existing_charge_id
            and amount is distinct from v_target_unpaid;
        else
          insert into public.charges (uid, type, loan_item_id, amount, status, days_from, days_to, rate, notes)
          values (
            v_item.uid,
            'overdue_fine',
            v_item.id,
            v_target_unpaid,
            'unpaid',
            v_due,
            v_now,
            v_rate,
            format('Accrued overdue fine (%s days)', v_overdue_days)
          );
        end if;

        select coalesce(sum(amount), 0)::integer into v_remaining_debt
        from public.charges
        where uid = v_item.uid and status = 'unpaid';

        update public.profiles
        set debt_outstanding = v_remaining_debt,
            updated_at = v_now
        where id = v_item.uid;

        v_fines_updated := v_fines_updated + 1;
      end if;
    end if;
  end loop;

  return jsonb_build_object(
    'success', true,
    'transitioned_overdue', v_transitioned,
    'fines_updated', v_fines_updated,
    'auto_lost', v_auto_lost
  );
end;
$$;

-- 6.2 job_due_notifications: due-soon (<= 24h) and overdue daily reminders
create or replace function public.job_due_notifications()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now         timestamptz := public.app_now();
  v_day_key     text := to_char(v_now at time zone 'UTC', 'YYYYMMDD');
  v_due_soon    integer := 0;
  v_overdue_cnt integer := 0;
  v_item        record;
  v_dedupe      text;
begin
  -- Due within next 24 hours
  for v_item in
    select li.id, li.uid, coalesce(li.due_at, li.due_date) as due_ts, b.title as book_title, p.email, p.full_name
    from public.loan_items li
    join public.books b on b.id = li.book_id
    join public.profiles p on p.id = li.uid
    where li.status = 'borrowed'
      and coalesce(li.due_at, li.due_date) > v_now
      and coalesce(li.due_at, li.due_date) <= v_now + interval '24 hours'
  loop
    v_dedupe := 'due-soon:' || v_item.id::text || ':' || v_day_key;
    insert into public.notifications (uid, type, title, body, ref_type, ref_id, dedupe_key)
    values (
      v_item.uid,
      'reminder',
      'Book due soon',
      format('"%s" is due on %s. Return or renew it on time to avoid overdue fines.', v_item.book_title, to_char(v_item.due_ts, 'DD Mon YYYY HH24:MI')),
      'loan_item',
      v_item.id,
      v_dedupe
    )
    on conflict (uid, dedupe_key) where dedupe_key is not null do nothing;

    if v_item.email is not null then
      insert into public.email_outbox ("to", template, payload, dedupe_key)
      values (
        v_item.email,
        'due_soon',
        jsonb_build_object('student_name', v_item.full_name, 'book_title', v_item.book_title, 'due_at', v_item.due_ts),
        'email:' || v_dedupe
      )
      on conflict (dedupe_key) do nothing;
    end if;
    v_due_soon := v_due_soon + 1;
  end loop;

  -- Overdue reminders (once per day)
  for v_item in
    select li.id, li.uid, coalesce(li.due_at, li.due_date) as due_ts, b.title as book_title, p.email, p.full_name
    from public.loan_items li
    join public.books b on b.id = li.book_id
    join public.profiles p on p.id = li.uid
    where li.status = 'overdue'
  loop
    v_dedupe := 'overdue-rem:' || v_item.id::text || ':' || v_day_key;
    insert into public.notifications (uid, type, title, body, ref_type, ref_id, dedupe_key)
    values (
      v_item.uid,
      'reminder',
      'Overdue book reminder',
      format('"%s" is overdue since %s. Please return it as soon as possible.', v_item.book_title, to_char(v_item.due_ts, 'DD Mon YYYY')),
      'loan_item',
      v_item.id,
      v_dedupe
    )
    on conflict (uid, dedupe_key) where dedupe_key is not null do nothing;

    if v_item.email is not null then
      insert into public.email_outbox ("to", template, payload, dedupe_key)
      values (
        v_item.email,
        'overdue_reminder',
        jsonb_build_object('student_name', v_item.full_name, 'book_title', v_item.book_title, 'due_at', v_item.due_ts),
        'email:' || v_dedupe
      )
      on conflict (dedupe_key) do nothing;
    end if;
    v_overdue_cnt := v_overdue_cnt + 1;
  end loop;

  return jsonb_build_object('success', true, 'due_soon_processed', v_due_soon, 'overdue_processed', v_overdue_cnt);
end;
$$;

-- 6.3 job_hold_expiry: expire 48h reservation holds, record strike/30-day ban,
--     and promote next waiting reservation FIFO (or release copy to available).
create or replace function public.job_hold_expiry()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now           timestamptz := public.app_now();
  v_res           record;
  v_next_res      record;
  v_next_student  record;
  v_strikes       integer;
  v_ban_until     timestamptz;
  v_pickup_code   text;
  v_expired_count integer := 0;
  v_promoted      integer := 0;
begin
  for v_res in
    select r.*, b.title as book_title, p.email, p.full_name, p.reservation_strikes
    from public.reservations r
    join public.books b on b.id = r.book_id
    join public.profiles p on p.id = r.uid
    where r.status = 'ready_for_pickup'
      and r.hold_until is not null
      and r.hold_until <= v_now
    for update of r
  loop
    update public.reservations
    set status = 'expired',
        outcome = 'hold_expired',
        updated_at = v_now
    where id = v_res.id;

    insert into public.reservation_strike_events (uid, reservation_id, reason, occurred_at)
    values (v_res.uid, v_res.id, 'Pickup hold expired (48h)', v_now);

    v_strikes := coalesce(v_res.reservation_strikes, 0) + 1;
    v_ban_until := case when v_strikes >= 3 then v_now + interval '30 days' else null end;

    update public.profiles
    set reservation_strikes = case when v_strikes >= 3 then 0 else v_strikes end,
        reservation_ban_until = coalesce(v_ban_until, reservation_ban_until),
        updated_at = v_now
    where id = v_res.uid;

    insert into public.notifications (uid, type, title, body, ref_type, ref_id, dedupe_key)
    values (
      v_res.uid,
      'hold_expired',
      'Reservation hold expired',
      case
        when v_ban_until is not null then
          format('Your 48-hour pickup hold for "%s" expired. After 3 strikes, reservations are paused until %s.', v_res.book_title, to_char(v_ban_until, 'DD Mon YYYY'))
        else
          format('Your 48-hour pickup hold for "%s" expired (strike %s/3).', v_res.book_title, v_strikes)
      end,
      'reservation',
      v_res.id,
      'hold-expired:' || v_res.id::text
    )
    on conflict (uid, dedupe_key) where dedupe_key is not null do nothing;

    if v_res.email is not null then
      insert into public.email_outbox ("to", template, payload, dedupe_key)
      values (
        v_res.email,
        'hold_expired',
        jsonb_build_object('student_name', v_res.full_name, 'book_title', v_res.book_title, 'strikes', v_strikes, 'ban_until', v_ban_until),
        'email:hold-expired:' || v_res.id::text
      )
      on conflict (dedupe_key) do nothing;
    end if;

    -- Promote next waiting reservation FIFO or release copy to available
    if v_res.copy_id is not null then
      select * into v_next_res
      from public.reservations
      where book_id = v_res.book_id
        and status = 'waiting'
      order by coalesce(queue_position, 999999), created_at asc
      limit 1
      for update skip locked;

      if found then
        v_pickup_code := public.next_pickup_code();
        update public.reservations
        set status = 'ready_for_pickup',
            copy_id = v_res.copy_id,
            hold_until = v_now + interval '48 hours',
            pickup_code = v_pickup_code,
            queue_position = null,
            updated_at = v_now
        where id = v_next_res.id;

        update public.copies
        set status = 'held',
            held_for_type = 'reservation',
            held_for_id = v_next_res.id,
            held_until = v_now + interval '48 hours',
            updated_at = v_now
        where id = v_res.copy_id;

        select * into v_next_student from public.profiles where id = v_next_res.uid;
        insert into public.notifications (uid, type, title, body, ref_type, ref_id, dedupe_key)
        values (
          v_next_res.uid,
          'reservation_ready',
          'Reserved book ready for pickup',
          format('"%s" is now ready for pickup! Code: %s (48-hour hold).', v_res.book_title, v_pickup_code),
          'reservation',
          v_next_res.id,
          'res-promoted:' || v_next_res.id::text || ':' || v_pickup_code
        )
        on conflict (uid, dedupe_key) where dedupe_key is not null do nothing;

        if v_next_student.email is not null then
          insert into public.email_outbox ("to", template, payload, dedupe_key)
          values (
            v_next_student.email,
            'reservation_ready',
            jsonb_build_object('student_name', v_next_student.full_name, 'book_title', v_res.book_title, 'pickup_code', v_pickup_code),
            'email:res-promoted:' || v_next_res.id::text || ':' || v_pickup_code
          )
          on conflict (dedupe_key) do nothing;
        end if;

        v_promoted := v_promoted + 1;
      else
        update public.copies
        set status = 'available',
            held_for_type = null,
            held_for_id = null,
            held_until = null,
            updated_at = v_now
        where id = v_res.copy_id;
      end if;
    end if;

    perform public.sync_book_queue_state(v_res.book_id);
    v_expired_count := v_expired_count + 1;
  end loop;

  return jsonb_build_object('success', true, 'expired', v_expired_count, 'promoted', v_promoted);
end;
$$;

-- 6.4 job_payment_expiry: expire unpaid checkout windows (30m online / 48h counter)
--     and uncollected cart pickup holds (48h), releasing copies safely.
create or replace function public.job_payment_expiry()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now             timestamptz := public.app_now();
  v_item            record;
  v_next_res        record;
  v_pickup_code     text;
  v_expired_items   integer := 0;
begin
  for v_item in
    select li.*, b.title as book_title, p.email, p.full_name
    from public.loan_items li
    join public.books b on b.id = li.book_id
    join public.profiles p on p.id = li.uid
    where (
      li.status = 'awaiting_payment'
      and li.payment_deadline is not null
      and li.payment_deadline <= v_now
    ) or (
      li.status = 'ready_for_pickup'
      and li.source = 'cart'
      and li.pickup_deadline is not null
      and li.pickup_deadline <= v_now
    )
    for update of li
  loop
    update public.loan_items
    set status = 'payment_failed',
        notes = coalesce(notes || ' · ', '') || 'Expired automatically (payment/pickup window elapsed)',
        updated_at = v_now
    where id = v_item.id;

    if v_item.request_id is not null then
      update public.payments
      set status = 'expired',
          updated_at = v_now
      where request_id = v_item.request_id
        and status = 'pending';

      update public.loan_requests
      set status = 'expired',
          updated_at = v_now
      where id = v_item.request_id
        and status = 'pending'
        and not exists (
          select 1 from public.loan_items sibling
          where sibling.request_id = v_item.request_id
            and sibling.status in ('awaiting_payment', 'ready_for_pickup', 'borrowed')
        );
    end if;

    -- Release held copy (promoting waiting reservation if any)
    if v_item.copy_id is not null then
      select * into v_next_res
      from public.reservations
      where book_id = v_item.book_id
        and status = 'waiting'
      order by coalesce(queue_position, 999999), created_at asc
      limit 1
      for update skip locked;

      if found then
        v_pickup_code := public.next_pickup_code();
        update public.reservations
        set status = 'ready_for_pickup',
            copy_id = v_item.copy_id,
            hold_until = v_now + interval '48 hours',
            pickup_code = v_pickup_code,
            queue_position = null,
            updated_at = v_now
        where id = v_next_res.id;

        update public.copies
        set status = 'held',
            held_for_type = 'reservation',
            held_for_id = v_next_res.id,
            held_until = v_now + interval '48 hours',
            updated_at = v_now
        where id = v_item.copy_id;

        perform public.sync_book_queue_state(v_item.book_id);
      else
        update public.copies
        set status = 'available',
            held_for_type = null,
            held_for_id = null,
            held_until = null,
            updated_at = v_now
        where id = v_item.copy_id
          and status = 'held';
      end if;
    end if;

    insert into public.notifications (uid, type, title, body, ref_type, ref_id, dedupe_key)
    values (
      v_item.uid,
      'payment_expired',
      'Checkout hold expired',
      format('Your pending checkout for "%s" expired and the reserved copy was released.', v_item.book_title),
      'loan_item',
      v_item.id,
      'payment-expired:' || v_item.id::text
    )
    on conflict (uid, dedupe_key) where dedupe_key is not null do nothing;

    v_expired_items := v_expired_items + 1;
  end loop;

  return jsonb_build_object('success', true, 'expired_items', v_expired_items);
end;
$$;

-- 6.5 job_membership_reminders: 7-day and 1-day membership expiry alerts
create or replace function public.job_membership_reminders()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now    timestamptz := public.app_now();
  v_mem    record;
  v_bucket text;
  v_sent   integer := 0;
  v_dedupe text;
begin
  for v_mem in
    select m.id, m.uid, m.plan_name, m.end_date, p.email, p.full_name
    from public.memberships m
    join public.profiles p on p.id = m.uid
    where m.terminated_at is null
      and m.start_date <= v_now
      and m.end_date > v_now
      and m.end_date <= v_now + interval '7 days'
      and not exists (
        select 1 from public.memberships upcoming
        where upcoming.uid = m.uid
          and upcoming.terminated_at is null
          and upcoming.end_date > m.end_date
      )
  loop
    v_bucket := case when v_mem.end_date <= v_now + interval '24 hours' then '1d' else '7d' end;
    v_dedupe := 'mem-expiring:' || v_mem.id::text || ':' || v_bucket;

    insert into public.notifications (uid, type, title, body, ref_type, ref_id, dedupe_key)
    values (
      v_mem.uid,
      'membership_expiring',
      'Membership expiring soon',
      format('Your %s membership expires on %s. Renew early to keep member privileges uninterrupted.', v_mem.plan_name, to_char(v_mem.end_date, 'DD Mon YYYY')),
      'membership',
      v_mem.id,
      v_dedupe
    )
    on conflict (uid, dedupe_key) where dedupe_key is not null do nothing;

    if v_mem.email is not null then
      insert into public.email_outbox ("to", template, payload, dedupe_key)
      values (
        v_mem.email,
        'membership_expiring',
        jsonb_build_object('student_name', v_mem.full_name, 'plan_name', v_mem.plan_name, 'end_date', v_mem.end_date),
        'email:' || v_dedupe
      )
      on conflict (dedupe_key) do nothing;
    end if;

    v_sent := v_sent + 1;
  end loop;

  return jsonb_build_object('success', true, 'reminders_processed', v_sent);
end;
$$;

-- 6.6 job_pickup_warnings: 12-hour pickup window ending warnings
create or replace function public.job_pickup_warnings()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now    timestamptz := public.app_now();
  v_row    record;
  v_count  integer := 0;
  v_dedupe text;
begin
  -- Ready-for-pickup loan_items ending within 12h
  for v_row in
    select li.id, li.uid, li.pickup_deadline as deadline, b.title as book_title, p.email, p.full_name
    from public.loan_items li
    join public.books b on b.id = li.book_id
    join public.profiles p on p.id = li.uid
    where li.status = 'ready_for_pickup'
      and li.pickup_deadline is not null
      and li.pickup_deadline > v_now
      and li.pickup_deadline <= v_now + interval '12 hours'
  loop
    v_dedupe := 'pickup-warn:loan:' || v_row.id::text;
    insert into public.notifications (uid, type, title, body, ref_type, ref_id, dedupe_key)
    values (
      v_row.uid,
      'pickup_warning',
      'Pickup window ending soon',
      format('Pick up "%s" before %s or your checkout hold will expire.', v_row.book_title, to_char(v_row.deadline, 'DD Mon YYYY HH24:MI')),
      'loan_item',
      v_row.id,
      v_dedupe
    )
    on conflict (uid, dedupe_key) where dedupe_key is not null do nothing;
    v_count := v_count + 1;
  end loop;

  -- Ready-for-pickup reservations ending within 12h
  for v_row in
    select r.id, r.uid, r.hold_until as deadline, b.title as book_title, p.email, p.full_name
    from public.reservations r
    join public.books b on b.id = r.book_id
    join public.profiles p on p.id = r.uid
    where r.status = 'ready_for_pickup'
      and r.hold_until is not null
      and r.hold_until > v_now
      and r.hold_until <= v_now + interval '12 hours'
  loop
    v_dedupe := 'pickup-warn:res:' || v_row.id::text;
    insert into public.notifications (uid, type, title, body, ref_type, ref_id, dedupe_key)
    values (
      v_row.uid,
      'pickup_warning',
      'Reservation pickup window ending soon',
      format('Collect your reserved copy of "%s" before %s to avoid a no-show strike.', v_row.book_title, to_char(v_row.deadline, 'DD Mon YYYY HH24:MI')),
      'reservation',
      v_row.id,
      v_dedupe
    )
    on conflict (uid, dedupe_key) where dedupe_key is not null do nothing;
    v_count := v_count + 1;
  end loop;

  return jsonb_build_object('success', true, 'warnings_processed', v_count);
end;
$$;

-- 6.7 job_unverified_cleanup: remove unverified student accounts older than 7 days
create or replace function public.job_unverified_cleanup()
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_now     timestamptz := public.app_now();
  v_deleted integer := 0;
begin
  delete from auth.users u
  where u.email_confirmed_at is null
    and u.created_at < v_now - interval '7 days'
    and exists (
      select 1 from public.profiles p
      where p.id = u.id
        and p.role = 'student'
        and p.status = 'unverified'
    )
    and not exists (select 1 from public.loan_items li where li.uid = u.id)
    and not exists (select 1 from public.receipts r where r.uid = u.id);

  get diagnostics v_deleted = row_count;
  return jsonb_build_object('success', true, 'deleted_unverified', v_deleted);
end;
$$;

-- 6.8 job_ttl_cleanup: prune old chats (30d), outbox (90d), login attempts (30d),
--     and payment idempotency keys (30d).
create or replace function public.job_ttl_cleanup()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now       timestamptz := public.app_now();
  v_chats     integer := 0;
  v_outbox    integer := 0;
  v_attempts  integer := 0;
  v_idem      integer := 0;
begin
  delete from public.chats where updated_at < v_now - interval '30 days';
  get diagnostics v_chats = row_count;

  delete from public.email_outbox
  where status in ('sent', 'failed')
    and updated_at < v_now - interval '90 days';
  get diagnostics v_outbox = row_count;

  delete from public.auth_login_attempts
  where updated_at < v_now - interval '30 days';
  get diagnostics v_attempts = row_count;

  delete from public.payment_idempotency_keys
  where created_at < v_now - interval '30 days';
  get diagnostics v_idem = row_count;

  return jsonb_build_object(
    'success', true,
    'chats_deleted', v_chats,
    'outbox_deleted', v_outbox,
    'login_attempts_deleted', v_attempts,
    'idempotency_keys_deleted', v_idem
  );
end;
$$;

-- 6.9 job_reconcile: reconcile denormalized book copy counts & profile debt
create or replace function public.job_reconcile()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_books_fixed    integer := 0;
  v_profiles_fixed integer := 0;
begin
  with counts as (
    select
      b.id,
      count(c.id) filter (where c.status <> 'retired')::integer as actual_total,
      count(c.id) filter (where c.status = 'available')::integer as actual_avail
    from public.books b
    left join public.copies c on c.book_id = b.id
    group by b.id
  )
  update public.books b
  set total_copies = counts.actual_total,
      available_copies = counts.actual_avail
  from counts
  where b.id = counts.id
    and (b.total_copies is distinct from counts.actual_total
      or b.available_copies is distinct from counts.actual_avail);
  get diagnostics v_books_fixed = row_count;

  with debts as (
    select
      p.id,
      coalesce(sum(ch.amount) filter (where ch.status = 'unpaid'), 0)::integer as actual_debt
    from public.profiles p
    left join public.charges ch on ch.uid = p.id
    group by p.id
  )
  update public.profiles p
  set debt_outstanding = debts.actual_debt
  from debts
  where p.id = debts.id
    and p.debt_outstanding is distinct from debts.actual_debt;
  get diagnostics v_profiles_fixed = row_count;

  return jsonb_build_object(
    'success', true,
    'books_reconciled', v_books_fixed,
    'profiles_reconciled', v_profiles_fixed
  );
end;
$$;

-- 6.10 job_imports_storage_cleanup: remove imports bucket objects older than 7 days
create or replace function public.job_imports_storage_cleanup()
returns jsonb
language plpgsql
security definer
set search_path = public, storage
as $$
declare
  v_now     timestamptz := public.app_now();
  v_deleted integer := 0;
begin
  delete from storage.objects
  where bucket_id = 'imports'
    and created_at < v_now - interval '7 days';
  get diagnostics v_deleted = row_count;

  return jsonb_build_object('success', true, 'imports_deleted', v_deleted);
end;
$$;

-- Lock down all job functions to service_role only
revoke execute on function public.job_nightly_loans() from public, anon, authenticated;
revoke execute on function public.job_due_notifications() from public, anon, authenticated;
revoke execute on function public.job_hold_expiry() from public, anon, authenticated;
revoke execute on function public.job_payment_expiry() from public, anon, authenticated;
revoke execute on function public.job_membership_reminders() from public, anon, authenticated;
revoke execute on function public.job_pickup_warnings() from public, anon, authenticated;
revoke execute on function public.job_unverified_cleanup() from public, anon, authenticated;
revoke execute on function public.job_ttl_cleanup() from public, anon, authenticated;
revoke execute on function public.job_reconcile() from public, anon, authenticated;
revoke execute on function public.job_imports_storage_cleanup() from public, anon, authenticated;

grant execute on function public.job_nightly_loans() to service_role;
grant execute on function public.job_due_notifications() to service_role;
grant execute on function public.job_hold_expiry() to service_role;
grant execute on function public.job_payment_expiry() to service_role;
grant execute on function public.job_membership_reminders() to service_role;
grant execute on function public.job_pickup_warnings() to service_role;
grant execute on function public.job_unverified_cleanup() to service_role;
grant execute on function public.job_ttl_cleanup() to service_role;
grant execute on function public.job_reconcile() to service_role;
grant execute on function public.job_imports_storage_cleanup() to service_role;

-- Schedule all pure-SQL jobs in pg_cron (idempotent, guarded by pg_cron presence)
do $do$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if not exists (select 1 from cron.job where jobname = 'job-nightly-loans') then
      perform cron.schedule('job-nightly-loans', '5 17 * * *', $job$select public.job_nightly_loans()$job$);
    end if;
    if not exists (select 1 from cron.job where jobname = 'job-due-notifications') then
      perform cron.schedule('job-due-notifications', '0 1 * * *', $job$select public.job_due_notifications()$job$);
    end if;
    if not exists (select 1 from cron.job where jobname = 'job-hold-expiry') then
      perform cron.schedule('job-hold-expiry', '*/15 * * * *', $job$select public.job_hold_expiry()$job$);
    end if;
    if not exists (select 1 from cron.job where jobname = 'job-payment-expiry') then
      perform cron.schedule('job-payment-expiry', '*/10 * * * *', $job$select public.job_payment_expiry()$job$);
    end if;
    if not exists (select 1 from cron.job where jobname = 'job-membership-reminders') then
      perform cron.schedule('job-membership-reminders', '15 1 * * *', $job$select public.job_membership_reminders()$job$);
    end if;
    if not exists (select 1 from cron.job where jobname = 'job-pickup-warnings') then
      perform cron.schedule('job-pickup-warnings', '30 * * * *', $job$select public.job_pickup_warnings()$job$);
    end if;
    if not exists (select 1 from cron.job where jobname = 'unverified-cleanup') then
      perform cron.schedule('unverified-cleanup', '20 19 * * *', $job$select public.job_unverified_cleanup()$job$);
    end if;
    if not exists (select 1 from cron.job where jobname = 'ttl-cleanup') then
      perform cron.schedule('ttl-cleanup', '25 19 * * *', $job$select public.job_ttl_cleanup()$job$);
    end if;
    if not exists (select 1 from cron.job where jobname = 'reconcile') then
      perform cron.schedule('reconcile', '30 19 * * *', $job$select public.job_reconcile()$job$);
    end if;
    if not exists (select 1 from cron.job where jobname = 'imports-storage-cleanup') then
      perform cron.schedule('imports-storage-cleanup', '35 19 * * *', $job$select public.job_imports_storage_cleanup()$job$);
    end if;
  end if;
end;
$do$;

notify pgrst, 'reload schema';
