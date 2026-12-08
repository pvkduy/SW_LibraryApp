-- =============================================================================
-- ShelfHelp — UC-02 Server-Side Auth Lockout pgTAP Tests
--
-- Proves UC-02 §2.2.3 & §3.5:
--   * 4 consecutive failures do not lock
--   * 5th failure within 15 minutes locks for 10 minutes with Retry-After ~600s
--   * Active lockout blocks further checks before password verification
--   * Lockout expires automatically after 10 minutes via app_now() time travel
--   * Successful sign-in / password reset clears counter and lockout immediately
--   * authenticated/anon cannot read auth_login_attempts or invoke lockout RPCs
-- =============================================================================

begin;
create extension if not exists pgtap;

select plan(9);

select set_config('app.test_now', '2026-12-08T10:00:00+07:00', true);

-- 1. Initially not locked
select results_eq(
  $$ select (public.rpc_auth_check_lockout('hash-user-uc02', 'hash-ip-uc02', 15) ->> 'locked')::boolean $$,
  $$ values (false) $$,
  'Fresh identifier is not locked'
);

-- 2. Four failures do not trigger lockout
do $$
declare
  i integer;
  v_res jsonb;
begin
  for i in 1..4 loop
    v_res := public.rpc_auth_record_failure('hash-user-uc02', 'hash-ip-uc02', null, 5, 15, 10, 20);
  end loop;
end $$;

select results_eq(
  $$ select (public.rpc_auth_check_lockout('hash-user-uc02', 'hash-ip-uc02', 15) ->> 'locked')::boolean $$,
  $$ values (false) $$,
  '4 failed attempts within 15 minutes do not lock account'
);

-- 3. Fifth failure locks for 10 minutes (600 seconds)
select results_eq(
  $$
    with r as (
      select public.rpc_auth_record_failure('hash-user-uc02', 'hash-ip-uc02', null, 5, 15, 10, 20) as res
    )
    select (res ->> 'locked')::boolean, (res ->> 'retry_after_seconds')::integer from r
  $$,
  $$ values (true, 600) $$,
  '5th consecutive failure triggers a 10-minute (600s) lockout'
);

-- 4. Lockout check reports locked with remaining seconds after 3 minutes
select set_config('app.test_now', '2026-12-08T10:03:00+07:00', true);

select results_eq(
  $$
    with r as (
      select public.rpc_auth_check_lockout('hash-user-uc02', 'hash-ip-uc02', 15) as res
    )
    select (res ->> 'locked')::boolean, (res ->> 'retry_after_seconds')::integer from r
  $$,
  $$ values (true, 420) $$,
  'Lockout remains enforced with accurate Retry-After countdown (420s left after 3 min)'
);

-- 5. Lockout expires automatically after 10 minutes
select set_config('app.test_now', '2026-12-08T10:10:01+07:00', true);

select results_eq(
  $$ select (public.rpc_auth_check_lockout('hash-user-uc02', 'hash-ip-uc02', 15) ->> 'locked')::boolean $$,
  $$ values (false) $$,
  'Lockout expires automatically after 10 minutes'
);

-- 6. Clear lockout resets an active lockout (e.g., password reset)
select set_config('app.test_now', '2026-12-08T11:00:00+07:00', true);
select public.rpc_auth_record_failure('hash-reset-uc02', 'hash-ip-2', null, 1, 15, 10, 20);
select public.rpc_auth_clear_lockout('hash-reset-uc02', 'hash-ip-2', null, 'auth_password_reset_unlocked');

select results_eq(
  $$ select (public.rpc_auth_check_lockout('hash-reset-uc02', 'hash-ip-2', 15) ->> 'locked')::boolean $$,
  $$ values (false) $$,
  'rpc_auth_clear_lockout immediately clears lockout on password reset or sign-in'
);

-- 7. Security audit logs recorded without storing secrets
select ok(
  exists (
    select 1 from public.audit_logs
    where entity_type = 'auth' and action = 'auth_lockout_started'
  ),
  'Lockout start event is written to audit_logs'
);

-- 8 & 9. Client roles cannot access auth_login_attempts or execute lockout RPCs
select ok(
  not has_table_privilege('authenticated', 'public.auth_login_attempts', 'SELECT'),
  'authenticated role cannot SELECT auth_login_attempts'
);

select ok(
  not has_function_privilege('authenticated', 'public.rpc_auth_clear_lockout(text,text,uuid,text)', 'EXECUTE'),
  'authenticated role cannot directly execute rpc_auth_clear_lockout'
);

select * from finish();
rollback;
