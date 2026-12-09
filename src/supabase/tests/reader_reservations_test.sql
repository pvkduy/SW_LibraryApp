-- =============================================================================
-- ShelfHelp — UC-14 Reader Reservation & Queue Detail pgTAP Tests (0030)
-- =============================================================================

begin;
create extension if not exists pgtap;

select plan(9);

select set_config('app.test_now', '2026-12-09T10:00:00+07:00', true);

-- 1. Privilege checks
select ok(
  not has_function_privilege('authenticated', 'public.rpc_reserve_book(uuid)', 'execute')
  and has_function_privilege('service_role', 'public.rpc_reserve_book(uuid)', 'execute'),
  'rpc_reserve_book is restricted to service_role'
);

select ok(
  has_function_privilege('authenticated', 'public.rpc_get_book_queue(uuid)', 'execute'),
  'rpc_get_book_queue is callable by authenticated readers'
);

-- Seed a test book with 1 borrowed copy (0 available, 1 circulating)
insert into public.books (id, title, authors, collection, status, replacement_price)
values (
  'e0000030-0000-0000-0000-000000000001',
  'UC14 Queue Test Book',
  array['Test Author'],
  'standard',
  'active',
  120000
);

insert into public.copies (id, book_id, barcode, status, condition)
values (
  'e0000030-0000-0000-0000-000000000002',
  'e0000030-0000-0000-0000-000000000001',
  'UC14-TEST-001',
  'borrowed',
  'good'
);

-- Ensure student 3333... is active with zero debt and no ban
update public.profiles
set status = 'active',
    debt_outstanding = 0,
    reservation_ban_until = null
where id = '33333333-3333-3333-3333-333333333333';

-- Remove any active memberships for 3333... to test NOT_MEMBER
update public.memberships
set terminated_at = public.app_now()
where uid = '33333333-3333-3333-3333-333333333333'
  and terminated_at is null;

-- 3. Non-member is rejected with NOT_MEMBER
select set_config('request.jwt.claim.sub', '33333333-3333-3333-3333-333333333333', true);
select is(
  public.rpc_reserve_book('e0000030-0000-0000-0000-000000000001')->>'reason',
  'NOT_MEMBER',
  'non-member cannot reserve an unavailable book'
);

-- Grant active membership with can_reserve = true to 3333...
do $$
declare
  v_plan_id uuid;
  v_pay_id uuid;
  v_rcp_id uuid;
begin
  select id into v_plan_id from public.membership_plans where active = true limit 1;
  insert into public.payments (uid, purpose, amount, method, status)
  values ('33333333-3333-3333-3333-333333333333', 'membership', 50000, 'mobile_banking', 'succeeded')
  returning id into v_pay_id;

  insert into public.receipts (number, uid, amount, method, type, ref_type, ref_id, created_by_type)
  values ('RCP-UC14-TEST-01', '33333333-3333-3333-3333-333333333333', 50000, 'mobile_banking', 'membership', 'payment', v_pay_id, 'system')
  returning id into v_rcp_id;

  insert into public.memberships (
    uid, plan_id, payment_id, receipt_id, plan_name, price_paid,
    privileges_snapshot, max_items, loan_day_options, renewals_per_loan,
    can_reserve, start_date, end_date
  ) values (
    '33333333-3333-3333-3333-333333333333', v_plan_id, v_pay_id, v_rcp_id, 'Monthly', 50000,
    '{"can_reserve": true}'::jsonb, 6, array[7, 14], 2,
    true, public.app_now() - interval '1 day', public.app_now() + interval '29 days'
  );
end $$;

-- 4. Reservation ban blocks reservation
update public.profiles
set reservation_ban_until = public.app_now() + interval '10 days'
where id = '33333333-3333-3333-3333-333333333333';

select is(
  public.rpc_reserve_book('e0000030-0000-0000-0000-000000000001')->>'reason',
  'RESERVATION_BAN',
  'reader with active reservation ban cannot place reservation'
);

update public.profiles
set reservation_ban_until = null
where id = '33333333-3333-3333-3333-333333333333';

-- 5. Debt hold blocks reservation
update public.profiles
set debt_outstanding = 15000
where id = '33333333-3333-3333-3333-333333333333';

select is(
  public.rpc_reserve_book('e0000030-0000-0000-0000-000000000001')->>'reason',
  'DEBT_HOLD',
  'reader with outstanding debt cannot place reservation'
);

update public.profiles
set debt_outstanding = 0
where id = '33333333-3333-3333-3333-333333333333';

-- Add to wishlist first to verify auto-clear on successful reservation
insert into public.wishlists (uid, book_id)
values ('33333333-3333-3333-3333-333333333333', 'e0000030-0000-0000-0000-000000000001')
on conflict do nothing;

-- 6. Eligible member places reservation & clears wishlist
select results_eq(
  $$
    with r as (select public.rpc_reserve_book('e0000030-0000-0000-0000-000000000001') as res)
    select (res->>'success')::boolean, (res->>'queue_position')::integer, (res->>'removed_from_wishlist')::boolean from r
  $$,
  $$ values (true, 1, true) $$,
  'eligible member places reservation at position 1 and clears wishlist'
);

-- 7. Duplicate reservation is blocked
select is(
  public.rpc_reserve_book('e0000030-0000-0000-0000-000000000001')->>'reason',
  'DUPLICATE',
  'duplicate reservation for same book is rejected'
);

-- 8. rpc_get_book_queue returns ordered entries with is_me = true
select results_eq(
  $$
    with q as (select public.rpc_get_book_queue('e0000030-0000-0000-0000-000000000001') as res)
    select (res->>'success')::boolean, (res->'book'->>'queue_length')::integer, (res->'entries'->0->>'is_me')::boolean from q
  $$,
  $$ values (true, 1, true) $$,
  'rpc_get_book_queue returns queue length 1 with caller flagged as is_me'
);

-- 9. Available copy rejects new reservation with PRECONDITION_FAILED
insert into public.copies (id, book_id, barcode, status, condition)
values (
  'e0000030-0000-0000-0000-000000000003',
  'e0000030-0000-0000-0000-000000000001',
  'UC14-TEST-002',
  'available',
  'good'
);

select is(
  public.rpc_reserve_book('e0000030-0000-0000-0000-000000000001')->>'reason',
  'PRECONDITION_FAILED',
  'reserving a book with available copies on shelf is rejected'
);

select * from finish();
rollback;
