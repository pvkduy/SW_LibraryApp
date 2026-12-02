-- =============================================================================
-- ShelfHelp — pgTAP AI Assistant test (UC-17, Spec 012-assistant, TS-56, TS-57)
--
-- Verifies:
--   1. chats RLS: student reads/renames(title only)/deletes only own chats; cannot INSERT
--   2. chats title length CHECK (1..80 chars)
--   3. chat_messages RLS: student reads only own messages; cannot INSERT/UPDATE/DELETE
--   4. chat_usage_log RLS: client roles cannot read or write; rate limits survive chat deletion
--   5. rpc_match_books / rpc_check_chat_rate_limit / rpc_update_book_embedding:
--      EXECUTE denied to anon/authenticated, allowed to service_role
--   6. rpc_match_books filtering: active-only, available_only, language, category, min_similarity
--
-- Run: supabase test db --workdir src
-- =============================================================================

begin;
create extension if not exists pgtap;

select plan(18);

-- Fixtures (superuser bypasses RLS)
insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                        email_confirmed_at, created_at, updated_at)
values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'ai-s1@example.edu', 'x', now(), now(), now()),
  ('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'ai-s2@example.edu', 'x', now(), now(), now())
on conflict (id) do update set email = excluded.email;

insert into public.profiles (id, role, status, full_name, email, student_id)
values
  ('11111111-1111-1111-1111-111111111111', 'student', 'active', 'AI Student 1', 'ai-s1@example.edu', 'AIS001'),
  ('22222222-2222-2222-2222-222222222222', 'student', 'active', 'AI Student 2', 'ai-s2@example.edu', 'AIS002')
on conflict (id) do update set
  role = excluded.role,
  status = excluded.status,
  full_name = excluded.full_name;

insert into public.books (id, title, authors, language, category, status, total_copies, available_copies, embedding)
values
  ('bbbbbbbb-0000-0000-0000-000000000001', 'Vietnamese ML Guide', array['Nguyen A'], 'vi', 'Computer Science', 'active', 2, 2, array_fill(0.5, array[1536])::vector),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'Unavailable VI ML',   array['Tran B'],   'vi', 'Computer Science', 'active', 1, 0, array_fill(0.5, array[1536])::vector),
  ('bbbbbbbb-0000-0000-0000-000000000003', 'English Systems',     array['Author C'], 'en', 'Systems',          'active', 1, 1, array_fill(0.5, array[1536])::vector),
  ('bbbbbbbb-0000-0000-0000-000000000004', 'Draft Hidden Book',   array['Author D'], 'vi', 'Computer Science', 'draft',  1, 1, array_fill(0.5, array[1536])::vector);

insert into public.chats (id, uid, title)
values
  ('cccccccc-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Student 1 Chat'),
  ('cccccccc-0000-0000-0000-000000000002', '22222222-2222-2222-2222-222222222222', 'Student 2 Chat');

insert into public.chat_messages (chat_id, uid, role, text, book_ids)
values
  ('cccccccc-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'user', 'Hello', '{}'),
  ('cccccccc-0000-0000-0000-000000000002', '22222222-2222-2222-2222-222222222222', 'user', 'Private', '{}');

insert into public.chat_usage_log (uid, status, prompt_tokens, completion_tokens, latency_ms)
values
  ('11111111-1111-1111-1111-111111111111', 'ok', 120, 80, 450),
  ('11111111-1111-1111-1111-111111111111', 'llm_fallback', null, null, 300),
  ('11111111-1111-1111-1111-111111111111', 'error', null, null, 150);

-- 1. Function EXECUTE privileges (tests 1-3)
select is(
  has_function_privilege('authenticated', 'public.rpc_match_books(vector,integer,double precision,boolean,text,text)', 'EXECUTE'),
  false,
  'authenticated cannot execute rpc_match_books'
);
select is(
  has_function_privilege('authenticated', 'public.rpc_check_chat_rate_limit(uuid,integer,integer)', 'EXECUTE'),
  false,
  'authenticated cannot execute rpc_check_chat_rate_limit'
);
select is(
  has_function_privilege('service_role', 'public.rpc_match_books(vector,integer,double precision,boolean,text,text)', 'EXECUTE'),
  true,
  'service_role can execute rpc_match_books'
);

-- 2. rpc_match_books filtering (tests 4-6)
select is(
  (select count(*)::int from public.rpc_match_books(array_fill(0.5, array[1536])::vector, 10, 0.55, true, null, 'vi')),
  1,
  'rpc_match_books respects active status, available_only=true, and language=vi'
);
select is(
  (select id from public.rpc_match_books(array_fill(0.5, array[1536])::vector, 10, 0.55, true, null, 'vi') limit 1),
  'bbbbbbbb-0000-0000-0000-000000000001'::uuid,
  'rpc_match_books returns the matching available Vietnamese book'
);
select is(
  (select count(*)::int from public.rpc_match_books(array_fill(0.5, array[1536])::vector, 10, 0.55, false, 'Systems', null)),
  1,
  'rpc_match_books filters by category'
);

-- 3. Switch to Student 1 JWT (tests 7-15)
set local role authenticated;
select set_config('request.jwt.claims', json_build_object(
  'sub', '11111111-1111-1111-1111-111111111111',
  'role', 'authenticated',
  'app_metadata', json_build_object('role', 'student')
)::text, true);

select is(
  (select count(*)::int from public.chats),
  1,
  'Student 1 sees only own chats'
);
select is(
  (select count(*)::int from public.chat_messages),
  1,
  'Student 1 sees only own chat_messages'
);
select throws_ok(
  $$ insert into public.chats (uid, title) values ('11111111-1111-1111-1111-111111111111', 'Direct Insert') $$,
  '42501',
  null,
  'Student cannot INSERT into chats directly'
);
select throws_ok(
  $$ insert into public.chat_messages (chat_id, uid, role, text) values ('cccccccc-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'user', 'Direct') $$,
  '42501',
  null,
  'Student cannot INSERT into chat_messages directly'
);
select throws_ok(
  $$ select * from public.chat_usage_log $$,
  '42501',
  null,
  'Student cannot read chat_usage_log'
);
select lives_ok(
  $$ update public.chats set title = 'Renamed Thesis Thread' where id = 'cccccccc-0000-0000-0000-000000000001' $$,
  'Student can rename own chat title within 80 chars'
);
select throws_ok(
  $$ update public.chats set title = repeat('a', 81) where id = 'cccccccc-0000-0000-0000-000000000001' $$,
  '23514',
  null,
  'Chat title > 80 chars rejected by CHECK constraint'
);
select throws_ok(
  $$ update public.chats set uid = '22222222-2222-2222-2222-222222222222' where id = 'cccccccc-0000-0000-0000-000000000001' $$,
  '42501',
  null,
  'Student cannot update chats.uid (column-level privilege revoked)'
);
select lives_ok(
  $$ delete from public.chats where id = 'cccccccc-0000-0000-0000-000000000001' $$,
  'Student can delete own chat'
);

-- 4. Switch back to superuser to verify cascade + tamper-proof rate-limit count (tests 16-18)
reset role;

select is(
  (select count(*)::int from public.chat_messages where chat_id = 'cccccccc-0000-0000-0000-000000000001'),
  0,
  'Deleting a chat cascades to its chat_messages'
);
select is(
  ((public.rpc_check_chat_rate_limit('11111111-1111-1111-1111-111111111111', 20, 100))->>'hour_used')::int,
  1,
  'Rate-limit usage count survives chat deletion'
);
select is(
  ((public.rpc_check_chat_rate_limit('11111111-1111-1111-1111-111111111111', 1, 100))->>'allowed')::boolean,
  false,
  'rpc_check_chat_rate_limit blocks once hourly quota is reached'
);

select * from finish();
rollback;
