-- =============================================================================
-- ShelfHelp — Regression pgTAP tests for PA5-UC-Completeness-Audit.md §3
-- Covers:
--   * BUG-08 (UC-06): normalize_vi_exact Vietnamese old/new tone placement
--   * BUG-06 (UC-09/10): rpc_checkout_cart honors student-selected duration_days
--   * BUG-07 (UC-13/18): rpc_pay_reader_charges resolves Path B loss_fee,
--     waives linked overdue_fine, and keeps account restricted until Admin Restore
-- =============================================================================

begin;
create extension if not exists pgtap;

select plan(9);

-- 1. BUG-08: Vietnamese old/new tone-placement normalization
select is(
  public.normalize_vi_exact('Hoà Bình'),
  public.normalize_vi_exact('Hòa Bình'),
  'BUG-08: normalize_vi_exact normalizes oà -> òa'
);

select is(
  public.normalize_vi_exact('Hoạ tiết dân tộc'),
  public.normalize_vi_exact('Họa tiết dân tộc'),
  'BUG-08: normalize_vi_exact normalizes oạ -> ọa'
);

select is(
  public.normalize_vi_exact('Thuý Kiều'),
  public.normalize_vi_exact('Thúy Kiều'),
  'BUG-08: normalize_vi_exact normalizes uý -> úy'
);

-- 2. BUG-06: Activate Yearly Premium (options [7, 14], max 7) for student 1111, then verify
-- selecting duration_days = 7 keeps 7 days instead of forcing 14!
select public.rpc_counter_membership_for_admin(
  '22222222-2222-2222-2222-222222222222'::uuid,
  '11111111-1111-1111-1111-111111111111'::uuid,
  'cash',
  'BUG-06 setup: activate yearly premium'
);

select results_eq(
  $$
    with target_book as (
      select b.id
      from public.books b
      where b.status = 'active'
        and exists (select 1 from public.copies c where c.book_id = b.id and c.status = 'available')
        and not exists (
          select 1 from public.loan_items li
          where li.uid = '11111111-1111-1111-1111-111111111111'::uuid
            and li.book_id = b.id
            and li.status in ('awaiting_payment', 'payment_failed', 'ready_for_pickup', 'borrowed', 'overdue')
        )
      order by b.id asc
      limit 1
    ),
    res as (
      select public.rpc_checkout_cart_for_user(
        '11111111-1111-1111-1111-111111111111'::uuid,
        jsonb_build_array(jsonb_build_object('book_id', (select id from target_book), 'duration_days', 7)),
        'mobile_banking',
        'bug06-test-7days',
        false
      ) as payload
    )
    select (payload->>'success')::boolean, ((payload->'items'->0)->>'duration_days')::integer from res
  $$,
  $$ values (true, 7) $$,
  'BUG-06: Premium member checkout with duration_days=7 persists 7 days instead of forcing 14'
);

-- 3. BUG-07: Paying loss_fee stamps lost_resolved_at, waives linked overdue_fine, keeps restricted until Admin Restore
-- First mark student 3333's overdue loan (bbbb3333...) as lost (creates 95,000 VND loss_fee, keeps 15,000 VND overdue_fine, sets restricted)
select ok(
  (public.rpc_mark_loan_lost_for_admin(
    '22222222-2222-2222-2222-222222222222'::uuid,
    'bbbb3333-3333-3333-3333-333333333333'::uuid,
    'BUG-07 test lost book'
  )->>'success')::boolean,
  'Setup: mark overdue loan as lost sets student restricted with loss_fee'
);

-- Student pays ONLY the loss_fee online (Path B)
do $$
declare
  v_loss_charge_id uuid;
  v_pay jsonb;
begin
  select id into v_loss_charge_id
  from public.charges
  where uid = '33333333-3333-3333-3333-333333333333'::uuid
    and loan_item_id = 'bbbb3333-3333-3333-3333-333333333333'::uuid
    and type = 'loss_fee'
    and status = 'unpaid'
  limit 1;

  v_pay := public.rpc_pay_reader_charges_for_user(
    '33333333-3333-3333-3333-333333333333'::uuid,
    array[v_loss_charge_id],
    'online'
  );
  if not coalesce((v_pay->>'success')::boolean, false) then
    raise exception 'BUG-07 payment failed: %', v_pay;
  end if;
end $$;

select results_eq(
  $$ select (lost_resolved_at is not null) from public.loan_items where id = 'bbbb3333-3333-3333-3333-333333333333'::uuid $$,
  $$ values (true) $$,
  'BUG-07: Paying loss_fee stamps lost_resolved_at on lost loan_item'
);

select results_eq(
  $$
    select status from public.charges
    where loan_item_id = 'bbbb3333-3333-3333-3333-333333333333'::uuid
      and type = 'overdue_fine'
    limit 1
  $$,
  $$ values ('waived'::text) $$,
  'BUG-07: Paying loss_fee waives linked unpaid overdue_fine (no double-charging)'
);

select results_eq(
  $$ select status, debt_outstanding from public.profiles where id = '33333333-3333-3333-3333-333333333333'::uuid $$,
  $$ values ('restricted'::text, 0) $$,
  'BUG-07: Account stays restricted with 0 debt after Path B loss_fee payment until staff Restore review'
);

-- Staff restores the student cleanly via UC-31 checklist now that debt=0 and lost_resolved_at is set
select ok(
  (public.rpc_restore_student_for_admin(
    '22222222-2222-2222-2222-222222222222'::uuid,
    '33333333-3333-3333-3333-333333333333'::uuid,
    'Path B replacement verified; restoring student'
  )->>'success')::boolean,
  'BUG-07: Admin can now restore student via UC-31 checklist once loss_fee settled'
);

select * from finish();
rollback;
