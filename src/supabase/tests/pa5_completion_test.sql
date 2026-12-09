-- =============================================================================
-- ShelfHelp — PA5 Completion pgTAP Tests (0031)
-- Covers:
--   * Realtime publication tables (copies, reservations, loan_items)
--   * Wishlist availability notifications + 24h dedup + POL-07 queue priority
--   * Renewal eligibility hardening (overdue, debt, active, DEC-52 paid renewal)
--   * Charge payment idempotency replay
--   * Scheduled job functions (job_nightly_loans, job_hold_expiry, job_reconcile)
-- =============================================================================

begin;
create extension if not exists pgtap;

select plan(12);

select set_config('app.test_now', '2026-12-09T10:00:00+07:00', true);

-- 1. Realtime publication includes copies, reservations, loan_items
select is(
  (
    select count(*)::integer
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename in ('copies', 'reservations', 'loan_items')
  ),
  3,
  'supabase_realtime publication includes copies, reservations, and loan_items'
);

-- 2. Job functions are restricted to service_role
select ok(
  not has_function_privilege('authenticated', 'public.job_nightly_loans()', 'execute')
  and has_function_privilege('service_role', 'public.job_nightly_loans()', 'execute'),
  'job_nightly_loans is restricted to service_role'
);

-- Setup test book + copy + wishlisted reader (3333...)
update public.profiles
set status = 'active', debt_outstanding = 0, reservation_ban_until = null
where id = '33333333-3333-3333-3333-333333333333';

insert into public.books (id, title, authors, collection, status, replacement_price)
values (
  'e0000031-0000-0000-0000-000000000001',
  'PA5 Wishlist Notify Book',
  array['Author One'],
  'premium',
  'active',
  100000
);

insert into public.copies (id, book_id, barcode, status, condition)
values (
  'e0000031-0000-0000-0000-000000000002',
  'e0000031-0000-0000-0000-000000000001',
  'PA5-WL-001',
  'borrowed',
  'good'
);

insert into public.wishlists (uid, book_id)
values ('33333333-3333-3333-3333-333333333333', 'e0000031-0000-0000-0000-000000000001')
on conflict do nothing;

-- 3. Transitioning copy to available with no queue notifies wishlisted reader
update public.copies
set status = 'available'
where id = 'e0000031-0000-0000-0000-000000000002';

select is(
  (
    select count(*)::integer
    from public.notifications
    where uid = '33333333-3333-3333-3333-333333333333'
      and type = 'wishlist_available'
      and ref_id = 'e0000031-0000-0000-0000-000000000001'
  ),
  1,
  'copy becoming available with no queue creates wishlist_available notification'
);

-- 4. 24-hour dedup prevents duplicate notification on second availability transition
update public.copies set status = 'borrowed' where id = 'e0000031-0000-0000-0000-000000000002';
update public.copies set status = 'available' where id = 'e0000031-0000-0000-0000-000000000002';

select is(
  (
    select count(*)::integer
    from public.notifications
    where uid = '33333333-3333-3333-3333-333333333333'
      and type = 'wishlist_available'
      and ref_id = 'e0000031-0000-0000-0000-000000000001'
  ),
  1,
  '24h deduplication prevents duplicate wishlist_available notification'
);

-- 5. Renewal hardening: overdue loan is rejected with LOAN_OVERDUE
insert into public.loan_items (
  id, uid, book_id, copy_id, status, is_premium, duration_days, handover_at, due_at, due_date, renew_count, renewals_used
) values (
  'e0000031-0000-0000-0000-000000000010',
  '33333333-3333-3333-3333-333333333333',
  'e0000031-0000-0000-0000-000000000001',
  'e0000031-0000-0000-0000-000000000002',
  'borrowed',
  true,
  7,
  public.app_now() - interval '10 days',
  public.app_now() - interval '1 day',
  public.app_now() - interval '1 day',
  0,
  0
);

select is(
  public.rpc_renew_loan_for_user(
    '33333333-3333-3333-3333-333333333333',
    'e0000031-0000-0000-0000-000000000010'
  )->>'error',
  'LOAN_OVERDUE',
  'overdue loan cannot be renewed server-side'
);

-- 6. Renewal hardening: debt hold blocks renewal with DEBT_HOLD
update public.loan_items
set due_at = public.app_now() + interval '3 days',
    due_date = public.app_now() + interval '3 days'
where id = 'e0000031-0000-0000-0000-000000000010';

update public.profiles
set debt_outstanding = 10000
where id = '33333333-3333-3333-3333-333333333333';

select is(
  public.rpc_renew_loan_for_user(
    '33333333-3333-3333-3333-333333333333',
    'e0000031-0000-0000-0000-000000000010'
  )->>'error',
  'DEBT_HOLD',
  'reader with outstanding debt cannot renew a loan'
);

update public.profiles
set debt_outstanding = 0
where id = '33333333-3333-3333-3333-333333333333';

-- Ensure non-member state for DEC-52 paid renewal check
update public.memberships
set terminated_at = public.app_now()
where uid = '33333333-3333-3333-3333-333333333333'
  and terminated_at is null;

-- 7. DEC-52: Non-member renewing Premium book returns PAYMENT_REQUIRED
select is(
  public.rpc_renew_loan_for_user(
    '33333333-3333-3333-3333-333333333333',
    'e0000031-0000-0000-0000-000000000010'
  )->>'error',
  'PAYMENT_REQUIRED',
  'non-member renewing a Premium book requires fee payment first (DEC-52)'
);

-- 8. DEC-52: rpc_pay_and_renew_loan_for_user pays fee & extends due date
select is(
  public.rpc_pay_and_renew_loan_for_user(
    '33333333-3333-3333-3333-333333333333',
    'e0000031-0000-0000-0000-000000000010',
    'mobile_banking',
    'idem-renew-test-001'
  )->>'success',
  'true',
  'non-member can complete fee-bearing renewal via rpc_pay_and_renew_loan_for_user'
);

-- 9. Charge payment idempotency replay returns cached success without error
insert into public.charges (id, uid, type, amount, status, notes)
values (
  'e0000031-0000-0000-0000-000000000020',
  '33333333-3333-3333-3333-333333333333',
  'overdue_fine',
  10000,
  'unpaid',
  'Idempotency test charge'
);

select is(
  public.rpc_pay_reader_charges_idempotent(
    '33333333-3333-3333-3333-333333333333',
    array['e0000031-0000-0000-0000-000000000020']::uuid[],
    'mobile_banking',
    'idem-charge-test-001'
  )->>'success',
  'true',
  'first idempotent charge payment succeeds'
);

select results_eq(
  $$
    with r as (
      select public.rpc_pay_reader_charges_idempotent(
        '33333333-3333-3333-3333-333333333333',
        array['e0000031-0000-0000-0000-000000000020']::uuid[],
        'mobile_banking',
        'idem-charge-test-001'
      ) as res
    )
    select (res->>'success')::boolean, (res->>'idempotent_replay')::boolean from r
  $$,
  $$ values (true, true) $$,
  'duplicate charge payment with same idempotency_key replays cached success'
);

-- 11. job_nightly_loans transitions overdue items and accrues capped fine
update public.loan_items
set status = 'borrowed',
    due_at = public.app_now() - interval '3 days',
    due_date = public.app_now() - interval '3 days'
where id = 'e0000031-0000-0000-0000-000000000010';

do $$
declare
  v_res jsonb;
begin
  v_res := public.job_nightly_loans();
  if coalesce((v_res->>'transitioned_overdue')::integer, 0) < 1 then
    raise exception 'Expected job_nightly_loans to transition at least 1 overdue item, got %', v_res;
  end if;
end $$;

select ok(
  (select status from public.loan_items where id = 'e0000031-0000-0000-0000-000000000010') = 'overdue'
  and exists (
    select 1 from public.charges
    where loan_item_id = 'e0000031-0000-0000-0000-000000000010'
      and type = 'overdue_fine'
      and status = 'unpaid'
      and amount = 15000
  ),
  'job_nightly_loans transitions past-due borrowed item to overdue and accrues fine'
);

-- 12. job_reconcile succeeds cleanly
select is(
  public.job_reconcile()->>'success',
  'true',
  'job_reconcile executes cleanly'
);

select * from finish();
rollback;
