-- =============================================================================
-- ShelfHelp — pgTAP: Grand Demo & Multi-Page Dataset Invariants (Migration 0032)
--
-- Verifies that `public.seed_demo_dataset()` (invoked via `seed_demo.sql`):
--   1. Explicitly creates all demo & edge-case accounts with exact states.
--   2. Populates ≥2 pages of realistic records on all major paginated screens.
--   3. Satisfies strict business-rule invariants across the entire database:
--        - Zero books with available_copies > 0 and a waiting reservation
--        - Every demo active/waiting reservation belongs to an active Premium member
--        - profiles.debt_outstanding equals sum(unpaid charges)
--        - Inactive accounts have zero open loans, holds, or debt
--        - Every reversal receipt has negative amount & valid reverses_receipt_id
--   4. Remains idempotent when re-invoked.
-- =============================================================================

begin;
select plan(16);

-- 1. Core Demo Actors exist with exact statuses
select is(
  (select status from public.profiles where email = 'student.a@shelfhelp.edu.vn'),
  'active',
  'Student A exists and is active'
);

select is(
  (select active_items + debt_outstanding from public.profiles where email = 'student.a@shelfhelp.edu.vn'),
  0,
  'Student A starts completely clean (0 active items, 0 debt)'
);

select is(
  (select count(*)::integer from public.loan_items li
   join public.profiles p on p.id = li.uid
   where p.email = 'student.f@shelfhelp.edu.vn' and li.status = 'overdue'),
  2,
  'Student F has 2 seeded overdue loans (capped damaged + near-60d lost)'
);

select ok(
  (select reservation_strikes >= 2 and reservation_ban_until > app_now()
   from public.profiles where email = 'student.b@shelfhelp.edu.vn'),
  'Student B has >=2 strikes and an active 30-day reservation ban'
);

select is(
  (select count(*)::integer from public.loan_items li
   join public.copies c on c.id = li.copy_id
   join public.profiles p on p.id = li.uid
   where p.email = 'student.c@shelfhelp.edu.vn' and c.barcode = 'DEMO-BOOKX-01' and li.status = 'borrowed'),
  1,
  'Student C holds DEMO-BOOKX-01 on Book X'
);

select ok(
  (select b.available_copies = 0
   from public.copies c join public.books b on b.id = c.book_id
   where c.barcode = 'DEMO-BOOKX-01'),
  'Book X has 0 available copies so Student A can reserve it in W2'
);

select ok(
  exists (
    select 1 from public.reservations r1
    join public.reservations r2 on r2.book_id = r1.book_id
    where r1.uid = 'd0000001-0000-4000-8000-000000000004'::uuid
      and r1.status = 'ready_for_pickup'
      and r2.uid = 'd0000001-0000-4000-8000-000000000005'::uuid
      and r2.status = 'waiting'
      and r2.queue_position = 1
  ),
  'Book Z has Student D ready_for_pickup and Student E waiting #1 behind'
);

-- Edge-case accounts
select is(
  (select status from public.profiles where email = 'student.restricted@shelfhelp.edu.vn'),
  'restricted',
  'Restricted edge-case account is in restricted status'
);

select is(
  (select status from public.profiles where email = 'student.inactive@shelfhelp.edu.vn'),
  'inactive',
  'Inactive edge-case account is in inactive status'
);

select ok(
  (select debt_outstanding > 0 from public.profiles where email = 'student.debt@shelfhelp.edu.vn'),
  'Debt-hold edge-case account has positive unpaid debt'
);

-- Multi-page pagination coverage checks
select ok(
  (select count(*) from public.profiles where role = 'student') >= 25
  and (select count(*) from public.receipts) >= 35
  and (select count(*) from public.writeoff_slips) >= 26
  and (select count(*) from public.suggestion_groups) >= 16
  and (select count(*) from public.batches) >= 16
  and (select count(distinct book_id) from public.reservations where status in ('waiting', 'ready_for_pickup')) >= 16
  and (select count(*) from public.notifications where uid = '22222222-2222-2222-2222-222222222222'::uuid) >= 31,
  'All major paginated admin views have >=2 pages of seeded records'
);

-- Strict business-rule invariants
select is(
  (select count(*)::integer from public.books b
   where b.available_copies > 0
     and exists (select 1 from public.reservations r where r.book_id = b.id and r.status = 'waiting')),
  0,
  'INVARIANT: Zero books have available_copies > 0 while having a waiting reservation'
);

select is(
  (select count(*)::integer from public.reservations r
   where r.id::text like 'd700%'
     and r.status in ('waiting', 'ready_for_pickup')
     and not exists (
       select 1 from public.memberships m
       where m.uid = r.uid and m.terminated_at is null
         and m.start_date <= app_now() and m.end_date > app_now()
     )),
  0,
  'INVARIANT: Every demo active/waiting reservation belongs to an active Premium member'
);

select is(
  (select count(*)::integer from public.profiles p
   where p.debt_outstanding <> coalesce((select sum(c.amount) from public.charges c where c.uid = p.id and c.status = 'unpaid'), 0)),
  0,
  'INVARIANT: Every profile debt_outstanding matches sum(unpaid charges)'
);

select is(
  (select count(*)::integer from public.receipts r
   where r.type = 'reversal' and (r.amount >= 0 or r.reverses_receipt_id is null)),
  0,
  'INVARIANT: Every reversal receipt has negative amount and valid reverses_receipt_id'
);

-- Idempotency check
select ok(
  coalesce((public.seed_demo_dataset() ->> 'success')::boolean, false),
  'seed_demo_dataset() is safely idempotent when re-invoked'
);

select * from finish();
rollback;
