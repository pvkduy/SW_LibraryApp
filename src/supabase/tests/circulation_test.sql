-- =============================================================================
-- ShelfHelp — Circulation & Queues pgTAP test (TS-20, TS-21, TS-24, TS-31, TS-40, TS-43)
--
-- Tests the core business logic for:
--   * rpc_confirm_handover_for_admin (UC-20 / FR-CIRC-02)
--   * rpc_process_return_with_evidence_for_admin (UC-21 / FR-CIRC-03, FR-CIRC-04)
--   * rpc_settle_counter_charge_for_admin (FR-CIRC-07)
--   * rpc_mark_loan_lost_for_admin (FR-CIRC-05)
--   * rpc_cancel_reservation_staff_for_user (UC-29 / FR-RES-05)
--   * rpc_send_loan_reminders_for_admin (UC-30 / FR-NOTIF-04)
--
-- Run: npm run db:test (or supabase test db --workdir src)
-- =============================================================================

begin;
create extension if not exists pgtap;

select plan(30);

select has_function(
  'public',
  'rpc_process_return_with_evidence_for_admin',
  array['uuid', 'text', 'text', 'integer', 'boolean', 'integer', 'text', 'text[]', 'text', 'integer', 'boolean'],
  'admin return RPC should expose the current evidence and copy-status parameters'
);

-- 1. Test Handover confirmation
select lives_ok(
  $$
    select public.rpc_confirm_handover_for_admin(
      '22222222-2222-2222-2222-222222222222'::uuid,
      'bbbb1111-1111-1111-1111-111111111111'::uuid,
      'good',
      'Handover test pgTAP',
      '{}'::text[]
    );
  $$,
  'rpc_confirm_handover should execute cleanly for ready item'
);

-- 2. Verify loan item status transitioned to borrowed and due_date synced
select results_eq(
  $$
    select status, (due_at is not null and due_date is not null)
    from public.loan_items
    where id = 'bbbb1111-1111-1111-1111-111111111111'::uuid;
  $$,
  $$ values ('borrowed'::text, true) $$,
  'Loan item status should transition to borrowed with synced due_at and due_date'
);

-- 3. Test Return calculation on overdue loan (9786040000002-01) — must detect 3 overdue days & NOT double-charge 15,000 VND fine
select results_eq(
  $$
    select (res->>'success')::boolean, (res->>'overdue_days')::int, (res->>'fine_amount')::int
    from (
      select public.rpc_process_return_with_evidence_for_admin(
        '22222222-2222-2222-2222-222222222222'::uuid,
        '9786040000002-01',
        'good',
        0,
        false,
        0,
        null,
        '{}'::text[]
      ) as res
    ) t;
  $$,
  $$ values (true, 3, 15000) $$,
  'rpc_process_return should compute exact 3 overdue days (15,000 VND) on overdue copy'
);

select results_eq(
  $$
    select count(*)::int from public.charges
    where loan_item_id = 'bbbb3333-3333-3333-3333-333333333333'::uuid
      and type = 'overdue_fine'
      and amount = 15000;
  $$,
  $$ values (1) $$,
  'Returning an overdue loan with an existing matching overdue_fine charge must not duplicate the fine'
);

-- 4. Test Settle Counter Charge & Typed Receipt Generation
select lives_ok(
  $$
    select public.rpc_settle_counter_charge_for_admin(
      '22222222-2222-2222-2222-222222222222'::uuid,
      'cccc1111-1111-1111-1111-111111111111'::uuid,
      20000,
      'Test settle pgTAP'
    );
  $$,
  'rpc_settle_counter_charge should settle charge and produce immutable receipt'
);

select results_eq(
  $$
    select type, created_by_id is not null
    from public.receipts
    where charge_id = 'cccc1111-1111-1111-1111-111111111111'::uuid;
  $$,
  $$ values ('overdue_fine'::text, true) $$,
  'Counter settlement receipt should record the exact charge type and librarian created_by_id'
);

-- 5. Test Send Reminders with 24h cooldown (UC-30 / FR-NOTIF-04)
select results_eq(
  $$
    select (res->>'sent_count')::int, (res->>'skipped_count')::int
    from (
      select public.rpc_send_loan_reminders_for_admin(
        '22222222-2222-2222-2222-222222222222'::uuid,
        array['bbbb2222-2222-2222-2222-222222222222'::uuid],
        'bulk',
        false
      ) as res
    ) t;
  $$,
  $$ values (1, 0) $$,
  'First bulk reminder sends to eligible student'
);

select results_eq(
  $$
    select (res->>'sent_count')::int, (res->>'skipped_count')::int
    from (
      select public.rpc_send_loan_reminders_for_admin(
        '22222222-2222-2222-2222-222222222222'::uuid,
        array['bbbb2222-2222-2222-2222-222222222222'::uuid],
        'bulk',
        false
      ) as res
    ) t;
  $$,
  $$ values (0, 1) $$,
  'Second bulk reminder within 24h skips student due to cooldown'
);

-- 6. Test Mark Loan as Lost (FR-CIRC-05)
select results_eq(
  $$
    select (res->>'status')::text, (res->>'student_status')::text
    from (
      select public.rpc_mark_loan_lost_for_admin(
        '22222222-2222-2222-2222-222222222222'::uuid,
        'bbbb2222-2222-2222-2222-222222222222'::uuid,
        'Lost during commute (pgTAP)'
      ) as res
    ) t;
  $$,
  $$ values ('lost'::text, 'restricted'::text) $$,
  'rpc_mark_loan_lost_for_admin marks loan lost and restricts student account'
);

-- 7. Test Staff Reservation Cancellation
select lives_ok(
  $$
    select public.rpc_cancel_reservation_staff_for_user(
      '22222222-2222-2222-2222-222222222222'::uuid,
      'dddd1111-1111-1111-1111-111111111111'::uuid,
      'Patron cancellation pgTAP'
    );
  $$,
  'rpc_cancel_reservation_staff should cancel reservation with reason'
);

select ok(
  not has_function_privilege(
    'authenticated',
    'public.rpc_cancel_reservation_staff(uuid,text)',
    'EXECUTE'
  ),
  'authenticated users cannot directly execute reservation cancellation'
);

select ok(
  not has_function_privilege(
    'authenticated',
    'public.rpc_settle_counter_charge(uuid,integer,text)',
    'EXECUTE'
  ),
  'authenticated users cannot directly execute counter settlement'
);

select ok(
  not has_function_privilege(
    'authenticated',
    'public.rpc_mark_loan_lost_for_admin(uuid,uuid,text)',
    'EXECUTE'
  ),
  'authenticated users cannot directly execute mark loan lost'
);

-- 8. UC-21 TC-UC21-02: Return of unborrowed ('available') and unknown barcodes must be rejected cleanly
select results_eq(
  $$
    select (res->>'success')::boolean, (res->>'reason')::text
    from (
      select public.rpc_process_return_with_evidence_for_admin(
        '22222222-2222-2222-2222-222222222222'::uuid,
        '9780132350884-02',
        'good'
      ) as res
    ) t;
  $$,
  $$ values (false, 'NOT_AVAILABLE'::text) $$,
  'Returning an available copy not on loan returns NOT_AVAILABLE'
);

select results_eq(
  $$
    select (res->>'success')::boolean, (res->>'reason')::text
    from (
      select public.rpc_process_return_with_evidence_for_admin(
        '22222222-2222-2222-2222-222222222222'::uuid,
        'INVALID-BARCODE-01',
        'good'
      ) as res
    ) t;
  $$,
  $$ values (false, 'NOT_FOUND'::text) $$,
  'Returning an unknown copy barcode returns NOT_FOUND'
);

-- 9. UC-21 TC-UC21-04: Returning Clean Code (9780132350884-01) auto-promotes waiting reservation dddd2222...
select results_eq(
  $$
    select (res->>'success')::boolean, (res->>'promoted_reservation_id')::uuid, (res->>'promoted_pickup_code' is not null)
    from (
      select public.rpc_process_return_with_evidence_for_admin(
        '22222222-2222-2222-2222-222222222222'::uuid,
        '9780132350884-01',
        'good',
        0,
        false,
        0,
        null,
        '{}'::text[],
        'available',
        null,
        false
      ) as res
    ) t;
  $$,
  $$ values (true, 'dddd2222-2222-2222-2222-222222222222'::uuid, true) $$,
  'Returning a book with a waiting queue promotes head-of-queue reservation and generates pickup code'
);

select results_eq(
  $$
    select c.status, r.status
    from public.copies c
    join public.reservations r on r.id = 'dddd2222-2222-2222-2222-222222222222'::uuid
    where c.barcode = '9780132350884-01';
  $$,
  $$ values ('held'::text, 'ready_for_pickup'::text) $$,
  'Promoted return copy is locked to held and reservation transitions to ready_for_pickup'
);

-- 10. UC-21 TC-UC21-07: Path A Lost Book Recovery on 9786040000001-01 waives unpaid loss_fee and unlocks account
select results_eq(
  $$
    select (res->>'success')::boolean, (res->>'lost_recovery')::boolean, (res->>'waived_loss_fee')::int
    from (
      select public.rpc_process_return_with_evidence_for_admin(
        '22222222-2222-2222-2222-222222222222'::uuid,
        '9786040000001-01',
        'good',
        0,
        false,
        0,
        'Found in backpack',
        '{}'::text[],
        'available',
        null,
        true
      ) as res
    ) t;
  $$,
  $$ values (true, true, 120000) $$,
  'Path A lost recovery returns copy and waives the 120,000 VND unpaid loss_fee'
);

select results_eq(
  $$
    select li.status, (li.lost_resolved_at is not null), p.status
    from public.loan_items li
    join public.profiles p on p.id = li.uid
    where li.id = 'bbbb2222-2222-2222-2222-222222222222'::uuid;
  $$,
  $$ values ('returned'::text, true, 'active'::text) $$,
  'Path A lost recovery sets returned + lost_resolved_at and unlocks student account when debt is 0'
);

-- 11. UC-21 TC-UC21-09: Custom damage fee without explanatory condition note is rejected server-side
select results_eq(
  $$
    select (res->>'success')::boolean, (res->>'reason')::text
    from (
      select public.rpc_process_return_with_evidence_for_admin(
        '22222222-2222-2222-2222-222222222222'::uuid,
        '9780132350884-02',
        'damaged',
        0,
        false,
        0,
        '',
        '{}'::text[],
        'damaged',
        25000,
        false
      ) as res
    ) t;
  $$,
  $$ values (false, 'VALIDATION_FAILED'::text) $$,
  'Custom damage fee requires a mandatory explanatory condition note'
);

-- 12. UC-21 TC-UC21-07/08/10: Overdue fine capped at replacement_price + damaged return routed to under_repair with counter settlement
with new_loan as (
  insert into public.loan_items (
    id, uid, book_id, copy_id, source, status, duration_days, handover_at, due_at, due_date, condition_out
  )
  select
    'bbbb9999-9999-9999-9999-999999999999'::uuid,
    '11111111-1111-1111-1111-111111111111'::uuid,
    b.id,
    c.id,
    'cart',
    'overdue',
    14,
    app_now() - interval '74 days',
    app_now() - interval '60 days',
    app_now() - interval '60 days',
    'good'
  from public.books b
  join public.copies c on c.book_id = b.id and c.barcode = '9786040000001-01'
  where b.isbn13 = '9786040000001'
  returning copy_id
)
update public.copies set status = 'borrowed' where id in (select copy_id from new_loan);

select results_eq(
  $$
    select (res->>'success')::boolean,
           (res->>'fine_capped')::boolean,
           (res->>'fine_amount')::int,
           (res->>'damage_amount')::int,
           (res->>'settled')::boolean,
           (res->>'payment_method')::text,
           (res->>'copy_status')::text
    from (
      select public.rpc_process_return_for_admin(
        '22222222-2222-2222-2222-222222222222'::uuid,
        '9786040000001-01',
        'damaged',
        30,
        true,
        156000,
        'Water damage on chapters 1-3',
        array['return/bbbb9999-9999-9999-9999-999999999999/11111111-1111-1111-1111-111111111111.jpg'],
        'under_repair',
        null,
        false,
        'transfer'
      ) as res
    ) t;
  $$,
  $$ values (true, true, 120000, 36000, true, 'transfer'::text, 'under_repair'::text) $$,
  '60-day overdue fine caps at 120,000 VND, 30% damage = 36,000 VND, settled via QR transfer, copy routed to under_repair'
);

select results_eq(
  $$
    select c.status, b.available_copies, li.condition_in_notes, array_length(li.condition_in_media, 1)
    from public.copies c
    join public.books b on b.id = c.book_id
    join public.loan_items li on li.id = 'bbbb9999-9999-9999-9999-999999999999'::uuid
    where c.barcode = '9786040000001-01';
  $$,
  $$ values ('under_repair'::text, 0, 'Water damage on chapters 1-3'::text, 1) $$,
  'Damaged return stores notes + media, routes copy to under_repair, and keeps available_copies at 0'
);

-- 13. UC-21 §2.1 Step 10 & §2.2.5: QR receipt method + email_outbox return confirmation enqueued
select results_eq(
  $$
    select count(*)::int
    from public.receipts r
    join public.charges c on c.id = r.charge_id
    where c.loan_item_id = 'bbbb9999-9999-9999-9999-999999999999'::uuid
      and r.method = 'transfer';
  $$,
  $$ values (2) $$,
  'QR/Transfer settlement at counter writes method=transfer on both fine and damage receipts'
);

select results_eq(
  $$
    select count(*)::int from public.email_outbox
    where dedupe_key = 'return_confirmation:bbbb9999-9999-9999-9999-999999999999'
      and status = 'pending';
  $$,
  $$ values (1) $$,
  'Return confirmation email is enqueued into email_outbox with deduplication key'
);

-- 14. UC-21 §3.1 / FR-COND-01: Audited post-return condition correction
select results_eq(
  $$
    select (res->>'success')::boolean, (res->>'reason')::text
    from (
      select public.rpc_correct_return_condition_for_admin(
        '22222222-2222-2222-2222-222222222222'::uuid,
        'bbbb9999-9999-9999-9999-999999999999'::uuid,
        'poor',
        '   '
      ) as res
    ) t;
  $$,
  $$ values (false, 'VALIDATION_FAILED'::text) $$,
  'Condition correction rejects empty reason'
);

select results_eq(
  $$
    select (res->>'success')::boolean, (res->>'old_condition')::text, (res->>'new_condition')::text
    from (
      select public.rpc_correct_return_condition_for_admin(
        '22222222-2222-2222-2222-222222222222'::uuid,
        'bbbb9999-9999-9999-9999-999999999999'::uuid,
        'poor',
        'Re-inspected by head archivist: cover repairable'
      ) as res
    ) t;
  $$,
  $$ values (true, 'damaged'::text, 'poor'::text) $$,
  'Audited condition correction updates returned loan condition_in cleanly'
);

select results_eq(
  $$
    select count(*)::int
    from public.audit_logs
    where action = 'correct_return_condition'
      and entity_id = 'bbbb9999-9999-9999-9999-999999999999'::uuid
      and before->>'condition_in' = 'damaged'
      and after->>'condition_in' = 'poor';
  $$,
  $$ values (1) $$,
  'Condition correction writes immutable audit_logs entry with before and after states'
);

select throws_ok(
  $$
    delete from public.audit_logs
    where entity_id = 'bbbb9999-9999-9999-9999-999999999999'::uuid;
  $$,
  '42501',
  null,
  'audit_logs rows are immutable and reject DELETE'
);

select ok(
  not has_function_privilege(
    'authenticated',
    'public.rpc_correct_return_condition_for_admin(uuid,uuid,text,text)',
    'EXECUTE'
  ),
  'authenticated users cannot directly execute rpc_correct_return_condition_for_admin'
);

select * from finish();
rollback;
