-- =============================================================================
-- ShelfHelp — Reader Suggestions pgTAP tests (UC-16 / TS-44, FR-SUGG-01..03)
--
-- Covers:
--   * Server-authoritative REVOKE EXECUTE on submit/withdraw RPCs
--   * Validation: title, author, ISBN checksum, http(s) link, 10..500 char reason
--   * Restricted account block (POL-02)
--   * Automatic grouping by normalized ISBN (demand = 2 across 2 students)
--   * Automatic grouping by accent-insensitive Vietnamese title+author similarity
--   * Duplicate vote guard for same student on same group
--   * 5-open-suggestion quota limit (POL-12 / DEC-31)
--   * Withdraw pending suggestion -> restores quota & decrements group demand
--   * Withdraw blocked on non-pending (in_batch / rejected) suggestion
--   * Live deduplication RPC (rpc_find_suggestion_matches) for catalog & groups
-- =============================================================================

begin;
create extension if not exists pgtap;

select plan(16);

-- 1. Server-authoritative permissions
select ok(
  not has_function_privilege('authenticated', 'public.rpc_submit_suggestion_for_user(uuid, text, text, text, text, text, uuid, text, integer, text)', 'execute'),
  'authenticated cannot directly execute rpc_submit_suggestion_for_user'
);

select ok(
  not has_function_privilege('authenticated', 'public.rpc_withdraw_suggestion_for_user(uuid, uuid)', 'execute'),
  'authenticated cannot directly execute rpc_withdraw_suggestion_for_user'
);

select ok(
  has_function_privilege('authenticated', 'public.rpc_find_suggestion_matches(text, text, text)', 'execute'),
  'authenticated can execute read-only rpc_find_suggestion_matches'
);

-- 2. ISBN checksum helper
select ok(
  public.is_valid_isbn('978-1449373320') and not public.is_valid_isbn('978-1449373329'),
  'is_valid_isbn validates ISBN-13 checksums accurately'
);

-- Ensure clean active test students (1111... and a fresh second active student)
delete from public.suggestions where uid in ('11111111-1111-1111-1111-111111111111'::uuid, '55555555-5555-5555-5555-555555555555'::uuid);
delete from public.suggestion_groups where isbn_norm = '9780596517748';

insert into auth.users (id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, aud, role)
values (
  '55555555-5555-5555-5555-555555555555'::uuid,
  'sugg.student2@shelfhelp.test',
  crypt('Password123!', gen_salt('bf')),
  now(),
  '{"provider":"email","providers":["email"]}'::jsonb,
  '{"full_name":"Suggestion Tester Two"}'::jsonb,
  now(), now(), 'authenticated', 'authenticated'
) on conflict (id) do nothing;

insert into public.profiles (id, email, full_name, student_id, role, status)
values (
  '55555555-5555-5555-5555-555555555555'::uuid,
  'sugg.student2@shelfhelp.test',
  'Suggestion Tester Two',
  '22120999',
  'student',
  'active'
) on conflict (id) do update set status = 'active';

-- 3. Validation failures (missing ISBN & link, invalid ISBN, invalid link, short reason)
select ok(
  (public.rpc_submit_suggestion_for_user(
    '11111111-1111-1111-1111-111111111111'::uuid,
    'Missing Reference Book', 'Some Author', null, null,
    'Valid academic justification over ten chars'
  )->>'reason') = 'VALIDATION_FAILED',
  'rejects submission with neither ISBN nor web link'
);

select ok(
  (public.rpc_submit_suggestion_for_user(
    '11111111-1111-1111-1111-111111111111'::uuid,
    'Bad ISBN Book', 'Some Author', '978-1449373329', null,
    'Valid academic justification over ten chars'
  )->>'reason') = 'VALIDATION_FAILED',
  'rejects submission with invalid ISBN checksum'
);

select ok(
  (public.rpc_submit_suggestion_for_user(
    '11111111-1111-1111-1111-111111111111'::uuid,
    'Bad Link Book', 'Some Author', null, 'ftp://example.com/book',
    'Valid academic justification over ten chars'
  )->>'reason') = 'VALIDATION_FAILED',
  'rejects submission with non-http(s) link'
);

select ok(
  (public.rpc_submit_suggestion_for_user(
    '11111111-1111-1111-1111-111111111111'::uuid,
    'Short Reason Book', 'Some Author', '978-1449373320', null,
    'Too short'
  )->>'reason') = 'VALIDATION_FAILED',
  'rejects submission with reason shorter than 10 characters'
);

-- 4. Restricted student cannot submit (POL-02)
update public.profiles set status = 'restricted' where id = '33333333-3333-3333-3333-333333333333'::uuid;
select ok(
  (public.rpc_submit_suggestion_for_user(
    '33333333-3333-3333-3333-333333333333'::uuid,
    'Restricted Test Book', 'Author Name', '978-1449373320', null,
    'Needed for distributed systems capstone project'
  )->>'reason') = 'ACCOUNT_RESTRICTED',
  'blocks restricted student from submitting suggestions'
);

-- 5. Valid submission + same ISBN grouping across 2 students -> demand = 2
do $$
declare
  v_r1 jsonb;
  v_r2 jsonb;
begin
  v_r1 := public.rpc_submit_suggestion_for_user(
    '11111111-1111-1111-1111-111111111111'::uuid,
    'JavaScript: The Good Parts',
    'Douglas Crockford',
    '978-0596517748',
    null,
    'Essential reference for web programming fundamentals.'
  );
  v_r2 := public.rpc_submit_suggestion_for_user(
    '55555555-5555-5555-5555-555555555555'::uuid,
    'JS Good Parts (Same ISBN)',
    'D. Crockford',
    '9780596517748',
    null,
    'Needed for frontend engineering seminar and lab.'
  );
  if not coalesce((v_r1->>'success')::boolean, false)
     or not coalesce((v_r2->>'success')::boolean, false)
     or not coalesce((v_r2->>'joined_existing')::boolean, false)
     or (v_r1->>'group_id') <> (v_r2->>'group_id')
     or coalesce((v_r2->>'group_demand')::int, 0) <> 2 then
    raise exception 'ISBN grouping failed: r1=% r2=%', v_r1, v_r2;
  end if;
end $$;

select pass('two students submitting the same ISBN share one group with demand = 2');

-- 6. Duplicate active vote by same student on same group rejected
select ok(
  (public.rpc_submit_suggestion_for_user(
    '11111111-1111-1111-1111-111111111111'::uuid,
    'JavaScript: The Good Parts',
    'Douglas Crockford',
    '978-0596517748',
    null,
    'Trying to vote twice on the exact same book.'
  )->>'reason') = 'ALREADY_EXISTS',
  'blocks same student from voting twice on the same open suggestion group'
);

-- 7. Accent-insensitive Vietnamese grouping (FR-SUGG-03)
do $$
declare
  v_r1 jsonb;
  v_r2 jsonb;
begin
  v_r1 := public.rpc_submit_suggestion_for_user(
    '11111111-1111-1111-1111-111111111111'::uuid,
    'Kỹ nghệ phần mềm hiện đại',
    'Nguyễn Văn A',
    null,
    'https://example.com/knpm',
    'Tài liệu học tập chính cho môn Nhập môn Công nghệ phần mềm.'
  );
  v_r2 := public.rpc_submit_suggestion_for_user(
    '55555555-5555-5555-5555-555555555555'::uuid,
    'Ky nghe phan mem hien dai',
    'Nguyen Van A',
    null,
    'https://example.com/knpm-2',
    'Cần sách tham khảo cho đồ án môn học học kỳ này.'
  );
  if not coalesce((v_r1->>'success')::boolean, false)
     or not coalesce((v_r2->>'success')::boolean, false)
     or (v_r1->>'group_id') <> (v_r2->>'group_id')
     or coalesce((v_r2->>'group_demand')::int, 0) <> 2 then
    raise exception 'Vietnamese grouping failed: r1=% r2=%', v_r1, v_r2;
  end if;
end $$;

select pass('accent-insensitive Vietnamese titles merge into the same group with demand = 2');

-- 8. Quota limit of 5 open suggestions (student 1111... already has 2 open; add 3 more, 6th blocked)
do $$
declare
  v_res jsonb;
begin
  v_res := public.rpc_submit_suggestion_for_user('11111111-1111-1111-1111-111111111111'::uuid, 'Quota Book 3', 'Author 3', null, 'https://example.com/3', 'Academic reason number three for testing.');
  if not coalesce((v_res->>'success')::boolean, false) then raise exception 'Book 3 failed: %', v_res; end if;

  v_res := public.rpc_submit_suggestion_for_user('11111111-1111-1111-1111-111111111111'::uuid, 'Quota Book 4', 'Author 4', null, 'https://example.com/4', 'Academic reason number four for testing.');
  if not coalesce((v_res->>'success')::boolean, false) then raise exception 'Book 4 failed: %', v_res; end if;

  v_res := public.rpc_submit_suggestion_for_user('11111111-1111-1111-1111-111111111111'::uuid, 'Quota Book 5', 'Author 5', null, 'https://example.com/5', 'Academic reason number five for testing.');
  if not coalesce((v_res->>'success')::boolean, false) then raise exception 'Book 5 failed: %', v_res; end if;
end $$;

select ok(
  (public.rpc_submit_suggestion_for_user(
    '11111111-1111-1111-1111-111111111111'::uuid,
    'Quota Book 6', 'Author 6', null, 'https://example.com/6',
    'Sixth open suggestion must be blocked by POL-12.'
  )->>'reason') = 'QUOTA_EXCEEDED',
  '6th open suggestion is blocked with QUOTA_EXCEEDED'
);

-- 9. Withdraw pending suggestion restores quota and decrements group demand
with target as (
  select id, group_id from public.suggestions
  where uid = '11111111-1111-1111-1111-111111111111'::uuid and title = 'Quota Book 5'
  limit 1
),
wd as (
  select public.rpc_withdraw_suggestion_for_user('11111111-1111-1111-1111-111111111111'::uuid, (select id from target)) as res
),
resub as (
  select public.rpc_submit_suggestion_for_user(
    '11111111-1111-1111-1111-111111111111'::uuid,
    'Quota Book 6 After Withdraw', 'Author 6', null, 'https://example.com/6b',
    'Now allowed after withdrawing an earlier pending suggestion.'
  ) as res
)
select ok(
  (select (res->>'success')::boolean and (res->>'status') = 'withdrawn' and (res->>'group_demand')::int = 0 from wd)
  and (select (res->>'success')::boolean from resub),
  'withdrawing a pending suggestion decrements demand and immediately restores open quota'
);

-- 10. Withdraw blocked once suggestion is no longer pending (e.g. rejected)
do $$
declare
  v_gid uuid;
  v_sid uuid;
  v_wd jsonb;
begin
  select id, group_id into v_sid, v_gid
  from public.suggestions
  where uid = '11111111-1111-1111-1111-111111111111'::uuid and title = 'Quota Book 4'
  limit 1;

  perform public.rpc_reject_suggestion_group_for_admin(
    '22222222-2222-2222-2222-222222222222'::uuid,
    v_gid,
    'Budget limit for current semester'
  );

  v_wd := public.rpc_withdraw_suggestion_for_user('11111111-1111-1111-1111-111111111111'::uuid, v_sid);
  if coalesce((v_wd->>'success')::boolean, true) or (v_wd->>'reason') <> 'STATUS_CHANGED' then
    raise exception 'Expected STATUS_CHANGED on withdrawing rejected suggestion, got: %', v_wd;
  end if;
end $$;

select pass('withdrawing a rejected suggestion is blocked with STATUS_CHANGED');

-- 11. Live deduplication rpc_find_suggestion_matches returns open group match
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"55555555-5555-5555-5555-555555555555","role":"authenticated"}', true);

select ok(
  jsonb_array_length(
    (public.rpc_find_suggestion_matches('JavaScript: The Good', 'Crockford', '9780596517748'))->'group_matches'
  ) >= 1,
  'rpc_find_suggestion_matches detects open suggestion groups for live deduplication'
);

select * from finish();
rollback;
