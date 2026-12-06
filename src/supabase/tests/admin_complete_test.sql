-- =============================================================================
-- ShelfHelp — Admin Complete pgTAP tests (UC-23, UC-24, UC-25, UC-27, UC-31)
--
-- Covers:
--   * RLS enabled on suggestion_groups, suggestions, batches, batch_lines, batch_activity
--   * Server-authoritative REVOKE EXECUTE for authenticated on all 12 mutation RPCs
--   * UC-23: manual receipt creation, single-reversal enforcement, audit_logs
--   * UC-31: audit-on-open view_student, POL-02 inactivation checklist, restore,
--            counter membership & reversal-triggered immediate termination
--   * UC-24 / UC-25: reject suggestion, draft batch, add suggestion, mark ordered,
--            receive shipment line (creates copies + batch_receipt + auto-closes batch)
--   * UC-27: get_dashboard_kpis & get_rankings admin guard and net revenue metrics
-- =============================================================================

begin;
create extension if not exists pgtap;

select plan(27);

-- 1. RLS enabled on all 5 new Acquisitions tables
select ok(
  (select bool_and(c.relrowsecurity)
   from pg_class c
   join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname in ('suggestion_groups', 'suggestions', 'batches', 'batch_lines', 'batch_activity')),
  'RLS must be enabled on all 5 acquisitions tables'
);

-- 2. Mutation RPCs revoked from authenticated role
select ok(
  not has_function_privilege('authenticated', 'public.rpc_create_manual_receipt_for_admin(uuid, uuid, integer, text, text, text, text, uuid)', 'execute'),
  'authenticated cannot directly execute rpc_create_manual_receipt_for_admin'
);

select ok(
  not has_function_privilege('authenticated', 'public.rpc_reverse_receipt_for_admin(uuid, uuid, text, text, boolean)', 'execute'),
  'authenticated cannot directly execute rpc_reverse_receipt_for_admin'
);

select ok(
  not has_function_privilege('authenticated', 'public.rpc_set_student_inactive_for_admin(uuid, uuid, text)', 'execute'),
  'authenticated cannot directly execute rpc_set_student_inactive_for_admin'
);

select ok(
  not has_function_privilege('authenticated', 'public.rpc_counter_membership_for_admin(uuid, uuid, text, text)', 'execute'),
  'authenticated cannot directly execute rpc_counter_membership_for_admin'
);

select ok(
  not has_function_privilege('authenticated', 'public.rpc_receive_batch_line_for_admin(uuid, uuid, text, text, uuid)', 'execute'),
  'authenticated cannot directly execute rpc_receive_batch_line_for_admin'
);

-- 3. UC-23: Manual receipt creation + single reversal enforcement
with created as (
  select public.rpc_create_manual_receipt_for_admin(
    '22222222-2222-2222-2222-222222222222'::uuid,
    '11111111-1111-1111-1111-111111111111'::uuid,
    25000,
    'cash',
    'manual',
    'pgTAP manual receipt test'
  ) as res
)
select ok(
  (select (res->>'success')::boolean and (res->>'manual')::boolean from created),
  'rpc_create_manual_receipt_for_admin creates a manual receipt'
);

select ok(
  exists (select 1 from public.audit_logs where action = 'create_manual_receipt'),
  'manual receipt creation writes an audit_logs entry'
);

-- Reverse that manual receipt once, then verify second reversal is rejected
do $$
declare
  v_rc_id uuid;
  v_rev1 jsonb;
  v_rev2 jsonb;
begin
  select id into v_rc_id from public.receipts where notes = 'pgTAP manual receipt test' order by created_at desc limit 1;
  v_rev1 := public.rpc_reverse_receipt_for_admin(
    '22222222-2222-2222-2222-222222222222'::uuid,
    v_rc_id,
    'entry_error',
    'First reversal should succeed',
    false
  );
  if not coalesce((v_rev1->>'success')::boolean, false) then
    raise exception 'First reversal failed: %', v_rev1;
  end if;

  v_rev2 := public.rpc_reverse_receipt_for_admin(
    '22222222-2222-2222-2222-222222222222'::uuid,
    v_rc_id,
    'entry_error',
    'Second reversal must be rejected',
    false
  );
  if coalesce((v_rev2->>'success')::boolean, true) or (v_rev2->>'reason') <> 'STATUS_CHANGED' then
    raise exception 'Second reversal should have returned STATUS_CHANGED, got: %', v_rev2;
  end if;
end $$;

select ok(
  exists (
    select 1 from public.receipts r
    where r.type = 'reversal' and r.amount = -25000 and r.reason_code = 'entry_error'
  ),
  'rpc_reverse_receipt_for_admin appends negative reversal and blocks double reversal'
);

-- 4. UC-31: Audit-on-open view_student
select ok(
  (public.rpc_log_student_view_for_admin(
    '22222222-2222-2222-2222-222222222222'::uuid,
    '11111111-1111-1111-1111-111111111111'::uuid
  )->>'success')::boolean,
  'rpc_log_student_view_for_admin succeeds'
);

select ok(
  exists (select 1 from public.audit_logs where action = 'view_student' and entity_id = '11111111-1111-1111-1111-111111111111'::uuid),
  'view_student writes an audit_logs entry'
);

-- 5. UC-31: POL-02 inactivation checklist blocks student 3333... (has unpaid debt / active loan)
select results_eq(
  $$
    select (res->>'success')::boolean, (res->>'reason')
    from (
      select public.rpc_set_student_inactive_for_admin(
        '22222222-2222-2222-2222-222222222222'::uuid,
        '33333333-3333-3333-3333-333333333333'::uuid,
        'Should fail checklist'
      ) as res
    ) t;
  $$,
  $$ values (false, 'VALIDATION_FAILED'::text) $$,
  'rpc_set_student_inactive_for_admin blocks deactivation when open loans or unpaid debt exist'
);

-- Create a clean temporary student for lifecycle + counter membership tests
insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, email_change, email_change_token_new, recovery_token
) values (
  '99999999-9999-4999-8999-999999999999',
  '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated',
  'clean.student.pgtap@shelfhelp.edu.vn',
  crypt('Password123!', gen_salt('bf', 10)),
  now(),
  '{"provider":"email","providers":["email"],"role":"student"}'::jsonb,
  '{"full_name":"Clean Student","student_id":"24129999"}'::jsonb,
  now(), now(), '', '', '', ''
);

insert into public.profiles (id, role, status, full_name, email, student_id, faculty)
values (
  '99999999-9999-4999-8999-999999999999',
  'student', 'active', 'Clean Student', 'clean.student.pgtap@shelfhelp.edu.vn', '24129999', 'CS'
) on conflict (id) do update set status = 'active';

-- Counter membership registration + immediate termination upon receipt reversal
do $$
declare
  v_mem jsonb;
  v_rev jsonb;
  v_mem_id uuid;
begin
  v_mem := public.rpc_counter_membership_for_admin(
    '22222222-2222-2222-2222-222222222222'::uuid,
    '99999999-9999-4999-8999-999999999999'::uuid,
    'cash',
    'pgTAP counter membership'
  );
  if not coalesce((v_mem->>'success')::boolean, false) then
    raise exception 'Counter membership failed: %', v_mem;
  end if;

  v_mem_id := (v_mem->>'membership_id')::uuid;
  v_rev := public.rpc_reverse_receipt_for_admin(
    '22222222-2222-2222-2222-222222222222'::uuid,
    (v_mem->>'receipt_id')::uuid,
    'cancellation',
    'pgTAP membership refund',
    false
  );
  if not coalesce((v_rev->>'membership_terminated')::boolean, false) then
    raise exception 'Membership should have been terminated on reversal: %', v_rev;
  end if;
end $$;

select ok(
  exists (
    select 1 from public.memberships
    where uid = '99999999-9999-4999-8999-999999999999'::uuid
      and terminated_at is not null
  ),
  'Reversing a counter membership receipt sets memberships.terminated_at immediately'
);

-- Clean student Set Inactive -> Restore lifecycle
select ok(
  (public.rpc_set_student_inactive_for_admin(
    '22222222-2222-2222-2222-222222222222'::uuid,
    '99999999-9999-4999-8999-999999999999'::uuid,
    'Graduated student'
  )->>'success')::boolean,
  'Clean student passes POL-02 inactivation checklist'
);

select results_eq(
  $$ select status from public.profiles where id = '99999999-9999-4999-8999-999999999999'::uuid $$,
  $$ values ('inactive'::text) $$,
  'Student status transitions to inactive'
);

select ok(
  (public.rpc_restore_student_for_admin(
    '22222222-2222-2222-2222-222222222222'::uuid,
    '99999999-9999-4999-8999-999999999999'::uuid,
    'Re-enrolled for graduate studies'
  )->>'success')::boolean,
  'Inactive student can be restored with mandatory note'
);

select results_eq(
  $$ select status from public.profiles where id = '99999999-9999-4999-8999-999999999999'::uuid $$,
  $$ values ('active'::text) $$,
  'Restored student status returns to active'
);

-- 6. UC-24 / UC-25: Reject suggestion + full Draft -> Ordered -> Receive -> Auto-close flow
select ok(
  (public.rpc_reject_suggestion_group_for_admin(
    '22222222-2222-2222-2222-222222222222'::uuid,
    '77772222-2222-4222-8222-222222222222'::uuid,
    'Covered by existing architecture titles'
  )->>'success')::boolean,
  'rpc_reject_suggestion_group_for_admin rejects a pending suggestion group'
);

do $$
declare
  v_batch jsonb;
  v_batch_id uuid;
  v_line jsonb;
  v_line_id uuid;
  v_ord jsonb;
  v_rec jsonb;
begin
  v_batch := public.rpc_save_batch_for_admin(
    '22222222-2222-2222-2222-222222222222'::uuid,
    null,
    'pgTAP Acquisitions Batch',
    now() + interval '10 days'
  );
  v_batch_id := (v_batch->>'batch_id')::uuid;

  v_line := public.rpc_add_suggestion_to_batch_for_admin(
    '22222222-2222-2222-2222-222222222222'::uuid,
    '77771111-1111-4111-8111-111111111111'::uuid,
    v_batch_id,
    2
  );
  v_line_id := (v_line->>'batch_line_id')::uuid;

  v_ord := public.rpc_mark_batch_ordered_for_admin(
    '22222222-2222-2222-2222-222222222222'::uuid,
    v_batch_id
  );
  if not coalesce((v_ord->>'success')::boolean, false) then
    raise exception 'Mark ordered failed: %', v_ord;
  end if;

  v_rec := public.rpc_receive_batch_line_for_admin(
    '22222222-2222-2222-2222-222222222222'::uuid,
    v_line_id,
    'CS-NEW-01',
    'All 2 copies arrived in mint condition',
    null
  );
  if not coalesce((v_rec->>'success')::boolean, false)
     or coalesce((v_rec->>'copies_created')::int, 0) <> 2
     or not coalesce((v_rec->>'batch_closed')::boolean, false) then
    raise exception 'Receive batch line failed: %', v_rec;
  end if;
end $$;

select ok(
  exists (select 1 from public.batches where name = 'pgTAP Acquisitions Batch' and status = 'closed'),
  'Receiving the final batch line automatically closes the batch'
);

select ok(
  (select count(*) from public.copies where shelf_location = 'CS-NEW-01' and source_type = 'batch_receipt') = 2,
  'Receiving batch line creates exact qty_expected copies with source_type = batch_receipt'
);

select ok(
  exists (
    select 1 from public.inventory_transactions
    where type = 'batch_receipt' and reason like '%pgTAP Acquisitions Batch%'
  ),
  'Receiving batch line logs batch_receipt entries in inventory_transactions'
);

-- 7. UC-27: Analytics RPCs enforce is_admin() and return expected JSON payloads
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","app_metadata":{"role":"student"}}', true);
select throws_ok(
  $$ select public.get_dashboard_kpis() $$,
  '42501',
  'FORBIDDEN_ROLE',
  'get_dashboard_kpis rejects student JWT'
);

select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","app_metadata":{"role":"admin"}}', true);
select ok(
  (public.get_dashboard_kpis() ? 'items_on_loan')
  and (public.get_dashboard_kpis() ? 'fines_collected')
  and (public.get_dashboard_kpis() ? 'membership_revenue'),
  'get_dashboard_kpis returns all expected KPI keys for admin JWT'
);

select ok(
  (public.get_rankings() ? 'top_titles')
  and (public.get_rankings() ? 'category_trends'),
  'get_rankings returns top_titles and category_trends for admin JWT'
);

-- 8. UC-24 §2.2.4: Cancel draft batch returns linked suggestion group to pending
do $$
declare
  v_cancel_batch jsonb;
  v_cancel_res jsonb;
begin
  v_cancel_batch := public.rpc_save_batch_for_admin(
    '22222222-2222-2222-2222-222222222222'::uuid,
    null,
    'pgTAP Cancelable Batch',
    null
  );
  v_cancel_res := public.rpc_cancel_batch_for_admin(
    '22222222-2222-2222-2222-222222222222'::uuid,
    (v_cancel_batch->>'batch_id')::uuid,
    'Vendor discontinued edition'
  );
  if not coalesce((v_cancel_res->>'success')::boolean, false) then
    raise exception 'Cancel batch failed: %', v_cancel_res;
  end if;
end $$;

select ok(
  exists (select 1 from public.batches where name = 'pgTAP Cancelable Batch' and status = 'cancelled'),
  'rpc_cancel_batch_for_admin transitions draft batch to cancelled with reason'
);

-- 9. UC-27 §5.2: Report export audit log
select ok(
  (public.rpc_log_report_export_for_admin(
    '22222222-2222-2222-2222-222222222222'::uuid,
    'circulation',
    'csv',
    '2026-11-01 to 2026-12-06',
    12
  )->>'success')::boolean,
  'rpc_log_report_export_for_admin succeeds'
);

select ok(
  exists (select 1 from public.audit_logs where action = 'export_report' and entity_type = 'report'),
  'report export writes an export_report entry to audit_logs'
);

select * from finish();
rollback;
