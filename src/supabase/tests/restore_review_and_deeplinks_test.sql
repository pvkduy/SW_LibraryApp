-- =============================================================================
-- ShelfHelp — Restore-Ready Alerts & Notification Deep-Links pgTAP test
-- Verifies migration 0035:
--   * Online loss_fee settlement emits 'account_restore_ready' to admins with
--     ref_type = 'profile' and ref_id = student_id, and 'fines' ref to reader.
--   * Split payment (loss_fee first, extra fine second) never silently unlocks
--     a restricted account, and only emits 'account_restore_ready' once debt=0.
--   * Counter loss_fee settlement mirrors Path B (stamps lost_resolved_at,
--     waives linked overdue_fine, keeps restricted, sets ready_for_restore).
-- =============================================================================

begin;
create extension if not exists pgtap;

select plan(9);

-- 1. Setup: mark student 3333's overdue loan lost + add an extra damage_fee so split-payment is tested
select ok(
  (public.rpc_mark_loan_lost_for_admin(
    '22222222-2222-2222-2222-222222222222'::uuid,
    'bbbb3333-3333-3333-3333-333333333333'::uuid,
    'Migration 0035 split-payment test'
  )->>'success')::boolean,
  'Setup: mark loan lost restricts student 3333'
);

insert into public.charges (id, uid, type, amount, status, notes)
values (
  'cccc9999-9999-9999-9999-999999999999'::uuid,
  '33333333-3333-3333-3333-333333333333'::uuid,
  'damage_fee',
  20000,
  'unpaid',
  'Extra unpaid fee for split-payment test'
);

update public.profiles
set debt_outstanding = (
  select coalesce(sum(amount), 0)
  from public.charges
  where uid = '33333333-3333-3333-3333-333333333333'::uuid and status = 'unpaid'
)
where id = '33333333-3333-3333-3333-333333333333'::uuid;

-- 2. Pay ONLY the loss_fee first (20,000 VND damage_fee still unpaid -> NOT ready_for_restore yet)
do $$
declare
  v_loss_charge_id uuid;
  v_pay jsonb;
begin
  select id into v_loss_charge_id
  from public.charges
  where uid = '33333333-3333-3333-3333-333333333333'::uuid
    and type = 'loss_fee'
    and status = 'unpaid'
  limit 1;

  v_pay := public.rpc_pay_reader_charges_for_user(
    '33333333-3333-3333-3333-333333333333'::uuid,
    array[v_loss_charge_id],
    'online'
  );
  if coalesce((v_pay->>'ready_for_restore')::boolean, true) then
    raise exception 'Should not be ready_for_restore while extra damage_fee remains unpaid: %', v_pay;
  end if;
end $$;

select results_eq(
  $$
    select count(*)::int
    from public.notifications
    where uid = '22222222-2222-2222-2222-222222222222'::uuid
      and type = 'account_restore_ready'
      and ref_id = '33333333-3333-3333-3333-333333333333'::uuid
  $$,
  $$ values (0) $$,
  'No account_restore_ready alert emitted while extra unpaid charge remains'
);

-- 3. Now pay the remaining damage_fee -> account MUST remain restricted (no split-payment loophole)
--    AND admin receives deep-linked account_restore_ready notification!
select results_eq(
  $$
    select
      (res->>'success')::boolean,
      (res->>'account_status')::text,
      (res->>'ready_for_restore')::boolean
    from (
      select public.rpc_pay_reader_charges_for_user(
        '33333333-3333-3333-3333-333333333333'::uuid,
        array['cccc9999-9999-9999-9999-999999999999'::uuid],
        'online'
      ) as res
    ) t
  $$,
  $$ values (true, 'restricted'::text, true) $$,
  'Second split payment keeps restricted status and reports ready_for_restore=true'
);

select results_eq(
  $$
    select type, ref_type, ref_id
    from public.notifications
    where uid = '22222222-2222-2222-2222-222222222222'::uuid
      and type = 'account_restore_ready'
      and ref_id = '33333333-3333-3333-3333-333333333333'::uuid
    limit 1
  $$,
  $$ values ('account_restore_ready'::text, 'profile'::text, '33333333-3333-3333-3333-333333333333'::uuid) $$,
  'Admin receives account_restore_ready notification deep-linked to student profile'
);

select results_eq(
  $$
    select ref_type, ref_id
    from public.notifications
    where uid = '33333333-3333-3333-3333-333333333333'::uuid
      and title = 'Fine payment completed'
    order by created_at desc
    limit 1
  $$,
  $$ values ('fines'::text, '33333333-3333-3333-3333-333333333333'::uuid) $$,
  'Reader fine payment notification carries ref_type=fines for deep linking'
);

-- 4. Counter settlement of loss_fee on student 1111 mirrors Path B & keeps restricted for staff checklist
select ok(
  (public.rpc_mark_loan_lost_for_admin(
    '22222222-2222-2222-2222-222222222222'::uuid,
    'bbbb2222-2222-2222-2222-222222222222'::uuid,
    'Counter Path B test'
  )->>'success')::boolean,
  'Setup: mark loan bbbb2222 lost restricts student 1111'
);

select results_eq(
  $$
    with loss_charge as (
      select id, amount
      from public.charges
      where uid = '11111111-1111-1111-1111-111111111111'::uuid
        and loan_item_id = 'bbbb2222-2222-2222-2222-222222222222'::uuid
        and type = 'loss_fee'
        and status = 'unpaid'
      limit 1
    )
    select
      (res->>'success')::boolean,
      (res->>'account_status')::text,
      (res->>'ready_for_restore')::boolean
    from loss_charge lc,
    lateral (
      select public.rpc_settle_counter_charge_for_admin(
        '22222222-2222-2222-2222-222222222222'::uuid,
        lc.id,
        lc.amount,
        'Counter Path B settlement'
      ) as res
    ) t
  $$,
  $$ values (true, 'restricted'::text, true) $$,
  'Counter loss_fee settlement keeps student restricted and reports ready_for_restore=true'
);

select results_eq(
  $$
    select (lost_resolved_at is not null)
    from public.loan_items
    where id = 'bbbb2222-2222-2222-2222-222222222222'::uuid
  $$,
  $$ values (true) $$,
  'Counter loss_fee settlement stamps lost_resolved_at on lost loan_item'
);

select ok(
  (public.rpc_restore_student_for_admin(
    '22222222-2222-2222-2222-222222222222'::uuid,
    '11111111-1111-1111-1111-111111111111'::uuid,
    'Verified counter Path B settlement'
  )->>'success')::boolean,
  'Admin can restore student 1111 after counter loss_fee settlement'
);

select * from finish();
rollback;
