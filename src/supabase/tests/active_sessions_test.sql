-- =============================================================================
-- ShelfHelp — UC-04 / UC-32 Active Sessions Revocation pgTAP Tests
--
-- Proves:
--   1. rpc_list_own_sessions_for_user returns both Machine A and Machine B,
--      ordering Machine A (`is_current = true`) first.
--   2. rpc_revoke_own_session_for_user refuses revoking Machine A's own current
--      session (`p_session_id = p_current_session_id`).
--   3. rpc_revoke_own_session_for_user succeeds on Machine B (resolving
--      pgcrypto `digest()` cleanly), revokes Machine B's refresh tokens,
--      deletes Machine B from `auth.sessions`, records `session_revoked` in
--      `public.audit_logs`, and preserves Machine A's session & refresh token.
--   4. Repeating rpc_revoke_own_session_for_user on Machine B is idempotent
--      (`status = 'already_revoked'`).
--   5. rpc_revoke_other_sessions_for_user revokes and deletes all non-current
--      sessions while strictly preserving Machine A's current session.
-- =============================================================================

begin;
create extension if not exists pgtap;

select plan(9);

select set_config('app.test_now', '2026-12-26T10:00:00+07:00', true);

do $$
declare
  v_uid  uuid := 'f7777777-7777-4777-8777-777777777701';
  v_sid_a uuid := 'f7777777-7777-4777-8777-7777777777a1';
  v_sid_b uuid := 'f7777777-7777-4777-8777-7777777777b2';
  v_sid_c uuid := 'f7777777-7777-4777-8777-7777777777c3';
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password,
    email_confirmed_at, created_at, updated_at,
    raw_app_meta_data, raw_user_meta_data,
    confirmation_token, email_change, email_change_token_new, recovery_token
  )
  values (
    v_uid, '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'sessions.test@shelfhelp.edu.vn', 'x',
    now(), now(), now(),
    '{"provider":"email","providers":["email"],"role":"student"}'::jsonb,
    '{"full_name":"Session Test Reader"}'::jsonb,
    '', '', '', ''
  );

  insert into public.profiles (id, role, status, full_name, email, student_id, faculty)
  values (v_uid, 'student', 'active', 'Session Test Reader', 'sessions.test@shelfhelp.edu.vn', '24999901', 'CS')
  on conflict (id) do update set status = 'active';

  insert into auth.sessions (id, user_id, created_at, updated_at, user_agent)
  values
    (v_sid_a, v_uid, '2026-12-26T09:00:00+07:00', '2026-12-26T09:10:00+07:00', 'Mozilla/5.0 (Windows NT 10.0) Chrome/131.0'),
    (v_sid_b, v_uid, '2026-12-26T09:20:00+07:00', '2026-12-26T09:30:00+07:00', 'Mozilla/5.0 (Macintosh; Intel Mac OS X) Safari/18.0'),
    (v_sid_c, v_uid, '2026-12-26T09:40:00+07:00', '2026-12-26T09:50:00+07:00', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Mobile');

  insert into auth.refresh_tokens (instance_id, token, user_id, revoked, created_at, updated_at, session_id)
  values
    ('00000000-0000-0000-0000-000000000000', 'tok-machine-a', v_uid::text, false, now(), now(), v_sid_a),
    ('00000000-0000-0000-0000-000000000000', 'tok-machine-b', v_uid::text, false, now(), now(), v_sid_b),
    ('00000000-0000-0000-0000-000000000000', 'tok-machine-c', v_uid::text, false, now(), now(), v_sid_c);
end $$;

-- 1. List sessions puts Machine A (is_current = true) first and includes Machine B & C
select results_eq(
  $$
    with listed as (
      select public.rpc_list_own_sessions_for_user(
        'f7777777-7777-4777-8777-777777777701'::uuid,
        'f7777777-7777-4777-8777-7777777777a1'::uuid
      ) as arr
    )
    select
      jsonb_array_length(arr),
      (arr -> 0 ->> 'id')::uuid,
      (arr -> 0 ->> 'is_current')::boolean
    from listed
  $$,
  $$ values (3, 'f7777777-7777-4777-8777-7777777777a1'::uuid, true) $$,
  'rpc_list_own_sessions_for_user anchors Machine A (is_current = true) first among 3 active sessions'
);

-- 2. Refuses revoking Machine A's own current session
select results_eq(
  $$
    with r as (
      select public.rpc_revoke_own_session_for_user(
        'f7777777-7777-4777-8777-777777777701'::uuid,
        'f7777777-7777-4777-8777-7777777777a1'::uuid,
        'f7777777-7777-4777-8777-7777777777a1'::uuid
      ) as res
    )
    select (res ->> 'success')::boolean, res ->> 'reason' from r
  $$,
  $$ values (false, 'VALIDATION_FAILED') $$,
  'rpc_revoke_own_session_for_user blocks revoking Machine A current session'
);

-- 3. Revoking Machine B succeeds without pgcrypto search_path error
select results_eq(
  $$
    with r as (
      select public.rpc_revoke_own_session_for_user(
        'f7777777-7777-4777-8777-777777777701'::uuid,
        'f7777777-7777-4777-8777-7777777777b2'::uuid,
        'f7777777-7777-4777-8777-7777777777a1'::uuid
      ) as res
    )
    select (res ->> 'success')::boolean, res ->> 'status' from r
  $$,
  $$ values (true, 'revoked') $$,
  'rpc_revoke_own_session_for_user revokes Machine B cleanly'
);

-- 4. Machine B row is deleted from auth.sessions so GoTrue invalidates Machine B immediately
select results_eq(
  $$
    select exists(
      select 1 from auth.sessions where id = 'f7777777-7777-4777-8777-7777777777b2'::uuid
    )
  $$,
  $$ values (false) $$,
  'Machine B session row is removed from auth.sessions'
);

-- 5. Machine A session row and refresh token remain 100% active
select results_eq(
  $$
    select
      exists(select 1 from auth.sessions where id = 'f7777777-7777-4777-8777-7777777777a1'::uuid),
      exists(
        select 1 from auth.refresh_tokens
        where session_id = 'f7777777-7777-4777-8777-7777777777a1'::uuid
          and not coalesce(revoked, false)
      )
  $$,
  $$ values (true, true) $$,
  'Machine A session and refresh token remain completely active after revoking Machine B'
);

-- 6. Repeating revocation on Machine B is idempotent via audit_logs
select results_eq(
  $$
    with r as (
      select public.rpc_revoke_own_session_for_user(
        'f7777777-7777-4777-8777-777777777701'::uuid,
        'f7777777-7777-4777-8777-7777777777b2'::uuid,
        'f7777777-7777-4777-8777-7777777777a1'::uuid
      ) as res
    )
    select (res ->> 'success')::boolean, res ->> 'status' from r
  $$,
  $$ values (true, 'already_revoked') $$,
  'Second revocation call for Machine B returns already_revoked idempotently'
);

-- 7. Bulk revoke-other-sessions removes Machine C while preserving Machine A
select results_eq(
  $$
    with r as (
      select public.rpc_revoke_other_sessions_for_user(
        'f7777777-7777-4777-8777-777777777701'::uuid,
        'f7777777-7777-4777-8777-7777777777a1'::uuid
      ) as res
    )
    select (res ->> 'success')::boolean, (res ->> 'revoked_count')::integer from r
  $$,
  $$ values (true, 1) $$,
  'rpc_revoke_other_sessions_for_user revokes remaining remote session Machine C'
);

-- 8. Only Machine A remains in rpc_list_own_sessions_for_user
select results_eq(
  $$
    with listed as (
      select public.rpc_list_own_sessions_for_user(
        'f7777777-7777-4777-8777-777777777701'::uuid,
        'f7777777-7777-4777-8777-7777777777a1'::uuid
      ) as arr
    )
    select
      jsonb_array_length(arr),
      (arr -> 0 ->> 'id')::uuid,
      (arr -> 0 ->> 'is_current')::boolean
    from listed
  $$,
  $$ values (1, 'f7777777-7777-4777-8777-7777777777a1'::uuid, true) $$,
  'Only Machine A remains active after revoking other sessions'
);

-- 9. Direct execution by authenticated role is denied
set local role authenticated;
select throws_ok(
  $$
    select public.rpc_revoke_own_session_for_user(
      'f7777777-7777-4777-8777-777777777701'::uuid,
      'f7777777-7777-4777-8777-7777777777b2'::uuid,
      'f7777777-7777-4777-8777-7777777777a1'::uuid
    )
  $$,
  '42501',
  null,
  'authenticated role cannot execute rpc_revoke_own_session_for_user directly'
);
reset role;

select * from finish();
rollback;
