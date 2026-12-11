-- =============================================================================
-- ShelfHelp — 0032_demo_seed_routine.sql
--
-- Grand Demo & Robust Multi-Page Dataset Seeding Routine (`public.seed_demo_dataset()`).
--
-- Design goals:
--   1. ZERO mutations to `public.books` titles/covers — dynamically binds to
--      whatever realistic active books exist in `public.books` so a teammate's
--      book/cover seeding merges with zero conflicts.
--   2. Explicitly seeds all demo accounts and scenarios from `docs/demoplan.md`
--      (§3.2–§3.5) plus dedicated edge-case accounts (Restricted, Strike-Banned,
--      Debt Hold + Expiring Banners, Inactive, Pending Verification).
--   3. Sweeps EVERY paginated/list view across Admin & Reader modes (Students,
--      Receipts/Manual/Reversals, Inventory History, Write-Off Slips,
--      Suggestions & Acquisition Batches, Reservation Queues & Strikes,
--      Due/Overdue Loans, Circulation & Charges, Notifications, Audit Logs,
--      Reviews, Wishlists, AI Chats, Email Outbox) with ≥2 pages of realistic data.
--   4. Preserves all legacy `seed.sql` test fixtures (`11111111-...`, `22222222-...`,
--      `33333333-...`, `9780132350884-*`, `77771111-...`) so all 10 existing
--      pgTAP suites and 4 Playwright E2E specs remain 100% green.
--   5. Enforces strict business-rule invariants (e.g., no waiting reservation on
--      any book with available_copies > 0; every borrowed/held copy backed by a
--      matching loan/reservation; exact debt_outstanding & active_items counters;
--      immutable receipt reversal linkage; valid Premium membership for queues).
--   6. Hybrid execution:
--        * On `supabase db push` to an already-populated DB, runs automatically.
--        * On `supabase db reset`, `src/supabase/seed_demo.sql` invokes
--          `public.seed_demo_dataset()` right after `seed.sql` + `seed_embeddings.sql`.
-- =============================================================================

create or replace function public.seed_demo_dataset()
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, auth
as $$
declare
  v_now              timestamptz := app_now();
  v_admin_id         uuid := '22222222-2222-2222-2222-222222222222';
  v_plan_yearly_id   uuid := 'eeee2222-2222-4222-8222-222222222222';
  v_pw_hash          text;

  -- Explicit Demo Accounts (demoplan.md §3.2 + Edge Cases)
  u_student_a        uuid := 'd0000001-0000-4000-8000-000000000001'; -- W1-W3, W5 clean non-member
  u_student_b        uuid := 'd0000001-0000-4000-8000-000000000002'; -- W2 Premium, 2 strikes + 30d ban
  u_student_c        uuid := 'd0000001-0000-4000-8000-000000000003'; -- W2 Premium, holds last copy of Book X
  u_student_d        uuid := 'd0000001-0000-4000-8000-000000000004'; -- W2 Premium, ready_for_pickup on Book Z
  u_student_e        uuid := 'd0000001-0000-4000-8000-000000000005'; -- W2 Premium, waiting #1 on Book Z + rich Reader
  u_student_f        uuid := 'd0000001-0000-4000-8000-000000000006'; -- W4 Non-member, 2 overdue loans (capped + near-lost)
  u_student_r        uuid := 'd0000001-0000-4000-8000-000000000007'; -- Edge Case: Restricted (unresolved lost book)
  u_student_h        uuid := 'd0000001-0000-4000-8000-000000000008'; -- Edge Case: Debt Hold + Expiring Membership + Pickup <12h
  u_student_i        uuid := 'd0000001-0000-4000-8000-000000000009'; -- Edge Case: Inactive (clean, reactivatable)
  u_student_p        uuid := 'd0000001-0000-4000-8000-000000000010'; -- Edge Case: Pending Verification

  -- Dynamically bound books from existing `public.books`
  v_book_x           uuid;
  v_book_y           uuid;
  v_book_z           uuid;
  v_book_f1          uuid;
  v_book_f2          uuid;
  v_book_r_lost      uuid;
  v_book_h_pickup    uuid;
  v_book_h_overdue   uuid;
  v_book_wo_ready    uuid;
  v_queued_books     uuid[];
  v_general_books    uuid[];
  v_ai_books         uuid[];

  -- Working variables
  v_copy_id          uuid;
  v_book_id          uuid;
  v_book_price       integer;
  v_book_shelf       text;
  v_book_title       text;
  v_uid              uuid;
  v_uid2             uuid;
  v_uid3             uuid;
  v_req_id           uuid;
  v_loan_id          uuid;
  v_pay_id           uuid;
  v_rcpt_id          uuid;
  v_charge_id        uuid;
  v_res_id           uuid;
  v_slip_id          uuid;
  v_batch_id         uuid;
  v_line_id          uuid;
  v_grp_id           uuid;
  v_chat_id          uuid;
  v_due_ts           timestamptz;
  v_cap_amount       integer;
  v_i                integer;
  v_idx              integer;
  v_status_txt       text;
  v_reason_txt       text;
  v_target_status    text;
  v_bad_count        integer;
  v_bg_users         uuid[];
  v_premium_bg       uuid[];
  v_rec              record;
begin
  -- Guard: require at least 25 active books already seeded (by seed.sql / teammate).
  if (select count(*) from public.books where status = 'active') < 25 then
    return jsonb_build_object(
      'skipped', true,
      'reason', 'Waiting for public.books to be seeded first (fewer than 25 active books present).'
    );
  end if;

  -- Ensure admin account exists (in case run standalone on a fresh DB with books only)
  v_pw_hash := crypt('Password123!', gen_salt('bf', 10));

  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password,
    email_confirmed_at, last_sign_in_at, raw_app_meta_data, raw_user_meta_data,
    created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token
  )
  values (
    v_admin_id, '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'admin@shelfhelp.edu.vn', v_pw_hash,
    v_now, v_now, '{"provider":"email","providers":["email"],"role":"admin"}'::jsonb,
    '{"full_name":"Thủ Thư Nhóm 7"}'::jsonb,
    v_now, v_now, '', '', '', ''
  )
  on conflict (id) do nothing;

  insert into auth.identities (
    id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
  )
  values (
    v_admin_id, v_admin_id,
    jsonb_build_object('sub', v_admin_id::text, 'email', 'admin@shelfhelp.edu.vn'),
    'email', v_admin_id::text, v_now, v_now, v_now
  )
  on conflict (provider, provider_id) do nothing;

  insert into public.profiles (id, role, status, full_name, email, faculty, created_at, updated_at)
  values (v_admin_id, 'admin', 'active', 'Thủ Thư Nhóm 7', 'admin@shelfhelp.edu.vn', 'Thư viện Trung tâm', v_now, v_now)
  on conflict (id) do nothing;

  -- ===========================================================================
  -- 1. SEED EXPLICIT DEMO & EDGE-CASE STUDENT ACCOUNTS (24 total demo students)
  --    Password for all accounts: Password123!
  -- ===========================================================================
  with roster(id, email, full_name, student_id, faculty, phone, status, confirmed, banned) as (
    values
      -- Core Demo Actors (demoplan.md §3.2)
      (u_student_a, 'student.a@shelfhelp.edu.vn',          'Nguyễn Minh Khang (Student A)', '24125101', 'Khoa học Máy tính',    '0901-234-101', 'active',               true,  false),
      (u_student_b, 'student.b@shelfhelp.edu.vn',          'Trần Gia Bảo (Student B)',      '24125102', 'Kỹ thuật Phần mềm',    '0901-234-102', 'active',               true,  false),
      (u_student_c, 'student.c@shelfhelp.edu.vn',          'Lê Hoàng Châu (Student C)',     '24125103', 'Khoa học Dữ liệu',     '0901-234-103', 'active',               true,  false),
      (u_student_d, 'student.d@shelfhelp.edu.vn',          'Phạm Quỳnh Dao (Student D)',    '24125104', 'Hệ thống Thông tin',   '0901-234-104', 'active',               true,  false),
      (u_student_e, 'student.e@shelfhelp.edu.vn',          'Vũ Đức Em (Student E)',         '24125105', 'Công nghệ Thông tin',  '0901-234-105', 'active',               true,  false),
      (u_student_f, 'student.f@shelfhelp.edu.vn',          'Đặng Hải Phong (Student F)',    '24125106', 'Toán - Tin học',       '0901-234-106', 'active',               true,  false),
      -- Edge-Case Inspection Accounts
      (u_student_r, 'student.restricted@shelfhelp.edu.vn', 'Bùi Quốc Khánh (Restricted)',   '24125107', 'Vật lý - VLKT',        '0901-234-107', 'restricted',           true,  false),
      (u_student_h, 'student.debt@shelfhelp.edu.vn',       'Đỗ Thảo Hiền (Debt & Banners)', '24125108', 'Hóa học',              '0901-234-108', 'active',               true,  false),
      (u_student_i, 'student.inactive@shelfhelp.edu.vn',   'Ngô Thanh Sơn (Inactive)',      '24125109', 'Sinh học - CNSH',      '0901-234-109', 'inactive',             true,  true),
      (u_student_p, 'student.pending@shelfhelp.edu.vn',    'Hoàng Mỹ Linh (Unverified)',    '24125110', 'Khoa học Vật liệu',    '0901-234-110', 'pending_verification', false, false),
      -- Background Students (14 accounts -> 24 demo + 5 seed.sql = 29 students -> 2 pages in People)
      ('d0000001-0000-4000-8000-000000000011'::uuid, 'demo.s11@shelfhelp.edu.vn', 'Nguyễn Thị Lan Anh',   '24125111', 'Khoa học Máy tính',  '0902-100-011', 'active', true, false),
      ('d0000001-0000-4000-8000-000000000012'::uuid, 'demo.s12@shelfhelp.edu.vn', 'Trần Quốc Hưng',       '24125112', 'Kỹ thuật Phần mềm',  '0902-100-012', 'active', true, false),
      ('d0000001-0000-4000-8000-000000000013'::uuid, 'demo.s13@shelfhelp.edu.vn', 'Lê Ngọc Mai',          '24125113', 'Khoa học Dữ liệu',   '0902-100-013', 'active', true, false),
      ('d0000001-0000-4000-8000-000000000014'::uuid, 'demo.s14@shelfhelp.edu.vn', 'Phạm Tuấn Kiệt',       '24125114', 'Hệ thống Thông tin', '0902-100-014', 'active', true, false),
      ('d0000001-0000-4000-8000-000000000015'::uuid, 'demo.s15@shelfhelp.edu.vn', 'Võ Thị Kim Ngân',      '24125115', 'Toán - Tin học',     '0902-100-015', 'active', true, false),
      ('d0000001-0000-4000-8000-000000000016'::uuid, 'demo.s16@shelfhelp.edu.vn', 'Đinh Hoàng Phúc',      '24125116', 'Công nghệ Thông tin','0902-100-016', 'active', true, false),
      ('d0000001-0000-4000-8000-000000000017'::uuid, 'demo.s17@shelfhelp.edu.vn', 'Dương Thùy Trang',     '24125117', 'Vật lý - VLKT',      '0902-100-017', 'active', true, false),
      ('d0000001-0000-4000-8000-000000000018'::uuid, 'demo.s18@shelfhelp.edu.vn', 'Phan Nhật Minh',       '24125118', 'Hóa học',            '0902-100-018', 'active', true, false),
      ('d0000001-0000-4000-8000-000000000019'::uuid, 'demo.s19@shelfhelp.edu.vn', 'Tạ Minh Thư',          '24125119', 'Sinh học - CNSH',    '0902-100-019', 'active', true, false),
      ('d0000001-0000-4000-8000-000000000020'::uuid, 'demo.s20@shelfhelp.edu.vn', 'Lý Quang Vinh',        '24125120', 'Khoa học Máy tính',  '0902-100-020', 'active', true, false),
      ('d0000001-0000-4000-8000-000000000021'::uuid, 'demo.s21@shelfhelp.edu.vn', 'Châu Bảo Trâm',        '24125121', 'Kỹ thuật Phần mềm',  '0902-100-021', 'active', true, false),
      ('d0000001-0000-4000-8000-000000000022'::uuid, 'demo.s22@shelfhelp.edu.vn', 'Mai Thành Đạt',        '24125122', 'Khoa học Dữ liệu',   '0902-100-022', 'active', true, false),
      ('d0000001-0000-4000-8000-000000000023'::uuid, 'demo.s23@shelfhelp.edu.vn', 'Lương Thảo Nhi',       '24125123', 'Toán - Tin học',     '0902-100-023', 'active', true, false),
      ('d0000001-0000-4000-8000-000000000024'::uuid, 'demo.s24@shelfhelp.edu.vn', 'Kiều Hữu Tài',         '24125124', 'Hệ thống Thông tin', '0902-100-024', 'active', true, false)
  )
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password,
    email_confirmed_at, last_sign_in_at, banned_until,
    raw_app_meta_data, raw_user_meta_data,
    created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token
  )
  select
    r.id,
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated',
    r.email, v_pw_hash,
    case when r.confirmed then v_now - interval '60 days' else null end,
    case when r.confirmed then v_now - interval '1 day' else null end,
    case when r.banned then v_now + interval '100 years' else null end,
    '{"provider":"email","providers":["email"],"role":"student"}'::jsonb,
    jsonb_build_object('full_name', r.full_name, 'student_id', r.student_id),
    v_now - interval '60 days', v_now,
    '', '', '', ''
  from roster r
  on conflict (id) do update set
    encrypted_password = excluded.encrypted_password,
    email_confirmed_at = excluded.email_confirmed_at,
    banned_until = excluded.banned_until,
    raw_app_meta_data = excluded.raw_app_meta_data;

  -- Identities for all demo accounts
  insert into auth.identities (
    id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
  )
  select
    u.id, u.id,
    jsonb_build_object('sub', u.id::text, 'email', u.email),
    'email', u.id::text,
    v_now - interval '1 day', v_now - interval '60 days', v_now
  from auth.users u
  where u.id::text like 'd0000001-0000-4000-8000-%'
  on conflict (provider, provider_id) do nothing;

  -- Upsert profiles with exact statuses, faculties, phones, and Student B strike ban
  with roster(id, email, full_name, student_id, faculty, phone, status, strikes, ban_until) as (
    values
      (u_student_a, 'student.a@shelfhelp.edu.vn',          'Nguyễn Minh Khang (Student A)', '24125101', 'Khoa học Máy tính',    '0901-234-101', 'active',               0, null::timestamptz),
      (u_student_b, 'student.b@shelfhelp.edu.vn',          'Trần Gia Bảo (Student B)',      '24125102', 'Kỹ thuật Phần mềm',    '0901-234-102', 'active',               3, v_now + interval '25 days'),
      (u_student_c, 'student.c@shelfhelp.edu.vn',          'Lê Hoàng Châu (Student C)',     '24125103', 'Khoa học Dữ liệu',     '0901-234-103', 'active',               0, null::timestamptz),
      (u_student_d, 'student.d@shelfhelp.edu.vn',          'Phạm Quỳnh Dao (Student D)',    '24125104', 'Hệ thống Thông tin',   '0901-234-104', 'active',               1, null::timestamptz),
      (u_student_e, 'student.e@shelfhelp.edu.vn',          'Vũ Đức Em (Student E)',         '24125105', 'Công nghệ Thông tin',  '0901-234-105', 'active',               0, null::timestamptz),
      (u_student_f, 'student.f@shelfhelp.edu.vn',          'Đặng Hải Phong (Student F)',    '24125106', 'Toán - Tin học',       '0901-234-106', 'active',               0, null::timestamptz),
      (u_student_r, 'student.restricted@shelfhelp.edu.vn', 'Bùi Quốc Khánh (Restricted)',   '24125107', 'Vật lý - VLKT',        '0901-234-107', 'restricted',           0, null::timestamptz),
      (u_student_h, 'student.debt@shelfhelp.edu.vn',       'Đỗ Thảo Hiền (Debt & Banners)', '24125108', 'Hóa học',              '0901-234-108', 'active',               1, null::timestamptz),
      (u_student_i, 'student.inactive@shelfhelp.edu.vn',   'Ngô Thanh Sơn (Inactive)',      '24125109', 'Sinh học - CNSH',      '0901-234-109', 'inactive',             0, null::timestamptz),
      (u_student_p, 'student.pending@shelfhelp.edu.vn',    'Hoàng Mỹ Linh (Unverified)',    '24125110', 'Khoa học Vật liệu',    '0901-234-110', 'pending_verification', 0, null::timestamptz),
      ('d0000001-0000-4000-8000-000000000011'::uuid, 'demo.s11@shelfhelp.edu.vn', 'Nguyễn Thị Lan Anh',   '24125111', 'Khoa học Máy tính',  '0902-100-011', 'active', 0, null::timestamptz),
      ('d0000001-0000-4000-8000-000000000012'::uuid, 'demo.s12@shelfhelp.edu.vn', 'Trần Quốc Hưng',       '24125112', 'Kỹ thuật Phần mềm',  '0902-100-012', 'active', 0, null::timestamptz),
      ('d0000001-0000-4000-8000-000000000013'::uuid, 'demo.s13@shelfhelp.edu.vn', 'Lê Ngọc Mai',          '24125113', 'Khoa học Dữ liệu',   '0902-100-013', 'active', 1, null::timestamptz),
      ('d0000001-0000-4000-8000-000000000014'::uuid, 'demo.s14@shelfhelp.edu.vn', 'Phạm Tuấn Kiệt',       '24125114', 'Hệ thống Thông tin', '0902-100-014', 'active', 0, null::timestamptz),
      ('d0000001-0000-4000-8000-000000000015'::uuid, 'demo.s15@shelfhelp.edu.vn', 'Võ Thị Kim Ngân',      '24125115', 'Toán - Tin học',     '0902-100-015', 'active', 0, null::timestamptz),
      ('d0000001-0000-4000-8000-000000000016'::uuid, 'demo.s16@shelfhelp.edu.vn', 'Đinh Hoàng Phúc',      '24125116', 'Công nghệ Thông tin','0902-100-016', 'active', 0, null::timestamptz),
      ('d0000001-0000-4000-8000-000000000017'::uuid, 'demo.s17@shelfhelp.edu.vn', 'Dương Thùy Trang',     '24125117', 'Vật lý - VLKT',      '0902-100-017', 'active', 0, null::timestamptz),
      ('d0000001-0000-4000-8000-000000000018'::uuid, 'demo.s18@shelfhelp.edu.vn', 'Phan Nhật Minh',       '24125118', 'Hóa học',            '0902-100-018', 'active', 0, null::timestamptz),
      ('d0000001-0000-4000-8000-000000000019'::uuid, 'demo.s19@shelfhelp.edu.vn', 'Tạ Minh Thư',          '24125119', 'Sinh học - CNSH',    '0902-100-019', 'active', 0, null::timestamptz),
      ('d0000001-0000-4000-8000-000000000020'::uuid, 'demo.s20@shelfhelp.edu.vn', 'Lý Quang Vinh',        '24125120', 'Khoa học Máy tính',  '0902-100-020', 'active', 0, null::timestamptz),
      ('d0000001-0000-4000-8000-000000000021'::uuid, 'demo.s21@shelfhelp.edu.vn', 'Châu Bảo Trâm',        '24125121', 'Kỹ thuật Phần mềm',  '0902-100-021', 'active', 0, null::timestamptz),
      ('d0000001-0000-4000-8000-000000000022'::uuid, 'demo.s22@shelfhelp.edu.vn', 'Mai Thành Đạt',        '24125122', 'Khoa học Dữ liệu',   '0902-100-022', 'active', 0, null::timestamptz),
      ('d0000001-0000-4000-8000-000000000023'::uuid, 'demo.s23@shelfhelp.edu.vn', 'Lương Thảo Nhi',       '24125123', 'Toán - Tin học',     '0902-100-023', 'active', 0, null::timestamptz),
      ('d0000001-0000-4000-8000-000000000024'::uuid, 'demo.s24@shelfhelp.edu.vn', 'Kiều Hữu Tài',         '24125124', 'Hệ thống Thông tin', '0902-100-024', 'active', 0, null::timestamptz)
  )
  insert into public.profiles (
    id, role, status, full_name, email, student_id, faculty, phone,
    reservation_strikes, reservation_ban_until, created_at, updated_at
  )
  select
    r.id, 'student', r.status, r.full_name, r.email, r.student_id, r.faculty, r.phone,
    r.strikes, r.ban_until, v_now - interval '60 days', v_now
  from roster r
  on conflict (id) do update set
    status = excluded.status,
    full_name = excluded.full_name,
    student_id = excluded.student_id,
    faculty = excluded.faculty,
    phone = excluded.phone,
    reservation_strikes = excluded.reservation_strikes,
    reservation_ban_until = excluded.reservation_ban_until;

  v_bg_users := array[
    'd0000001-0000-4000-8000-000000000011'::uuid,
    'd0000001-0000-4000-8000-000000000012'::uuid,
    'd0000001-0000-4000-8000-000000000013'::uuid,
    'd0000001-0000-4000-8000-000000000014'::uuid,
    'd0000001-0000-4000-8000-000000000015'::uuid,
    'd0000001-0000-4000-8000-000000000016'::uuid,
    'd0000001-0000-4000-8000-000000000017'::uuid,
    'd0000001-0000-4000-8000-000000000018'::uuid,
    'd0000001-0000-4000-8000-000000000019'::uuid,
    'd0000001-0000-4000-8000-000000000020'::uuid,
    'd0000001-0000-4000-8000-000000000021'::uuid,
    'd0000001-0000-4000-8000-000000000022'::uuid,
    'd0000001-0000-4000-8000-000000000023'::uuid,
    'd0000001-0000-4000-8000-000000000024'::uuid
  ];

  -- First 9 background students + s22, s23 (11 total) + B, C, D, E, H have active Premium memberships
  v_premium_bg := array[
    'd0000001-0000-4000-8000-000000000011'::uuid,
    'd0000001-0000-4000-8000-000000000012'::uuid,
    'd0000001-0000-4000-8000-000000000013'::uuid,
    'd0000001-0000-4000-8000-000000000014'::uuid,
    'd0000001-0000-4000-8000-000000000015'::uuid,
    'd0000001-0000-4000-8000-000000000016'::uuid,
    'd0000001-0000-4000-8000-000000000017'::uuid,
    'd0000001-0000-4000-8000-000000000018'::uuid,
    'd0000001-0000-4000-8000-000000000019'::uuid,
    'd0000001-0000-4000-8000-000000000022'::uuid,
    'd0000001-0000-4000-8000-000000000023'::uuid
  ];

  -- ===========================================================================
  -- 2. SEED MEMBERSHIPS + PAYMENTS + RECEIPTS (Active, Expiring-Soon, Expired, Terminated)
  -- ===========================================================================
  -- 16 active Premium memberships (B, C, D, E, H [expiring in 5 days], s11..s19, s22, s23)
  -- + 1 expired membership on s20 + 1 terminated/refunded membership on s21
  -- + active Premium memberships for legacy student@/minh.nguyen@ if present in seed.sql
  with mem_seed(seq, uid, method, start_off_days, end_off_days, terminated_off_days, rcpt_num) as (
    values
      ( 1, u_student_b, 'online',  -95,  270, null::int, 'RC-2026-DMEM01'),
      ( 2, u_student_c, 'online',  -90,  275, null::int, 'RC-2026-DMEM02'),
      ( 3, u_student_d, 'counter', -88,  277, null::int, 'RC-2026-DMEM03'),
      ( 4, u_student_e, 'online',  -85,  280, null::int, 'RC-2026-DMEM04'),
      -- Student H: expiring in 5 days -> triggers "membership expiring within 7 days" banner
      ( 5, u_student_h, 'online', -360,    5, null::int, 'RC-2026-DMEM05'),
      ( 6, 'd0000001-0000-4000-8000-000000000011'::uuid, 'online',  -95, 270, null::int, 'RC-2026-DMEM06'),
      ( 7, 'd0000001-0000-4000-8000-000000000012'::uuid, 'counter', -92, 273, null::int, 'RC-2026-DMEM07'),
      ( 8, 'd0000001-0000-4000-8000-000000000013'::uuid, 'online',  -90, 275, null::int, 'RC-2026-DMEM08'),
      ( 9, 'd0000001-0000-4000-8000-000000000014'::uuid, 'online',  -88, 277, null::int, 'RC-2026-DMEM09'),
      (10, 'd0000001-0000-4000-8000-000000000015'::uuid, 'counter', -86, 279, null::int, 'RC-2026-DMEM10'),
      (11, 'd0000001-0000-4000-8000-000000000016'::uuid, 'online',  -84, 281, null::int, 'RC-2026-DMEM11'),
      (12, 'd0000001-0000-4000-8000-000000000017'::uuid, 'online',  -82, 283, null::int, 'RC-2026-DMEM12'),
      (13, 'd0000001-0000-4000-8000-000000000018'::uuid, 'counter', -80, 285, null::int, 'RC-2026-DMEM13'),
      (14, 'd0000001-0000-4000-8000-000000000019'::uuid, 'online',  -78, 287, null::int, 'RC-2026-DMEM14'),
      -- Historical expired membership (s20 is currently Non-member)
      (15, 'd0000001-0000-4000-8000-000000000020'::uuid, 'online', -380, -15, null::int, 'RC-2026-DMEM15'),
      -- Terminated/refunded membership (s21 is currently Non-member; has linked reversal receipt below)
      (16, 'd0000001-0000-4000-8000-000000000021'::uuid, 'online',  -30, 335, -22,       'RC-2026-DMEM16'),
      (17, 'd0000001-0000-4000-8000-000000000022'::uuid, 'online',  -85, 280, null::int, 'RC-2026-DMEM17'),
      (18, 'd0000001-0000-4000-8000-000000000023'::uuid, 'counter', -83, 282, null::int, 'RC-2026-DMEM18'),
      -- Legacy seed.sql students who hold 14-day loans & reservations (keeps circulation_test.sql valid)
      (19, '11111111-1111-1111-1111-111111111111'::uuid, 'online',  -90, 275, null::int, 'RC-2026-DMEM19'),
      (20, '33333333-3333-3333-3333-333333333333'::uuid, 'online',  -90, 275, null::int, 'RC-2026-DMEM20')
  )
  insert into public.payments (
    id, uid, purpose, amount, method, status, provider, deadline,
    idempotency_key, membership_plan_id, membership_context, created_at, updated_at
  )
  select
    ('d1000001-0000-4000-8000-' || lpad(m.seq::text, 12, '0'))::uuid,
    m.uid,
    'membership',
    150000,
    m.method,
    case when m.terminated_off_days is not null then 'refunded' else 'succeeded' end,
    case when m.method = 'counter' then 'counter' else 'simulated' end,
    v_now + make_interval(days => m.start_off_days),
    'demo-mem-pay-' || lpad(m.seq::text, 2, '0'),
    v_plan_yearly_id,
    '{"plan_name":"Academic Year Premium","price":150000,"duration_days":365}'::jsonb,
    v_now + make_interval(days => m.start_off_days),
    v_now + make_interval(days => coalesce(m.terminated_off_days, m.start_off_days))
  from mem_seed m
  where exists (select 1 from public.profiles p where p.id = m.uid)
  on conflict (id) do nothing;

  with mem_seed(seq, uid, method, start_off_days, rcpt_num) as (
    values
      ( 1, u_student_b, 'online',  -95, 'RC-2026-DMEM01'),
      ( 2, u_student_c, 'online',  -90, 'RC-2026-DMEM02'),
      ( 3, u_student_d, 'cash',    -88, 'RC-2026-DMEM03'),
      ( 4, u_student_e, 'online',  -85, 'RC-2026-DMEM04'),
      ( 5, u_student_h, 'online', -360, 'RC-2026-DMEM05'),
      ( 6, 'd0000001-0000-4000-8000-000000000011'::uuid, 'online',  -95, 'RC-2026-DMEM06'),
      ( 7, 'd0000001-0000-4000-8000-000000000012'::uuid, 'cash',    -92, 'RC-2026-DMEM07'),
      ( 8, 'd0000001-0000-4000-8000-000000000013'::uuid, 'online',  -90, 'RC-2026-DMEM08'),
      ( 9, 'd0000001-0000-4000-8000-000000000014'::uuid, 'online',  -88, 'RC-2026-DMEM09'),
      (10, 'd0000001-0000-4000-8000-000000000015'::uuid, 'transfer',-86, 'RC-2026-DMEM10'),
      (11, 'd0000001-0000-4000-8000-000000000016'::uuid, 'online',  -84, 'RC-2026-DMEM11'),
      (12, 'd0000001-0000-4000-8000-000000000017'::uuid, 'online',  -82, 'RC-2026-DMEM12'),
      (13, 'd0000001-0000-4000-8000-000000000018'::uuid, 'cash',    -80, 'RC-2026-DMEM13'),
      (14, 'd0000001-0000-4000-8000-000000000019'::uuid, 'online',  -78, 'RC-2026-DMEM14'),
      (15, 'd0000001-0000-4000-8000-000000000020'::uuid, 'online', -380, 'RC-2026-DMEM15'),
      (16, 'd0000001-0000-4000-8000-000000000021'::uuid, 'online',  -30, 'RC-2026-DMEM16'),
      (17, 'd0000001-0000-4000-8000-000000000022'::uuid, 'online',  -85, 'RC-2026-DMEM17'),
      (18, 'd0000001-0000-4000-8000-000000000023'::uuid, 'cash',    -83, 'RC-2026-DMEM18'),
      (19, '11111111-1111-1111-1111-111111111111'::uuid, 'online',  -90, 'RC-2026-DMEM19'),
      (20, '33333333-3333-3333-3333-333333333333'::uuid, 'online',  -90, 'RC-2026-DMEM20')
  )
  insert into public.receipts (
    id, number, uid, amount, method, type, ref_type, ref_id, status, notes,
    created_by_type, created_by_id, created_at
  )
  select
    ('d2000001-0000-4000-8000-' || lpad(m.seq::text, 12, '0'))::uuid,
    m.rcpt_num,
    m.uid,
    150000,
    m.method,
    'membership',
    'payment',
    ('d1000001-0000-4000-8000-' || lpad(m.seq::text, 12, '0'))::uuid,
    'valid',
    case when m.method in ('cash', 'transfer') then 'Counter membership: Academic Year Premium'
         else 'Online membership: Academic Year Premium' end,
    case when m.method in ('cash', 'transfer') then 'admin' else 'system' end,
    case when m.method in ('cash', 'transfer') then v_admin_id else null end,
    v_now + make_interval(days => m.start_off_days)
  from mem_seed m
  where exists (select 1 from public.profiles p where p.id = m.uid)
  on conflict (id) do nothing;

  with mem_seed(seq, uid, start_off_days, end_off_days, terminated_off_days) as (
    values
      ( 1, u_student_b,  -95,  270, null::int),
      ( 2, u_student_c,  -90,  275, null::int),
      ( 3, u_student_d,  -88,  277, null::int),
      ( 4, u_student_e,  -85,  280, null::int),
      ( 5, u_student_h, -360,    5, null::int),
      ( 6, 'd0000001-0000-4000-8000-000000000011'::uuid,  -95, 270, null::int),
      ( 7, 'd0000001-0000-4000-8000-000000000012'::uuid,  -92, 273, null::int),
      ( 8, 'd0000001-0000-4000-8000-000000000013'::uuid,  -90, 275, null::int),
      ( 9, 'd0000001-0000-4000-8000-000000000014'::uuid,  -88, 277, null::int),
      (10, 'd0000001-0000-4000-8000-000000000015'::uuid,  -86, 279, null::int),
      (11, 'd0000001-0000-4000-8000-000000000016'::uuid,  -84, 281, null::int),
      (12, 'd0000001-0000-4000-8000-000000000017'::uuid,  -82, 283, null::int),
      (13, 'd0000001-0000-4000-8000-000000000018'::uuid,  -80, 285, null::int),
      (14, 'd0000001-0000-4000-8000-000000000019'::uuid,  -78, 287, null::int),
      (15, 'd0000001-0000-4000-8000-000000000020'::uuid, -380, -15, null::int),
      (16, 'd0000001-0000-4000-8000-000000000021'::uuid,  -30, 335, -22),
      (17, 'd0000001-0000-4000-8000-000000000022'::uuid,  -85, 280, null::int),
      (18, 'd0000001-0000-4000-8000-000000000023'::uuid,  -83, 282, null::int),
      (19, '11111111-1111-1111-1111-111111111111'::uuid,  -90, 275, null::int),
      (20, '33333333-3333-3333-3333-333333333333'::uuid,  -90, 275, null::int)
  )
  insert into public.memberships (
    id, uid, plan_id, payment_id, receipt_id, plan_name, price_paid,
    privileges_snapshot, max_items, loan_day_options, renewals_per_loan,
    can_reserve, start_date, end_date, terminated_at, created_at
  )
  select
    ('d3000001-0000-4000-8000-' || lpad(m.seq::text, 12, '0'))::uuid,
    m.uid,
    v_plan_yearly_id,
    ('d1000001-0000-4000-8000-' || lpad(m.seq::text, 12, '0'))::uuid,
    ('d2000001-0000-4000-8000-' || lpad(m.seq::text, 12, '0'))::uuid,
    'Academic Year Premium',
    150000,
    '{"max_items":7,"loan_days_options":[7,14],"renewals_per_loan":2,"can_reserve":true}'::jsonb,
    7, array[7, 14], 2, true,
    v_now + make_interval(days => m.start_off_days),
    v_now + make_interval(days => m.end_off_days),
    case when m.terminated_off_days is not null then v_now + make_interval(days => m.terminated_off_days) else null end,
    v_now + make_interval(days => m.start_off_days)
  from mem_seed m
  where exists (select 1 from public.profiles p where p.id = m.uid)
  on conflict (id) do nothing;

  -- Linked negative reversal receipt for s21's refunded membership (DMEM16)
  insert into public.receipts (
    id, number, uid, amount, method, type, ref_type, ref_id, reverses_receipt_id,
    reason_code, status, notes, created_by_type, created_by_id, created_at
  )
  values (
    'd2000002-0000-4000-8000-000000000001',
    'RC-2026-DREV01',
    'd0000001-0000-4000-8000-000000000021'::uuid,
    -150000, 'online', 'reversal', 'membership',
    'd3000001-0000-4000-8000-000000000016'::uuid,
    'd2000001-0000-4000-8000-000000000016'::uuid,
    'refund_exception', 'valid',
    'Reversal of RC-2026-DMEM16: Student transferred campus within 14-day cooling-off window.',
    'admin', v_admin_id, v_now - interval '22 days'
  )
  on conflict (id) do nothing;

  -- ===========================================================================
  -- 3. DYNAMICALLY SELECT EXISTING BOOKS (NO BOOK CREATION OR TITLE/COVER EDITS)
  --    Exclude legacy pgTAP fixture ISBNs so circulation_test.sql stays untouched.
  -- ===========================================================================
  select array_agg(id order by isbn13 nulls last, id)
  into v_general_books
  from (
    select id, isbn13
    from public.books
    where status = 'active'
      and coalesce(isbn13, '') not in (
        '9780132350884', '9786040000001', '9786040000002', '9786040000003',
        '9780374533557', '9780135957059', '9781455586691'
      )
    order by isbn13 nulls last, id
    limit 60
  ) t;

  -- Pick Book X (Premium), Book Y (out-of-stock wishlist target), Book Z (Queues cancel target)
  select id into v_book_x
  from public.books
  where id = any(v_general_books) and collection = 'premium'
  order by isbn13 nulls last, id
  limit 1;
  if v_book_x is null then v_book_x := v_general_books[1]; end if;

  select id into v_book_y
  from public.books
  where id = any(v_general_books) and id <> v_book_x
  order by isbn13 nulls last, id
  limit 1;

  select id into v_book_z
  from public.books
  where id = any(v_general_books) and id not in (v_book_x, v_book_y)
  order by isbn13 nulls last, id
  limit 1;

  -- Books for Student F (Loan 1: capped overdue damaged; Loan 2: near 60d lost), Student R (lost), Student H, Write-Off
  select array_agg(id)
  into v_queued_books
  from (
    select id
    from public.books
    where id = any(v_general_books)
      and id not in (v_book_x, v_book_y, v_book_z)
    order by isbn13 nulls last, id
    limit 24
  ) q;

  v_book_f1        := v_queued_books[1];
  v_book_f2        := v_queued_books[2];
  v_book_r_lost    := v_queued_books[3];
  v_book_h_pickup  := v_queued_books[4];
  v_book_h_overdue := v_queued_books[5];
  v_book_wo_ready  := v_queued_books[6];
  -- v_queued_books[7..22] = 16 additional out-of-stock books for Admin Queues pagination (total 18+ queued books)

  -- AI topic books (Computer Science / Science books for seeded AI chats)
  select array_agg(id)
  into v_ai_books
  from (
    select id from public.books
    where status = 'active' and category in ('Computer Science', 'Science')
    order by popularity_score desc, id
    limit 6
  ) a;
  if v_ai_books is null or array_length(v_ai_books, 1) < 3 then
    v_ai_books := v_general_books[1:4];
  end if;

  -- ===========================================================================
  -- 4. CORE DEMO SCENARIOS (Book X, Book Y, Book Z, Student F, Student R, Student H)
  -- ===========================================================================
  perform set_config('app.inventory_actor', v_admin_id::text, true);
  perform set_config('app.inventory_type', 'batch_receipt', true);
  perform set_config('app.inventory_reason', 'Demo circulation stock initialization', true);

  -- Normalize orphaned legacy seed.sql copies whose status (borrowed/held/lost) has
  -- no backing loan_items, reservation hold, or completed lost write-off slip.
  perform set_config('app.inventory_type', 'status_change', true);
  perform set_config('app.inventory_reason', 'Normalize legacy seed copies without backing circulation records', true);
  update public.copies c
  set status = 'available',
      held_for_type = null,
      held_for_id = null,
      held_until = null
  where (
      c.status = 'borrowed'
      and not exists (
        select 1 from public.loan_items li
        where li.copy_id = c.id and li.status in ('borrowed', 'overdue')
      )
    )
    or (
      c.status = 'held'
      and not exists (
        select 1 from public.loan_items li
        where li.copy_id = c.id and li.status in ('awaiting_payment', 'ready_for_pickup')
      )
      and not exists (
        select 1 from public.reservations r
        where r.copy_id = c.id and r.status = 'ready_for_pickup'
      )
    )
    or (
      c.status = 'lost'
      and not exists (
        select 1 from public.loan_items li
        where li.copy_id = c.id and li.status = 'lost'
      )
      and not exists (
        select 1 from public.writeoff_slip_copies wc
        join public.writeoff_slips w on w.id = wc.slip_id
        where wc.copy_id = c.id and w.status = 'completed' and wc.target_status = 'lost'
      )
    );
  perform set_config('app.inventory_type', 'batch_receipt', true);
  perform set_config('app.inventory_reason', 'Demo circulation stock initialization', true);

  -- 4A. BOOK X (W2): Ensure all existing available copies are legitimately borrowed by Premium background users,
  --     and Student C holds the dedicated last copy DEMO-BOOKX-01 (return in W2 step 6 -> promotes Student A).
  v_i := 0;
  for v_rec in
    select id, book_id from public.copies where book_id = v_book_x and status = 'available' order by id
  loop
    v_i := v_i + 1;
    select p.id into v_uid
    from public.profiles p
    where p.id = any(v_premium_bg)
      and (select count(*) from public.loan_items li where li.uid = p.id and li.status in ('awaiting_payment', 'ready_for_pickup', 'borrowed', 'overdue')) < 7
      and not exists (select 1 from public.loan_items li where li.uid = p.id and li.book_id = v_book_x and li.status in ('awaiting_payment', 'ready_for_pickup', 'borrowed', 'overdue'))
    order by (select count(*) from public.loan_items li where li.uid = p.id and li.status in ('awaiting_payment', 'ready_for_pickup', 'borrowed', 'overdue')) asc, p.id asc
    limit 1;
    exit when v_uid is null;
    v_loan_id := ('d5000010-0000-4000-8000-' || lpad(v_i::text, 12, '0'))::uuid;
    insert into public.loan_items (
      id, uid, book_id, copy_id, source, status, is_premium, duration_days,
      handover_at, handover_by, due_at, due_date, condition_out, created_at, updated_at
    )
    values (
      v_loan_id, v_uid, v_book_x, v_rec.id, 'cart', 'borrowed', true, 14,
      v_now - interval '4 days', v_admin_id,
      ((((v_now at time zone 'Asia/Ho_Chi_Minh')::date + 10) + time '23:59:59') at time zone 'Asia/Ho_Chi_Minh'),
      ((((v_now at time zone 'Asia/Ho_Chi_Minh')::date + 10) + time '23:59:59') at time zone 'Asia/Ho_Chi_Minh'),
      'good', v_now - interval '4 days', v_now
    )
    on conflict (id) do nothing;
    update public.copies set status = 'borrowed' where id = v_rec.id;
  end loop;

  select shelf_location into v_book_shelf from public.books where id = v_book_x;
  insert into public.copies (book_id, barcode, status, shelf_location, condition, source_type)
  values (v_book_x, 'DEMO-BOOKX-01', 'borrowed', coalesce(v_book_shelf, 'CS-A2'), 'good', 'batch')
  on conflict (barcode) do nothing;
  select id into v_copy_id from public.copies where barcode = 'DEMO-BOOKX-01';

  insert into public.loan_items (
    id, uid, book_id, copy_id, source, status, is_premium, duration_days,
    handover_at, handover_by, due_at, due_date, condition_out, notes, created_at, updated_at
  )
  values (
    'd5000001-0000-4000-8000-000000000001',
    u_student_c, v_book_x, v_copy_id, 'cart', 'borrowed', true, 14,
    v_now - interval '9 days', v_admin_id,
    ((((v_now at time zone 'Asia/Ho_Chi_Minh')::date + 5) + time '23:59:59') at time zone 'Asia/Ho_Chi_Minh'),
    ((((v_now at time zone 'Asia/Ho_Chi_Minh')::date + 5) + time '23:59:59') at time zone 'Asia/Ho_Chi_Minh'),
    'good', 'Student C loan on Book X — return in W2 step 6 to auto-promote Student A',
    v_now - interval '9 days', v_now
  )
  on conflict (id) do nothing;

  -- 4B. BOOK Y (W2 Wishlist -> W5 Add Copy Alert): 0 available copies AND 0 reservations!
  v_i := 0;
  for v_rec in
    select id from public.copies where book_id = v_book_y and status = 'available' order by id
  loop
    v_i := v_i + 1;
    select p.id into v_uid
    from public.profiles p
    where p.id = any(v_premium_bg)
      and (select count(*) from public.loan_items li where li.uid = p.id and li.status in ('awaiting_payment', 'ready_for_pickup', 'borrowed', 'overdue')) < 7
      and not exists (select 1 from public.loan_items li where li.uid = p.id and li.book_id = v_book_y and li.status in ('awaiting_payment', 'ready_for_pickup', 'borrowed', 'overdue'))
    order by (select count(*) from public.loan_items li where li.uid = p.id and li.status in ('awaiting_payment', 'ready_for_pickup', 'borrowed', 'overdue')) asc, p.id asc
    limit 1;
    exit when v_uid is null;
    v_loan_id := ('d5000011-0000-4000-8000-' || lpad(v_i::text, 12, '0'))::uuid;
    insert into public.loan_items (
      id, uid, book_id, copy_id, source, status, duration_days,
      handover_at, handover_by, due_at, due_date, condition_out, created_at, updated_at
    )
    values (
      v_loan_id, v_uid, v_book_y, v_rec.id, 'cart', 'borrowed', 14,
      v_now - interval '5 days', v_admin_id,
      ((((v_now at time zone 'Asia/Ho_Chi_Minh')::date + 9) + time '23:59:59') at time zone 'Asia/Ho_Chi_Minh'),
      ((((v_now at time zone 'Asia/Ho_Chi_Minh')::date + 9) + time '23:59:59') at time zone 'Asia/Ho_Chi_Minh'),
      'good', v_now - interval '5 days', v_now
    )
    on conflict (id) do nothing;
    update public.copies set status = 'borrowed' where id = v_rec.id;
  end loop;

  -- Ensure Book Y has at least 1 circulating (borrowed) copy even if it had 0 copies
  if not exists (select 1 from public.copies where book_id = v_book_y and status = 'borrowed') then
    select shelf_location into v_book_shelf from public.books where id = v_book_y;
    insert into public.copies (book_id, barcode, status, shelf_location, condition, source_type)
    values (v_book_y, 'DEMO-BOOKY-01', 'borrowed', coalesce(v_book_shelf, 'SC-B1'), 'good', 'batch')
    on conflict (barcode) do nothing;
    select id into v_copy_id from public.copies where barcode = 'DEMO-BOOKY-01';
    insert into public.loan_items (
      id, uid, book_id, copy_id, source, status, duration_days,
      handover_at, handover_by, due_at, due_date, condition_out, created_at, updated_at
    )
    values (
      'd5000001-0000-4000-8000-000000000002',
      v_bg_users[5], v_book_y, v_copy_id, 'cart', 'borrowed', 14,
      v_now - interval '6 days', v_admin_id,
      ((((v_now at time zone 'Asia/Ho_Chi_Minh')::date + 8) + time '23:59:59') at time zone 'Asia/Ho_Chi_Minh'),
      ((((v_now at time zone 'Asia/Ho_Chi_Minh')::date + 8) + time '23:59:59') at time zone 'Asia/Ho_Chi_Minh'),
      'good', v_now - interval '6 days', v_now
    )
    on conflict (id) do nothing;
  end if;

  -- 4C. BOOK Z (W2 step 8): 0 available copies; Student D ready_for_pickup (40h left) + Student E waiting #1
  v_i := 0;
  for v_rec in
    select id from public.copies where book_id = v_book_z and status = 'available' order by id
  loop
    v_i := v_i + 1;
    select p.id into v_uid
    from public.profiles p
    where p.id = any(v_premium_bg)
      and (select count(*) from public.loan_items li where li.uid = p.id and li.status in ('awaiting_payment', 'ready_for_pickup', 'borrowed', 'overdue')) < 7
      and not exists (select 1 from public.loan_items li where li.uid = p.id and li.book_id = v_book_z and li.status in ('awaiting_payment', 'ready_for_pickup', 'borrowed', 'overdue'))
    order by (select count(*) from public.loan_items li where li.uid = p.id and li.status in ('awaiting_payment', 'ready_for_pickup', 'borrowed', 'overdue')) asc, p.id asc
    limit 1;
    exit when v_uid is null;
    v_loan_id := ('d5000012-0000-4000-8000-' || lpad(v_i::text, 12, '0'))::uuid;
    insert into public.loan_items (
      id, uid, book_id, copy_id, source, status, duration_days,
      handover_at, handover_by, due_at, due_date, condition_out, created_at, updated_at
    )
    values (
      v_loan_id, v_uid, v_book_z, v_rec.id, 'cart', 'borrowed', 14,
      v_now - interval '3 days', v_admin_id,
      ((((v_now at time zone 'Asia/Ho_Chi_Minh')::date + 11) + time '23:59:59') at time zone 'Asia/Ho_Chi_Minh'),
      ((((v_now at time zone 'Asia/Ho_Chi_Minh')::date + 11) + time '23:59:59') at time zone 'Asia/Ho_Chi_Minh'),
      'good', v_now - interval '3 days', v_now
    )
    on conflict (id) do nothing;
    update public.copies set status = 'borrowed' where id = v_rec.id;
  end loop;

  select shelf_location into v_book_shelf from public.books where id = v_book_z;
  insert into public.copies (book_id, barcode, status, shelf_location, condition, source_type, held_for_type, held_until)
  values (v_book_z, 'DEMO-BOOKZ-01', 'held', coalesce(v_book_shelf, 'NF-C2'), 'good', 'batch', 'reservation', v_now + interval '40 hours')
  on conflict (barcode) do nothing;
  select id into v_copy_id from public.copies where barcode = 'DEMO-BOOKZ-01';

  insert into public.reservations (
    id, uid, book_id, copy_id, status, hold_until, pickup_code, created_at, updated_at
  )
  values (
    'd7000001-0000-4000-8000-000000000001',
    u_student_d, v_book_z, v_copy_id, 'ready_for_pickup',
    v_now + interval '40 hours', 'RES-DMZ01', v_now - interval '2 days', v_now
  )
  on conflict (id) do nothing;

  update public.copies
  set held_for_type = 'reservation', held_for_id = 'd7000001-0000-4000-8000-000000000001', held_until = v_now + interval '40 hours'
  where id = v_copy_id;

  insert into public.reservations (
    id, uid, book_id, copy_id, status, queue_position, created_at, updated_at
  )
  values (
    'd7000001-0000-4000-8000-000000000002',
    u_student_e, v_book_z, null, 'waiting', 1, v_now - interval '18 hours', v_now
  )
  on conflict (id) do nothing;

  -- 4D. STUDENT F (W4): 2 Overdue Loans (Loan 1: 45d overdue capped + damaged return; Loan 2: 56d overdue near 60d lost)
  select coalesce(replacement_price, 160000), coalesce(shelf_location, 'CS-F1'), title
  into v_book_price, v_book_shelf, v_book_title
  from public.books where id = v_book_f1;

  insert into public.copies (book_id, barcode, status, shelf_location, condition, source_type)
  values (v_book_f1, 'DEMO-STUF-01', 'borrowed', v_book_shelf, 'good', 'batch')
  on conflict (barcode) do nothing;
  select id into v_copy_id from public.copies where barcode = 'DEMO-STUF-01';

  v_due_ts := ((((v_now at time zone 'Asia/Ho_Chi_Minh')::date - 45) + time '23:59:59') at time zone 'Asia/Ho_Chi_Minh');
  v_cap_amount := least(45 * 5000, greatest(50000, v_book_price));

  insert into public.loan_items (
    id, uid, book_id, copy_id, source, status, duration_days,
    handover_at, handover_by, due_at, due_date, condition_out, notes, created_at, updated_at
  )
  values (
    'd5000001-0000-4000-8000-000000000003',
    u_student_f, v_book_f1, v_copy_id, 'cart', 'overdue', 7,
    v_now - interval '52 days', v_admin_id, v_due_ts, v_due_ts,
    'good', 'Handed over in good condition (spine intact, clean pages).',
    v_now - interval '52 days', v_now
  )
  on conflict (id) do nothing;

  insert into public.charges (
    id, uid, type, loan_item_id, amount, status, rate, days_from, days_to, notes, created_at, updated_at
  )
  values (
    'd6000001-0000-4000-8000-000000000001',
    u_student_f, 'overdue_fine', 'd5000001-0000-4000-8000-000000000003',
    v_cap_amount, 'unpaid', 5000, v_due_ts, v_now,
    'Overdue 45 days — capped at replacement price (' || v_book_title || ')',
    v_now - interval '1 day', v_now
  )
  on conflict (id) do nothing;

  -- Student F Loan 2: 56 days overdue (4 days from 60-day auto-lost threshold -> W4 Mark Lost)
  select coalesce(replacement_price, 180000), coalesce(shelf_location, 'CS-F2'), title
  into v_book_price, v_book_shelf, v_book_title
  from public.books where id = v_book_f2;

  insert into public.copies (book_id, barcode, status, shelf_location, condition, source_type)
  values (v_book_f2, 'DEMO-STUF-02', 'borrowed', v_book_shelf, 'good', 'batch')
  on conflict (barcode) do nothing;
  select id into v_copy_id from public.copies where barcode = 'DEMO-STUF-02';

  v_due_ts := ((((v_now at time zone 'Asia/Ho_Chi_Minh')::date - 56) + time '23:59:59') at time zone 'Asia/Ho_Chi_Minh');
  v_cap_amount := least(56 * 5000, greatest(50000, v_book_price));

  insert into public.loan_items (
    id, uid, book_id, copy_id, source, status, duration_days,
    handover_at, handover_by, due_at, due_date, condition_out, notes, created_at, updated_at
  )
  values (
    'd5000001-0000-4000-8000-000000000004',
    u_student_f, v_book_f2, v_copy_id, 'cart', 'overdue', 7,
    v_now - interval '63 days', v_admin_id, v_due_ts, v_due_ts,
    'good', 'Approaching 60-day auto-lost threshold (W4 Mark Lost demo).',
    v_now - interval '63 days', v_now
  )
  on conflict (id) do nothing;

  insert into public.charges (
    id, uid, type, loan_item_id, amount, status, rate, days_from, days_to, notes, created_at, updated_at
  )
  values (
    'd6000001-0000-4000-8000-000000000004',
    u_student_f, 'overdue_fine', 'd5000001-0000-4000-8000-000000000004',
    v_cap_amount, 'unpaid', 5000, v_due_ts, v_now,
    'Overdue 56 days — capped at replacement price (' || v_book_title || ')',
    v_now - interval '1 day', v_now
  )
  on conflict (id) do nothing;

  -- 4E. STUDENT R (Edge Case: Already Restricted with unresolved Lost book & unpaid loss_fee)
  select coalesce(replacement_price, 210000), coalesce(shelf_location, 'SC-R1'), title
  into v_book_price, v_book_shelf, v_book_title
  from public.books where id = v_book_r_lost;

  perform set_config('app.inventory_type', 'lost', true);
  perform set_config('app.inventory_reason', 'Unreturned >60 days — converted to lost (Student R)', true);
  insert into public.copies (book_id, barcode, status, shelf_location, condition, source_type)
  values (v_book_r_lost, 'DEMO-STUR-LOST', 'lost', v_book_shelf, 'good', 'batch')
  on conflict (barcode) do nothing;
  select id into v_copy_id from public.copies where barcode = 'DEMO-STUR-LOST';

  v_due_ts := ((((v_now at time zone 'Asia/Ho_Chi_Minh')::date - 68) + time '23:59:59') at time zone 'Asia/Ho_Chi_Minh');
  insert into public.loan_items (
    id, uid, book_id, copy_id, source, status, duration_days,
    handover_at, handover_by, due_at, due_date, lost_at, condition_out, notes, created_at, updated_at
  )
  values (
    'd5000001-0000-4000-8000-000000000005',
    u_student_r, v_book_r_lost, v_copy_id, 'cart', 'lost', 7,
    v_now - interval '75 days', v_admin_id, v_due_ts, v_due_ts,
    v_now - interval '8 days', 'good', 'Auto-converted to lost after 60 days overdue.',
    v_now - interval '75 days', v_now - interval '8 days'
  )
  on conflict (id) do nothing;

  insert into public.charges (
    id, uid, type, loan_item_id, amount, status, notes, created_at, updated_at
  )
  values (
    'd6000001-0000-4000-8000-000000000002',
    u_student_r, 'loss_fee', 'd5000001-0000-4000-8000-000000000005',
    greatest(50000, v_book_price), 'unpaid',
    'Replacement fee for lost book: ' || v_book_title,
    v_now - interval '8 days', v_now - interval '8 days'
  )
  on conflict (id) do nothing;

  -- 4F. STUDENT H (Edge Case: Debt Hold + Membership Expiring in 5d + Pickup Window Ending in 8h)
  perform set_config('app.inventory_type', 'batch_receipt', true);
  perform set_config('app.inventory_reason', 'Demo pickup & debt showcase', true);

  select coalesce(shelf_location, 'NF-H1') into v_book_shelf from public.books where id = v_book_h_pickup;
  insert into public.copies (book_id, barcode, status, shelf_location, condition, source_type, held_for_type, held_until)
  values (v_book_h_pickup, 'DEMO-STUH-PKP', 'held', v_book_shelf, 'good', 'batch', 'loan_item', v_now + interval '8 hours')
  on conflict (barcode) do nothing;
  select id into v_copy_id from public.copies where barcode = 'DEMO-STUH-PKP';

  insert into public.loan_requests (id, uid, pickup_code, status, created_at, updated_at)
  values ('d4000001-0000-4000-8000-000000000001', u_student_h, 'PKP-DMH08', 'pending', v_now - interval '40 hours', v_now)
  on conflict (id) do nothing;

  insert into public.loan_items (
    id, request_id, uid, book_id, copy_id, source, status, duration_days,
    pickup_deadline, created_at, updated_at
  )
  values (
    'd5000001-0000-4000-8000-000000000006',
    'd4000001-0000-4000-8000-000000000001',
    u_student_h, v_book_h_pickup, v_copy_id, 'cart', 'ready_for_pickup', 14,
    v_now + interval '8 hours', v_now - interval '40 hours', v_now
  )
  on conflict (id) do nothing;

  update public.copies
  set held_for_type = 'loan_item', held_for_id = 'd5000001-0000-4000-8000-000000000006', held_until = v_now + interval '8 hours'
  where id = v_copy_id;

  -- Unpaid overdue fine on a returned book for Student H (Debt Hold banner)
  select coalesce(shelf_location, 'NF-H2'), title into v_book_shelf, v_book_title from public.books where id = v_book_h_overdue;
  insert into public.copies (book_id, barcode, status, shelf_location, condition, source_type)
  values (v_book_h_overdue, 'DEMO-STUH-RET', 'available', v_book_shelf, 'good', 'batch')
  on conflict (barcode) do nothing;
  select id into v_copy_id from public.copies where barcode = 'DEMO-STUH-RET';

  v_due_ts := ((((v_now at time zone 'Asia/Ho_Chi_Minh')::date - 7) + time '23:59:59') at time zone 'Asia/Ho_Chi_Minh');
  insert into public.loan_items (
    id, uid, book_id, copy_id, source, status, duration_days,
    handover_at, handover_by, due_at, due_date, returned_at, returned_by,
    condition_out, condition_in, created_at, updated_at
  )
  values (
    'd5000001-0000-4000-8000-000000000007',
    u_student_h, v_book_h_overdue, v_copy_id, 'cart', 'returned', 14,
    v_now - interval '21 days', v_admin_id, v_due_ts, v_due_ts,
    v_now - interval '2 days', v_admin_id, 'good', 'good',
    v_now - interval '21 days', v_now - interval '2 days'
  )
  on conflict (id) do nothing;

  insert into public.charges (
    id, uid, type, loan_item_id, amount, status, rate, days_from, days_to, notes, created_at, updated_at
  )
  values (
    'd6000001-0000-4000-8000-000000000003',
    u_student_h, 'overdue_fine', 'd5000001-0000-4000-8000-000000000007',
    25000, 'unpaid', 5000, v_due_ts, v_now - interval '2 days',
    'Unpaid 5-day overdue fine on returned copy (' || v_book_title || ')',
    v_now - interval '2 days', v_now - interval '2 days'
  )
  on conflict (id) do nothing;

  -- 4G. STUDENT B (W2 Strike Ban): 3 expired reservations + 3 strike events within 180 days -> 30-day ban (UC-14 / 0031)
  insert into public.reservations (
    id, uid, book_id, copy_id, status, hold_until, pickup_code, outcome, created_at, updated_at
  )
  values
    (
      'd7000001-0000-4000-8000-000000000003',
      u_student_b, v_queued_books[7], null, 'expired',
      v_now - interval '45 days', 'RES-EXP01', 'hold_expired_strike_1',
      v_now - interval '50 days', v_now - interval '45 days'
    ),
    (
      'd7000001-0000-4000-8000-000000000004',
      u_student_b, v_queued_books[8], null, 'expired',
      v_now - interval '22 days', 'RES-EXP02', 'hold_expired_strike_2',
      v_now - interval '27 days', v_now - interval '22 days'
    ),
    (
      'd7000001-0000-4000-8000-000000000005',
      u_student_b, v_queued_books[9], null, 'expired',
      v_now - interval '5 days', 'RES-EXP03', 'hold_expired_strike_3_ban',
      v_now - interval '10 days', v_now - interval '5 days'
    )
  on conflict (id) do nothing;

  insert into public.reservation_strike_events (id, uid, reservation_id, reason, occurred_at)
  values
    ('d7500001-0000-4000-8000-000000000001', u_student_b, 'd7000001-0000-4000-8000-000000000003', 'Pickup hold expired (48h) — Strike 1/3 warning', v_now - interval '45 days'),
    ('d7500001-0000-4000-8000-000000000002', u_student_b, 'd7000001-0000-4000-8000-000000000004', 'Pickup hold expired (48h) — Strike 2/3 final warning', v_now - interval '22 days'),
    ('d7500001-0000-4000-8000-000000000006', u_student_b, 'd7000001-0000-4000-8000-000000000005', 'Pickup hold expired (48h) — Strike 3/3 triggered 30-day reservation ban', v_now - interval '5 days'),
    ('d7500001-0000-4000-8000-000000000003', u_student_d, null, 'Pickup hold expired (48h) — Strike 1/3 warning', v_now - interval '42 days'),
    ('d7500001-0000-4000-8000-000000000004', u_student_h, null, 'Pickup hold expired (48h) — Strike 1/3 warning', v_now - interval '28 days'),
    ('d7500001-0000-4000-8000-000000000005', 'd0000001-0000-4000-8000-000000000013'::uuid, null, 'Pickup hold expired (48h) — Strike 1/3 warning', v_now - interval '19 days')
  on conflict (id) do nothing;

  -- 4H. W5 WRITE-OFF READY COPY (damaged, no active loan/hold, ready to write off live)
  select coalesce(shelf_location, 'AR-W1') into v_book_shelf from public.books where id = v_book_wo_ready;
  perform set_config('app.inventory_type', 'status_change', true);
  perform set_config('app.inventory_reason', 'Water-damaged cover — staged for W5 live write-off demo', true);
  insert into public.copies (book_id, barcode, status, shelf_location, condition, source_type)
  values (v_book_wo_ready, 'DEMO-WO-READY', 'damaged', v_book_shelf, 'damaged', 'batch')
  on conflict (barcode) do nothing;

  -- ===========================================================================
  -- 5. MULTI-PAGE QUEUES (16 Additional Out-of-Stock Books -> 18+ Queued Books = 2 Pages)
  --    Every single book here has 0 available copies (all copies legitimately borrowed/held)
  --    and ONLY active Premium members in its reservation queue!
  -- ===========================================================================
  perform set_config('app.inventory_type', 'batch_receipt', true);
  perform set_config('app.inventory_reason', 'Demo queue circulation stock', true);

  for v_i in 7..22 loop
    v_book_id := v_queued_books[v_i];
    exit when v_book_id is null;

    -- Convert any existing available copies on this book into legitimate loans to Premium background users
    v_idx := 0;
    for v_rec in
      select id from public.copies where book_id = v_book_id and status = 'available' order by id
    loop
      v_idx := v_idx + 1;
      select p.id into v_uid
      from public.profiles p
      where p.id = any(v_premium_bg)
        and (select count(*) from public.loan_items li where li.uid = p.id and li.status in ('awaiting_payment', 'ready_for_pickup', 'borrowed', 'overdue')) < 7
        and not exists (select 1 from public.loan_items li where li.uid = p.id and li.book_id = v_book_id and li.status in ('awaiting_payment', 'ready_for_pickup', 'borrowed', 'overdue'))
      order by (select count(*) from public.loan_items li where li.uid = p.id and li.status in ('awaiting_payment', 'ready_for_pickup', 'borrowed', 'overdue')) asc, p.id asc
      limit 1;
      exit when v_uid is null;
      v_loan_id := ('d5000020-0000-4000-8000-' || lpad((v_i * 100 + v_idx)::text, 12, '0'))::uuid;
      insert into public.loan_items (
        id, uid, book_id, copy_id, source, status, duration_days,
        handover_at, handover_by, due_at, due_date, condition_out, created_at, updated_at
      )
      values (
        v_loan_id, v_uid, v_book_id, v_rec.id, 'cart', 'borrowed', 14,
        v_now - make_interval(days => 3 + (v_i % 6)), v_admin_id,
        ((((v_now at time zone 'Asia/Ho_Chi_Minh')::date + (11 - (v_i % 6))) + time '23:59:59') at time zone 'Asia/Ho_Chi_Minh'),
        ((((v_now at time zone 'Asia/Ho_Chi_Minh')::date + (11 - (v_i % 6))) + time '23:59:59') at time zone 'Asia/Ho_Chi_Minh'),
        'good', v_now - make_interval(days => 3 + (v_i % 6)), v_now
      )
      on conflict (id) do nothing;
      update public.copies set status = 'borrowed' where id = v_rec.id;
    end loop;

    -- Pick 2 distinct active Premium members (each with <3 active reservations & not currently borrowing this book)
    -- Skip if already seeded on a prior idempotent run.
    v_res_id := ('d7000010-0000-4000-8000-' || lpad((v_i * 10 + 1)::text, 12, '0'))::uuid;
    if not exists (select 1 from public.reservations where id = v_res_id) then
      select p.id into v_uid
      from public.profiles p
      where p.id = any(v_premium_bg)
        and (select count(*) from public.reservations r where r.uid = p.id and r.status in ('waiting', 'ready_for_pickup')) < 3
        and not exists (select 1 from public.loan_items li where li.uid = p.id and li.book_id = v_book_id and li.status in ('awaiting_payment', 'ready_for_pickup', 'borrowed', 'overdue'))
        and not exists (select 1 from public.reservations r where r.uid = p.id and r.book_id = v_book_id and r.status in ('waiting', 'ready_for_pickup'))
      order by (select count(*) from public.reservations r where r.uid = p.id and r.status in ('waiting', 'ready_for_pickup')) asc, p.id asc
      limit 1;

      select p.id into v_uid2
      from public.profiles p
      where p.id = any(v_premium_bg)
        and p.id <> v_uid
        and (select count(*) from public.reservations r where r.uid = p.id and r.status in ('waiting', 'ready_for_pickup')) < 3
        and not exists (select 1 from public.loan_items li where li.uid = p.id and li.book_id = v_book_id and li.status in ('awaiting_payment', 'ready_for_pickup', 'borrowed', 'overdue'))
        and not exists (select 1 from public.reservations r where r.uid = p.id and r.book_id = v_book_id and r.status in ('waiting', 'ready_for_pickup'))
      order by (select count(*) from public.reservations r where r.uid = p.id and r.status in ('waiting', 'ready_for_pickup')) asc, p.id asc
      limit 1;

      if v_uid is not null and v_uid2 is not null then
        -- For even indices, add a held copy with a ready_for_pickup reservation + 1 waiting behind
        if v_i % 2 = 0 then
          select coalesce(shelf_location, 'CS-Q1') into v_book_shelf from public.books where id = v_book_id;
          insert into public.copies (book_id, barcode, status, shelf_location, condition, source_type, held_for_type, held_until)
          values (
            v_book_id, 'DEMO-Q-' || lpad(v_i::text, 2, '0'), 'held',
            v_book_shelf, 'good', 'batch', 'reservation', v_now + make_interval(hours => 16 + (v_i % 28))
          )
          on conflict (barcode) do nothing;
          select id into v_copy_id from public.copies where barcode = 'DEMO-Q-' || lpad(v_i::text, 2, '0');

          insert into public.reservations (
            id, uid, book_id, copy_id, status, hold_until, pickup_code, created_at, updated_at
          )
          values (
            v_res_id, v_uid, v_book_id, v_copy_id, 'ready_for_pickup',
            v_now + make_interval(hours => 16 + (v_i % 28)),
            'RES-DM' || lpad(v_i::text, 3, '0'),
            v_now - interval '3 days', v_now
          )
          on conflict (id) do nothing;

          update public.copies
          set held_for_type = 'reservation', held_for_id = v_res_id
          where id = v_copy_id;

          insert into public.reservations (
            id, uid, book_id, copy_id, status, queue_position, created_at, updated_at
          )
          values (
            ('d7000010-0000-4000-8000-' || lpad((v_i * 10 + 2)::text, 12, '0'))::uuid,
            v_uid2, v_book_id, null, 'waiting', 1, v_now - interval '20 hours', v_now
          )
          on conflict (id) do nothing;
        else
          -- Odd indices: 2 waiting members (#1, #2)
          insert into public.reservations (
            id, uid, book_id, copy_id, status, queue_position, created_at, updated_at
          )
          values
            (
              v_res_id,
              v_uid, v_book_id, null, 'waiting', 1, v_now - interval '32 hours', v_now
            ),
            (
              ('d7000010-0000-4000-8000-' || lpad((v_i * 10 + 2)::text, 12, '0'))::uuid,
              v_uid2, v_book_id, null, 'waiting', 2, v_now - interval '12 hours', v_now
            )
          on conflict (id) do nothing;
        end if;
      end if;
    end if;

    v_uid3 := v_premium_bg[((v_i + 4) % array_length(v_premium_bg, 1)) + 1];

    -- Also add a historical fulfilled or staff-cancelled reservation on first 6 queued books
    if v_i <= 12 then
      insert into public.reservations (
        id, uid, book_id, copy_id, status, cancelled_by, cancellation_reason, cancelled_at, outcome, created_at, updated_at
      )
      values (
        ('d7000010-0000-4000-8000-' || lpad((v_i * 10 + 9)::text, 12, '0'))::uuid,
        v_uid3, v_book_id, null,
        case when v_i % 2 = 0 then 'fulfilled' else 'cancelled' end,
        case when v_i % 2 = 0 then null else v_admin_id end,
        case when v_i % 2 = 0 then null else 'Patron requested desk cancellation (no strike applied)' end,
        case when v_i % 2 = 0 then null else v_now - interval '14 days' end,
        case when v_i % 2 = 0 then 'handed_over' else 'staff_cancelled' end,
        v_now - interval '20 days', v_now - interval '14 days'
      )
      on conflict (id) do nothing;
    end if;
  end loop;

  -- ===========================================================================
  -- 6. HISTORICAL & ACTIVE LOANS, DUE/OVERDUE REMINDER GROUPS, REVIEWS & RECEIPTS
  --    (90-day spread for Dashboard KPIs, Reports, Circulation, Money 3+ pages)
  -- ===========================================================================
  -- 6A. 18 Due-Soon & Overdue Loans (for Queues Due/Overdue groups + Remind All in W4)
  for v_i in 1..18 loop
    v_book_id := v_general_books[25 + ((v_i - 1) % 20)];
    exit when v_book_id is null;
    -- Skip books that have waiting reservations so we don't touch their stock
    continue when v_book_id = any(v_queued_books) or v_book_id in (v_book_x, v_book_y, v_book_z);

    select coalesce(shelf_location, 'CS-L1'), coalesce(replacement_price, 150000), title
    into v_book_shelf, v_book_price, v_book_title
    from public.books where id = v_book_id;

    insert into public.copies (book_id, barcode, status, shelf_location, condition, source_type)
    values (v_book_id, 'DEMO-DUE-' || lpad(v_i::text, 2, '0'), 'borrowed', v_book_shelf, 'good', 'batch')
    on conflict (barcode) do nothing;
    select id into v_copy_id from public.copies where barcode = 'DEMO-DUE-' || lpad(v_i::text, 2, '0');

    -- Pick a background student within their tier quota (Premium <=7 with 14d, Non-member <=3 with 7d)
    select p.id into v_uid
    from public.profiles p
    where p.id = any(v_bg_users)
      and (select count(*) from public.loan_items li where li.uid = p.id and li.status in ('awaiting_payment', 'ready_for_pickup', 'borrowed', 'overdue'))
          < case when p.id = any(v_premium_bg) then 7 else 3 end
      and not exists (select 1 from public.loan_items li where li.uid = p.id and li.book_id = v_book_id and li.status in ('awaiting_payment', 'ready_for_pickup', 'borrowed', 'overdue'))
      and not exists (select 1 from public.reservations r where r.uid = p.id and r.book_id = v_book_id and r.status in ('waiting', 'ready_for_pickup'))
    order by (select count(*) from public.loan_items li where li.uid = p.id and li.status in ('awaiting_payment', 'ready_for_pickup', 'borrowed', 'overdue')) asc, p.id asc
    limit 1;
    exit when v_uid is null;

    -- Spread: 1..4 due today/tomorrow/this week; 5..15 overdue 2..22 days; 16..18 near-lost 53..57 days
    v_idx := case
      when v_i <= 2 then 0
      when v_i <= 4 then 2
      when v_i <= 10 then -(v_i - 3)       -- 2..7 days overdue
      when v_i <= 15 then -(v_i * 2 - 8)   -- 14..22 days overdue
      else -(40 + v_i)                     -- 56..58 days overdue (near lost!)
    end;
    v_due_ts := ((((v_now at time zone 'Asia/Ho_Chi_Minh')::date + v_idx) + time '23:59:59') at time zone 'Asia/Ho_Chi_Minh');
    v_status_txt := case when v_idx < 0 then 'overdue' else 'borrowed' end;
    v_loan_id := ('d5000030-0000-4000-8000-' || lpad(v_i::text, 12, '0'))::uuid;

    insert into public.loan_items (
      id, uid, book_id, copy_id, source, status, duration_days,
      handover_at, handover_by, due_at, due_date, condition_out,
      last_reminded_at, created_at, updated_at
    )
    values (
      v_loan_id, v_uid, v_book_id, v_copy_id, 'cart', v_status_txt,
      case when v_uid = any(v_premium_bg) then 14 else 7 end,
      v_due_ts - make_interval(days => case when v_uid = any(v_premium_bg) then 14 else 7 end),
      v_admin_id, v_due_ts, v_due_ts, 'good',
      case when v_i in (5, 6) then v_now - interval '3 days' else null end,
      v_due_ts - make_interval(days => case when v_uid = any(v_premium_bg) then 14 else 7 end),
      v_now
    )
    on conflict (id) do nothing;

    -- For EVERY overdue item, create matching unpaid overdue_fine charge (capped at replacement_price)
    if v_idx < 0 then
      v_cap_amount := least((-v_idx) * 5000, greatest(50000, v_book_price));
      insert into public.charges (
        id, uid, type, loan_item_id, amount, status, rate, days_from, days_to, notes, created_at, updated_at
      )
      values (
        ('d6000010-0000-4000-8000-' || lpad(v_i::text, 12, '0'))::uuid,
        v_uid, 'overdue_fine', v_loan_id, v_cap_amount, 'unpaid', 5000,
        v_due_ts, v_now,
        'Overdue ' || (-v_idx) || ' days (' || v_book_title || ')',
        v_now - interval '1 day', v_now
      )
      on conflict (id) do nothing;
    end if;
  end loop;

  -- 6B. 24 Returned Historical Loans (spread over 5..85 days ago) + Book Reviews + Paid Fine/Damage/Borrow Receipts
  for v_i in 1..24 loop
    v_book_id := v_general_books[26 + ((v_i - 1) % greatest(1, array_length(v_general_books, 1) - 26))];
    exit when v_book_id is null;
    continue when v_book_id = any(v_queued_books) or v_book_id in (v_book_x, v_book_y, v_book_z);

    select coalesce(shelf_location, 'CS-H1'), title into v_book_shelf, v_book_title from public.books where id = v_book_id;
    insert into public.copies (book_id, barcode, status, shelf_location, condition, source_type)
    values (v_book_id, 'DEMO-HIST-' || lpad(v_i::text, 2, '0'), 'available', v_book_shelf, 'good', 'batch')
    on conflict (barcode) do nothing;
    select id into v_copy_id from public.copies where barcode = 'DEMO-HIST-' || lpad(v_i::text, 2, '0');

    -- First 4 belong to Student E so Student E has a rich Reader History + Payment History
    v_uid := case when v_i <= 4 then u_student_e
                  else v_bg_users[((v_i - 1) % array_length(v_bg_users, 1)) + 1] end;
    v_loan_id := ('d5000040-0000-4000-8000-' || lpad(v_i::text, 12, '0'))::uuid;
    v_due_ts := v_now - make_interval(days => 4 + v_i * 3);

    insert into public.loan_items (
      id, uid, book_id, copy_id, source, status, is_premium, fee, duration_days,
      handover_at, handover_by, due_at, due_date, returned_at, returned_by,
      renewals_used, renew_count, condition_out, condition_in, created_at, updated_at
    )
    values (
      v_loan_id, v_uid, v_book_id, v_copy_id, 'cart', 'returned', (v_i % 3 = 0),
      case when v_i % 3 = 0 and v_i > 12 then 15000 else 0 end, 14,
      v_due_ts - interval '14 days', v_admin_id, v_due_ts, v_due_ts,
      v_due_ts + case when v_i % 4 = 0 then interval '3 days' else interval '-2 days' end,
      v_admin_id,
      case when v_i % 5 = 0 then 1 else 0 end,
      case when v_i % 5 = 0 then 1 else 0 end,
      'good',
      case when v_i % 6 = 0 then 'fair' else 'good' end,
      v_due_ts - interval '14 days', v_due_ts
    )
    on conflict (id) do nothing;

    -- Peer Book Reviews on returned loans (1-5 stars, triggers rating_avg sync)
    insert into public.book_reviews (
      id, book_id, loan_item_id, uid, rating, headline, comment, created_at, updated_at
    )
    values (
      ('d5500001-0000-4000-8000-' || lpad(v_i::text, 12, '0'))::uuid,
      v_book_id, v_loan_id, v_uid,
      case (v_i % 5) when 0 then 5 when 1 then 5 when 2 then 4 when 3 then 4 else 3 end,
      case (v_i % 4)
        when 0 then 'Clear explanations and strong examples'
        when 1 then 'Very helpful for midterm & lab preparation'
        when 2 then 'Solid reference text for coursework'
        else 'Well-structured chapters, worth borrowing'
      end,
      'Borrowed from the library for semester coursework. Good physical copy condition and well-organized exercises for self-study.',
      v_due_ts + interval '1 day', v_due_ts + interval '1 day'
    )
    on conflict (uid, loan_item_id) do nothing;

    -- Paid charges + receipts (mix of overdue_fine, damage_fee, borrow_fee across online/cash/transfer)
    if v_i <= 16 then
      v_charge_id := ('d6000020-0000-4000-8000-' || lpad(v_i::text, 12, '0'))::uuid;
      v_rcpt_id   := ('d2000010-0000-4000-8000-' || lpad(v_i::text, 12, '0'))::uuid;
      insert into public.charges (
        id, uid, type, loan_item_id, amount, status, rate, paid_at, notes, created_at, updated_at
      )
      values (
        v_charge_id, v_uid,
        case (v_i % 3) when 0 then 'damage_fee' when 1 then 'overdue_fine' else 'borrow_fee' end,
        v_loan_id,
        case (v_i % 3) when 0 then 45000 when 1 then 15000 else 10000 end,
        'paid', 5000, v_due_ts + interval '1 day',
        case (v_i % 3)
          when 0 then 'Minor binding/corner wear fee (' || v_book_title || ')'
          when 1 then 'Settled 3-day overdue fine (' || v_book_title || ')'
          else 'Premium title rental fee (' || v_book_title || ')'
        end,
        v_due_ts, v_due_ts + interval '1 day'
      )
      on conflict (id) do nothing;

      insert into public.receipts (
        id, number, uid, amount, method, type, ref_type, ref_id, charge_id,
        status, notes, created_by_type, created_by_id, created_at
      )
      values (
        v_rcpt_id,
        'RC-2026-DCHG' || lpad(v_i::text, 2, '0'),
        v_uid,
        case (v_i % 3) when 0 then 45000 when 1 then 15000 else 10000 end,
        case (v_i % 3) when 0 then 'cash' when 1 then 'online' else 'transfer' end,
        case (v_i % 3) when 0 then 'damage_fee' when 1 then 'overdue_fine' else 'borrow_fee' end,
        'charge', v_charge_id, v_charge_id,
        'valid',
        case (v_i % 3)
          when 0 then 'Counter settlement: minor damage fee'
          when 1 then 'Online settlement: overdue fine'
          else 'QR bank transfer: premium borrow fee'
        end,
        case (v_i % 3) when 1 then 'system' else 'admin' end,
        case (v_i % 3) when 1 then null else v_admin_id end,
        v_due_ts + interval '1 day'
      )
      on conflict (id) do nothing;
    end if;
  end loop;

  -- 6C. Additional Manual Receipts (4) & Linked Reversal Receipts (3) -> Total 40+ Receipts (3 pages in Money)
  insert into public.receipts (
    id, number, uid, amount, method, type, manual, status, notes, created_by_type, created_by_id, created_at
  )
  values
    ('d2000020-0000-4000-8000-000000000001', 'RC-2026-DMAN01', u_student_e, 20000, 'cash',     'manual', true, 'valid', 'Manual desk receipt: archival reading room photocopy & binding service', 'admin', v_admin_id, v_now - interval '27 days'),
    ('d2000020-0000-4000-8000-000000000002', 'RC-2026-DMAN02', v_bg_users[2], 35000, 'transfer', 'manual', true, 'valid', 'Manual desk receipt: library card replacement & lamination fee', 'admin', v_admin_id, v_now - interval '19 days'),
    ('d2000020-0000-4000-8000-000000000003', 'RC-2026-DMAN03', v_bg_users[4], 50000, 'cash',     'manual', true, 'valid', 'Manual desk receipt: inter-library loan courier deposit settlement', 'admin', v_admin_id, v_now - interval '11 days'),
    ('d2000020-0000-4000-8000-000000000004', 'RC-2026-DMAN04', v_bg_users[6], 15000, 'cash',     'manual', true, 'valid', 'Manual desk receipt: lost barcode sleeve replacement', 'admin', v_admin_id, v_now - interval '4 days')
  on conflict (id) do nothing;

  insert into public.receipts (
    id, number, uid, amount, method, type, ref_type, ref_id, reverses_receipt_id,
    reason_code, status, notes, created_by_type, created_by_id, created_at
  )
  values
    (
      'd2000002-0000-4000-8000-000000000002', 'RC-2026-DREV02', u_student_e,
      -45000, 'cash', 'reversal', 'charge', 'd6000020-0000-4000-8000-000000000003'::uuid,
      'd2000010-0000-4000-8000-000000000003'::uuid,
      'entry_error', 'valid', 'Reversal of RC-2026-DCHG03: Pre-existing cover crease verified from checkout photo.',
      'admin', v_admin_id, v_now - interval '12 days'
    ),
    (
      'd2000002-0000-4000-8000-000000000003', 'RC-2026-DREV03', v_bg_users[5],
      -15000, 'online', 'reversal', 'charge', 'd6000020-0000-4000-8000-000000000007'::uuid,
      'd2000010-0000-4000-8000-000000000007'::uuid,
      'refund_exception', 'valid', 'Reversal of RC-2026-DCHG07: Approved medical leave extension waiver.',
      'admin', v_admin_id, v_now - interval '9 days'
    ),
    (
      'd2000002-0000-4000-8000-000000000004', 'RC-2026-DREV04', v_bg_users[8],
      -10000, 'transfer', 'reversal', 'charge', 'd6000020-0000-4000-8000-000000000011'::uuid,
      'd2000010-0000-4000-8000-000000000011'::uuid,
      'cancellation', 'valid', 'Reversal of RC-2026-DCHG11: Pickup request cancelled prior to handover.',
      'admin', v_admin_id, v_now - interval '6 days'
    )
  on conflict (id) do nothing;

  -- ===========================================================================
  -- 7. WRITE-OFF SLIPS (28 Slips across Draft / Completed / Cancelled -> 2 Pages)
  --    Follows trg_writeoff_slip_copies_guard: insert as draft -> attach copy -> transition status.
  -- ===========================================================================
  for v_i in 1..28 loop
    v_slip_id := ('d8500001-0000-4000-8000-' || lpad(v_i::text, 12, '0'))::uuid;
    continue when exists (select 1 from public.writeoff_slips where id = v_slip_id);

    v_book_id := v_general_books[((v_i - 1) % array_length(v_general_books, 1)) + 1];
    select coalesce(shelf_location, 'AR-01') into v_book_shelf from public.books where id = v_book_id;

    v_reason_txt := case (v_i % 3)
      when 0 then 'damaged_beyond_repair'
      when 1 then 'obsolete_edition'
      else 'confirmed_missing'
    end;
    v_target_status := case when v_reason_txt = 'confirmed_missing' then 'lost' else 'retired' end;
    v_status_txt := case
      when v_i <= 4 then 'draft'
      when v_i <= 24 then 'completed'
      else 'cancelled'
    end;

    -- Create dedicated copy for this slip
    perform set_config('app.inventory_type', 'manual_addition', true);
    perform set_config('app.inventory_reason', 'Archival copy tracked for write-off slip WO-2026-D' || lpad(v_i::text, 3, '0'), true);
    insert into public.copies (book_id, barcode, status, shelf_location, condition, source_type)
    values (
      v_book_id,
      'DEMO-WO-' || lpad(v_i::text, 3, '0'),
      case when v_status_txt = 'completed' then 'damaged' else 'damaged' end,
      v_book_shelf, 'damaged', 'batch'
    )
    on conflict (barcode) do nothing;
    select id into v_copy_id from public.copies where barcode = 'DEMO-WO-' || lpad(v_i::text, 3, '0');

    -- Insert slip as DRAFT first (damaged_beyond_repair slips include evidence photos per FR-COND-03)
    insert into public.writeoff_slips (
      id, number, status, reason_code, notes, photos, created_by, created_at, updated_at
    )
    values (
      v_slip_id,
      'WO-2026-D' || lpad(v_i::text, 3, '0'),
      'draft',
      v_reason_txt,
      case v_reason_txt
        when 'damaged_beyond_repair' then 'Severe spine detachment and liquid staining verified by archival staff.'
        when 'obsolete_edition' then 'Superseded by newer curriculum edition; approved for collection weeding.'
        else 'Missing across two consecutive semester shelf audits.'
      end,
      case
        when v_reason_txt = 'damaged_beyond_repair' then
          case ((v_i / 3) % 3)
            when 0 then array['demo/writeoff-damaged-1.jpeg', 'demo/writeoff-damaged-2.jpg']
            when 1 then array['demo/writeoff-damaged-1.jpeg']
            else array['demo/writeoff-damaged-2.jpg']
          end
        else '{}'::text[]
      end,
      v_admin_id,
      v_now - make_interval(days => 32 - v_i),
      v_now - make_interval(days => 32 - v_i)
    );

    -- Attach copy while draft
    insert into public.writeoff_slip_copies (
      slip_id, copy_id, target_status, assessment_note, added_at
    )
    values (
      v_slip_id, v_copy_id, v_target_status,
      'Physical inspection logged under slip WO-2026-D' || lpad(v_i::text, 3, '0'),
      v_now - make_interval(days => 32 - v_i)
    )
    on conflict (slip_id, copy_id) do nothing;

    -- Finalize completed / cancelled slips and transition copy status cleanly
    if v_status_txt = 'completed' then
      perform set_config('app.inventory_type', case when v_target_status = 'lost' then 'lost' else 'write_off' end, true);
      perform set_config('app.inventory_reason', 'Write-off slip WO-2026-D' || lpad(v_i::text, 3, '0') || ' completed', true);
      perform set_config('app.inventory_ref_type', 'writeoff_slip', true);
      perform set_config('app.inventory_ref_id', v_slip_id::text, true);

      update public.copies set status = v_target_status where id = v_copy_id;
      update public.writeoff_slips
      set status = 'completed', completed_at = v_now - make_interval(days => greatest(1, 30 - v_i))
      where id = v_slip_id;
    elsif v_status_txt = 'cancelled' then
      update public.writeoff_slips
      set status = 'cancelled',
          cancelled_at = v_now - make_interval(days => greatest(1, 30 - v_i)),
          cancellation_reason = 'Copy repaired at conservation bench; write-off no longer required.'
      where id = v_slip_id;
    end if;
  end loop;

  perform set_config('app.inventory_ref_type', '', true);
  perform set_config('app.inventory_ref_id', '', true);

  -- ===========================================================================
  -- 8. ACQUISITIONS: SUGGESTION GROUPS (18 -> 2 Pages), SUGGESTIONS (30),
  --    AND BATCHES (17 -> 2 Pages) + BATCH LINES + BATCH ACTIVITY
  -- ===========================================================================
  with grp_seed(seq, title, author, isbn, category, demand, status, rej_reason) as (
    values
      -- Group 1: Book M (2 pending votes -> W3 AI miss & vote grouping showcase!)
      ( 1, 'Database Internals: A Deep Dive into How Distributed Data Systems Work', 'Alex Petrov', '9781492040347', 'Computer Science', 2, 'pending', null),
      -- Group 2: Extra pending suggestion ready to reject live in W3
      ( 2, 'Outdated Visual Basic 6 Programming Manual', 'Legacy Press', '9780000000099', 'Computer Science', 1, 'pending', null),
      ( 3, 'Site Reliability Engineering: How Google Runs Production Systems', 'Betsy Beyer', '9781491929124', 'Computer Science', 4, 'pending', null),
      ( 4, 'Hands-On Machine Learning with Scikit-Learn, Keras, and TensorFlow', 'Aurélien Géron', '9781098125974', 'Computer Science', 5, 'pending', null),
      ( 5, 'Linear Algebra Done Right (4th Edition)', 'Sheldon Axler', '9783031410253', 'Science', 3, 'pending', null),
      ( 6, 'Fundamentals of Data Engineering', 'Joe Reis, Matt Housley', '9781098108304', 'Computer Science', 3, 'pending', null),
      ( 7, 'The Staff Engineer''s Path', 'Tanya Reilly', '9781098118730', 'Computer Science', 2, 'in_batch', null),
      ( 8, 'Building Microservices (2nd Edition)', 'Sam Newman', '9781492034025', 'Computer Science', 4, 'in_batch', null),
      ( 9, 'Statistical Rethinking (2nd Edition)', 'Richard McElreath', '9780367139919', 'Science', 3, 'in_batch', null),
      (10, 'Quantum Computation and Quantum Information', 'Michael A. Nielsen', '9781107002173', 'Natural Sciences', 2, 'in_batch', null),
      (11, 'Operating Systems: Three Easy Pieces', 'Remzi Arpaci-Dusseau', '9781985086593', 'Computer Science', 6, 'received', null),
      (12, 'Computer Networking: A Top-Down Approach (8th Ed)', 'James Kurose', '9780136681557', 'Computer Science', 5, 'received', null),
      (13, 'Principles of Econometrics', 'R. Carter Hill', '9781118452271', 'Non-Fiction', 2, 'received', null),
      (14, 'Organic Chemistry (9th Edition)', 'Paula Yurkanis Bruice', '9780134042282', 'Natural Sciences', 3, 'received', null),
      (15, 'Cryptocurrency Quick-Rich Trading Signals', 'Unknown Blogger', '9780000000105', 'Non-Fiction', 1, 'rejected', 'Outside academic curriculum scope.'),
      (16, 'Unofficial Exam Dump Collection 2026', 'Anonymous', '9780000000106', 'Computer Science', 1, 'rejected', 'Does not meet institutional bibliographic standards.'),
      (17, 'Giáo trình Trí tuệ Nhân tạo nâng cao', 'GS. Nguyễn Thanh Thủy', '9786049991101', 'Computer Science', 3, 'pending', null),
      (18, 'Phân tích dữ liệu lớn trong Khoa học Dữ liệu', 'PGS. Lê Hoài Bắc', '9786049991102', 'Computer Science', 2, 'pending', null)
  )
  insert into public.suggestion_groups (
    id, canonical_title, canonical_author, isbn_norm, category, demand, status, rejection_reason, created_at, updated_at
  )
  select
    ('d8000001-0000-4000-8000-' || lpad(g.seq::text, 12, '0'))::uuid,
    g.title, g.author, g.isbn, g.category, g.demand, g.status, g.rej_reason,
    v_now - make_interval(days => 25 - g.seq),
    v_now - make_interval(days => greatest(1, 20 - g.seq))
  from grp_seed g
  on conflict (id) do nothing;

  -- Link received suggestion groups (seq 11..14) to real existing catalog books so
  -- Reader Suggestions "View in Catalog" resolves cleanly without creating/editing public.books.
  for v_i in 11..14 loop
    v_grp_id := ('d8000001-0000-4000-8000-' || lpad(v_i::text, 12, '0'))::uuid;
    v_book_id := v_general_books[least(array_length(v_general_books, 1), 40 + v_i)];
    if v_book_id is not null then
      update public.suggestion_groups sg
      set book_id = b.id,
          canonical_title = b.title,
          canonical_author = coalesce(array_to_string(b.authors, ', '), sg.canonical_author),
          isbn_norm = coalesce(b.isbn13, sg.isbn_norm)
      from public.books b
      where sg.id = v_grp_id and b.id = v_book_id;
    end if;
  end loop;

  -- Seed exact `demand` distinct student votes per suggestion group so demand == actual votes
  for v_rec in
    select id, canonical_title, canonical_author, isbn_norm, demand, status, rejection_reason, created_at, updated_at,
           row_number() over (order by id) as grp_num
    from public.suggestion_groups
    where id::text like 'd8000001-0000-4000-8000-%'
    order by id
  loop
    for v_idx in 1..greatest(1, v_rec.demand) loop
      if v_idx = 1 and v_rec.grp_num <= 3 then
        v_uid := u_student_e;
      else
        v_uid := v_bg_users[((v_rec.grp_num * 3 + v_idx - 2) % array_length(v_bg_users, 1)) + 1];
      end if;

      insert into public.suggestions (
        id, uid, group_id, title, author, isbn_norm, reason, status, rejection_reason, created_at, updated_at
      )
      values (
        ('d810' || lpad(v_idx::text, 4, '0') || '-0000-4000-8000-' || lpad(v_rec.grp_num::text, 12, '0'))::uuid,
        v_uid, v_rec.id, v_rec.canonical_title, v_rec.canonical_author, v_rec.isbn_norm,
        case when v_idx = 1
             then 'Recommended by faculty syllabus for upcoming semester labs and capstone projects.'
             else 'Multiple students in our study group need this title for course assignments.'
        end,
        v_rec.status, v_rec.rejection_reason,
        v_rec.created_at + make_interval(hours => (v_idx - 1) * 18),
        v_rec.updated_at
      )
      on conflict (id) do nothing;
    end loop;
  end loop;

  -- Sync suggestion_groups.demand across ALL groups (including legacy seed.sql groups)
  update public.suggestion_groups sg
  set demand = (
    select count(*)::integer
    from public.suggestions s
    where s.group_id = sg.id and s.status <> 'withdrawn'
  );

  -- Seed 17 Acquisition Batches across draft / ordered / closed / cancelled (2 pages in Acquisitions -> Batches)
  -- Batch #1 is an ORDERED backup batch ready for W3 shipment receiving!
  for v_i in 1..17 loop
    v_batch_id := ('d8200001-0000-4000-8000-' || lpad(v_i::text, 12, '0'))::uuid;
    v_status_txt := case
      when v_i = 1 then 'ordered'      -- W3 backup ordered batch
      when v_i <= 4 then 'draft'
      when v_i <= 8 then 'ordered'
      when v_i <= 14 then 'closed'
      else 'cancelled'
    end;

    insert into public.batches (
      id, name, status, expected_fulfillment_at, created_by,
      ordered_at, closed_at, cancelled_at, cancellation_reason, created_at, updated_at
    )
    values (
      v_batch_id,
      case v_i
        when 1 then 'Semester 2 2026 — Core CS & Systems Shipment (Ready to Receive)'
        else 'Acquisition Batch #' || lpad(v_i::text, 2, '0') || ' — ' ||
             case (v_i % 4)
               when 0 then 'Natural Sciences & Lab Texts'
               when 1 then 'Computer Science & AI'
               when 2 then 'Software Engineering & Cloud'
               else 'General Academic Reference'
             end
      end,
      v_status_txt,
      v_now + make_interval(days => case when v_status_txt = 'closed' then -(20 - v_i) else 10 + v_i end),
      v_admin_id,
      case when v_status_txt in ('ordered', 'closed') then v_now - make_interval(days => 24 - v_i) else null end,
      case when v_status_txt = 'closed' then v_now - make_interval(days => greatest(2, 18 - v_i)) else null end,
      case when v_status_txt = 'cancelled' then v_now - make_interval(days => 5) else null end,
      case when v_status_txt = 'cancelled' then 'Publisher discontinued print run; merged into next semester PO.' else null end,
      v_now - make_interval(days => 28 - v_i),
      v_now - make_interval(days => greatest(1, 20 - v_i))
    )
    on conflict (id) do nothing;

    -- Add 1 line per batch; closed batches (9..14) link to real received books & received suggestion groups (11..14)
    v_line_id := ('d8300001-0000-4000-8000-' || lpad(v_i::text, 12, '0'))::uuid;
    v_grp_id := case
      when v_i <= 4 then ('d8000001-0000-4000-8000-' || lpad((6 + v_i)::text, 12, '0'))::uuid
      when v_i between 11 and 14 then ('d8000001-0000-4000-8000-' || lpad(v_i::text, 12, '0'))::uuid
      else null
    end;
    v_book_id := case
      when v_status_txt = 'closed' then v_general_books[least(array_length(v_general_books, 1), 40 + v_i)]
      else null
    end;

    insert into public.batch_lines (
      id, batch_id, suggestion_group_id, book_id, title, author, isbn13, qty_expected,
      status, staging_location, received_by, received_at, created_at, updated_at
    )
    values (
      v_line_id, v_batch_id, v_grp_id, v_book_id,
      coalesce(
        (select b.title from public.books b where b.id = v_book_id),
        (select sg.canonical_title from public.suggestion_groups sg where sg.id = v_grp_id),
        case v_i
          when 1 then 'Building Microservices (2nd Edition)'
          else 'Academic Reference Volume ' || lpad(v_i::text, 2, '0')
        end
      ),
      coalesce(
        (select array_to_string(b.authors, ', ') from public.books b where b.id = v_book_id),
        (select sg.canonical_author from public.suggestion_groups sg where sg.id = v_grp_id),
        case v_i when 1 then 'Sam Newman' else 'University Press Editorial Board' end
      ),
      coalesce(
        (select b.isbn13 from public.books b where b.id = v_book_id),
        (select sg.isbn_norm from public.suggestion_groups sg where sg.id = v_grp_id),
        case v_i when 1 then '9781492034025' else '9786047700' || lpad(v_i::text, 2, '0') || '1' end
      ),
      2 + (v_i % 4),
      case when v_status_txt = 'closed' then 'received' else 'pending' end,
      case when v_status_txt = 'closed' then 'Floor 2 • Shelf AC-' || lpad(v_i::text, 2, '0') else null end,
      case when v_status_txt = 'closed' then v_admin_id else null end,
      case when v_status_txt = 'closed' then v_now - make_interval(days => greatest(2, 18 - v_i)) else null end,
      v_now - make_interval(days => 27 - v_i),
      v_now - make_interval(days => greatest(1, 20 - v_i))
    )
    on conflict (id) do nothing;

    insert into public.batch_activity (
      id, batch_id, batch_line_id, actor_id, actor_label, action, details, at
    )
    values (
      ('d8400001-0000-4000-8000-' || lpad(v_i::text, 12, '0'))::uuid,
      v_batch_id, v_line_id, v_admin_id, 'Thủ Thư Nhóm 7',
      case v_status_txt
        when 'ordered' then 'ordered'
        when 'closed' then 'received'
        when 'cancelled' then 'cancelled'
        else 'created'
      end,
      'Batch status recorded as ' || v_status_txt || ' during procurement workflow.',
      v_now - make_interval(days => greatest(1, 22 - v_i))
    )
    on conflict (id) do nothing;
  end loop;

  -- ===========================================================================
  -- 9. WISHLISTS, AI CHATS, NOTIFICATIONS (2+ PAGES), AUDIT LOGS & EMAIL OUTBOX
  -- ===========================================================================
  -- Wishlists across Student E, Student B, and background users (Student A stays empty for W2!)
  -- Skip any (uid, book_id) where the user already holds an active reservation (UC-14 rule).
  for v_i in 1..15 loop
    v_book_id := v_queued_books[6 + ((v_i - 1) % 15)];
    v_uid := case when v_i <= 4 then u_student_e
                  else v_bg_users[((v_i) % array_length(v_bg_users, 1)) + 1] end;
    continue when exists (
      select 1 from public.reservations r
      where r.uid = v_uid and r.book_id = v_book_id and r.status in ('waiting', 'ready_for_pickup')
    );
    insert into public.wishlists (uid, book_id, created_at)
    values (v_uid, v_book_id, v_now - make_interval(days => v_i))
    on conflict (uid, book_id) do nothing;
  end loop;

  -- Seed 3 saved AI Chats for Student E (and 1 for Student B) — never touching student@11111111 (assistant_test.sql!)
  for v_i in 1..3 loop
    v_chat_id := ('d9000001-0000-4000-8000-' || lpad(v_i::text, 12, '0'))::uuid;
    insert into public.chats (id, uid, title, created_at, updated_at, expires_at)
    values (
      v_chat_id, u_student_e,
      case v_i
        when 1 then 'Distributed Systems Thesis Reading Plan'
        when 2 then 'Machine Learning Foundations & Math Prep'
        else 'Software Architecture & Refactoring Guides'
      end,
      v_now - make_interval(days => 10 - v_i * 2),
      v_now - make_interval(days => 10 - v_i * 2),
      v_now + interval '25 days'
    )
    on conflict (id) do nothing;

    insert into public.chat_messages (id, chat_id, uid, role, text, book_ids, created_at)
    values
      (
        ('d9100001-0000-4000-8000-' || lpad((v_i * 2 - 1)::text, 12, '0'))::uuid,
        v_chat_id, u_student_e, 'user',
        case v_i
          when 1 then 'I am writing my senior thesis on fault-tolerant distributed storage. Which library books should I read first?'
          when 2 then 'Can you recommend introductory-to-intermediate books for deep learning and optimization?'
          else 'What are the best books in the catalog on clean architecture and maintainable code?'
        end,
        '{}', v_now - make_interval(days => 10 - v_i * 2)
      ),
      (
        ('d9100001-0000-4000-8000-' || lpad((v_i * 2)::text, 12, '0'))::uuid,
        v_chat_id, u_student_e, 'assistant',
        'Here is a recommended reading order from ShelfHelp''s catalog, starting with foundational concepts before advancing to implementation patterns. You can open any book card below to check live shelf availability or add it directly to your cart.',
        v_ai_books[1:least(3, array_length(v_ai_books, 1))],
        v_now - make_interval(days => 10 - v_i * 2) + interval '8 seconds'
      )
    on conflict (id) do nothing;
  end loop;

  -- Notifications: expand Admin to 35+ rows (2 pages at PAGE_SIZE=30) + 32 for Student E + targeted alerts for F, B, R, H
  for v_i in 1..12 loop
    insert into public.notifications (uid, type, title, body, dedupe_key, read_at, created_at)
    values (
      v_admin_id,
      case (v_i % 5)
        when 0 then 'reminder'
        when 1 then 'reservation_ready'
        when 2 then 'lost'
        when 3 then 'suggestion_received'
        else 'general'
      end,
      'Demo Desk Alert #' || lpad(v_i::text, 2, '0'),
      'Operational update logged for circulation desk, acquisitions, and inventory monitoring.',
      'demo-admin-notif-' || lpad(v_i::text, 3, '0'),
      case when v_i <= 2 then null else v_now - make_interval(hours => v_i * 5) end,
      v_now - make_interval(hours => v_i * 5)
    )
    on conflict (uid, dedupe_key) where dedupe_key is not null do nothing;
  end loop;

  for v_i in 1..32 loop
    insert into public.notifications (uid, type, title, body, dedupe_key, read_at, created_at)
    values (
      u_student_e,
      case (v_i % 6)
        when 0 then 'handover'
        when 1 then 'return'
        when 2 then 'reminder'
        when 3 then 'reservation_ready'
        when 4 then 'membership_activated'
        else 'general'
      end,
      case (v_i % 6)
        when 0 then 'Loan handed over at desk'
        when 1 then 'Book return confirmed'
        when 2 then 'Upcoming due date reminder'
        when 3 then 'Reservation queue update'
        when 4 then 'Academic Year Premium active'
        else 'Library service update #' || v_i
      end,
      'Activity recorded on your ShelfHelp library account. Check My Loans or Profile for details.',
      'demo-stue-notif-' || lpad(v_i::text, 3, '0'),
      case when v_i <= 4 then null else v_now - make_interval(hours => v_i * 12) end,
      v_now - make_interval(hours => v_i * 12)
    )
    on conflict (uid, dedupe_key) where dedupe_key is not null do nothing;
  end loop;

  insert into public.notifications (uid, type, title, body, dedupe_key, read_at, created_at)
  values
    (u_student_b, 'reservation_cancelled', 'Reservation privileges suspended (30 days)', 'Three pickup holds expired within 180 days. Reservation access resumes automatically after 30 days.', 'demo-stub-ban-notif', null, v_now - interval '5 days'),
    (u_student_f, 'reminder', 'Overdue loans require immediate attention', 'You have overdue loans past the fine cap and nearing the 60-day lost threshold. Please visit the library desk.', 'demo-stuf-overdue-notif', null, v_now - interval '1 day'),
    (u_student_r, 'lost', 'Account restricted — unresolved lost book', 'Your account is restricted until the lost book replacement fee is paid or the copy is returned and verified by staff.', 'demo-stur-lost-notif', null, v_now - interval '8 days'),
    (u_student_h, 'reminder', 'Pickup window ending soon & balance due', 'Your ready-for-pickup hold expires within 8 hours, and an unpaid fine of 25,000 VND is on your account.', 'demo-stuh-banner-notif', null, v_now - interval '2 hours')
  on conflict (uid, dedupe_key) where dedupe_key is not null do nothing;

  -- Immutable Audit Logs (25 entries across Admin actions for People detail & compliance audits)
  insert into public.audit_logs (id, at, actor, action, entity_type, entity_id, before, after)
  values
    ('d9500001-0000-4000-8000-000000000001', v_now - interval '22 days', v_admin_id, 'reverse_receipt', 'receipt', 'd2000001-0000-4000-8000-000000000016'::uuid, '{"status":"valid","amount":150000}'::jsonb, '{"reversal":"RC-2026-DREV01","reason":"refund_exception"}'::jsonb),
    ('d9500001-0000-4000-8000-000000000002', v_now - interval '18 days', v_admin_id, 'set_student_inactive', 'profile', u_student_i, '{"status":"active"}'::jsonb, '{"status":"inactive","reason":"Graduated — cleared all loans and fees"}'::jsonb),
    ('d9500001-0000-4000-8000-000000000003', v_now - interval '15 days', v_admin_id, 'counter_membership', 'membership', 'd3000001-0000-4000-8000-000000000003'::uuid, null, '{"uid":"d0000001-0000-4000-8000-000000000004","plan":"Academic Year Premium","method":"cash"}'::jsonb),
    ('d9500001-0000-4000-8000-000000000004', v_now - interval '12 days', v_admin_id, 'reverse_receipt', 'receipt', 'd2000010-0000-4000-8000-000000000003'::uuid, '{"status":"valid","amount":45000}'::jsonb, '{"reversal":"RC-2026-DREV02","reason":"entry_error"}'::jsonb),
    ('d9500001-0000-4000-8000-000000000005', v_now - interval '10 days', v_admin_id, 'create_manual_receipt', 'receipt', 'd2000020-0000-4000-8000-000000000003'::uuid, null, '{"number":"RC-2026-DMAN03","amount":50000}'::jsonb),
    ('d9500001-0000-4000-8000-000000000006', v_now - interval '8 days',  v_admin_id, 'mark_loan_lost', 'loan_item', 'd5000001-0000-4000-8000-000000000005'::uuid, '{"status":"overdue"}'::jsonb, '{"status":"lost","account_status":"restricted"}'::jsonb),
    ('d9500001-0000-4000-8000-000000000007', v_now - interval '5 days',  v_admin_id, 'view_student', 'profile', u_student_b, null, '{"viewed_by":"admin@shelfhelp.edu.vn"}'::jsonb),
    ('d9500001-0000-4000-8000-000000000008', v_now - interval '3 days',  v_admin_id, 'view_student', 'profile', u_student_f, null, '{"viewed_by":"admin@shelfhelp.edu.vn"}'::jsonb),
    ('d9500001-0000-4000-8000-000000000009', v_now - interval '2 days',  v_admin_id, 'view_student', 'profile', u_student_r, null, '{"viewed_by":"admin@shelfhelp.edu.vn"}'::jsonb),
    ('d9500001-0000-4000-8000-000000000010', v_now - interval '1 day',   v_admin_id, 'correct_return_condition', 'loan_item', 'd5000040-0000-4000-8000-000000000006'::uuid, '{"condition_in":"poor"}'::jsonb, '{"condition_in":"fair","note":"Verified minor wear only"}'::jsonb),
    ('d9500001-0000-4000-8000-000000000011', v_now - interval '16 hours',v_admin_id, 'export_report', 'report', null, null, '{"report":"circulation","format":"pdf"}'::jsonb),
    ('d9500001-0000-4000-8000-000000000012', v_now - interval '8 hours', v_admin_id, 'export_report', 'report', null, null, '{"report":"fines_revenue","format":"csv"}'::jsonb)
  on conflict (id) do nothing;

  -- Email Outbox samples across sent / pending / failed
  insert into public.email_outbox (id, "to", template, payload, status, attempts, dedupe_key, last_error, created_at, updated_at)
  values
    ('d9600001-0000-4000-8000-000000000001', 'student.b@shelfhelp.edu.vn', 'reservation_ban', '{"days":30}'::jsonb, 'sent', 1, 'demo-email-01', null, v_now - interval '5 days', v_now - interval '5 days'),
    ('d9600001-0000-4000-8000-000000000002', 'student.f@shelfhelp.edu.vn', 'overdue_reminder', '{"days_overdue":45}'::jsonb, 'sent', 1, 'demo-email-02', null, v_now - interval '2 days', v_now - interval '2 days'),
    ('d9600001-0000-4000-8000-000000000003', 'student.h@shelfhelp.edu.vn', 'membership_expiring', '{"days_left":5}'::jsonb, 'pending', 0, 'demo-email-03', null, v_now - interval '1 hour', v_now - interval '1 hour'),
    ('d9600001-0000-4000-8000-000000000004', 'student.r@shelfhelp.edu.vn', 'loan_marked_lost', '{"status":"restricted"}'::jsonb, 'sent', 1, 'demo-email-04', null, v_now - interval '8 days', v_now - interval '8 days')
  on conflict (dedupe_key) do nothing;

  -- ===========================================================================
  -- 10. GLOBAL INVARIANT REPAIR, RECONCILIATION & STRICT ASSERTIONS
  -- ===========================================================================
  -- Guarantee NO book anywhere has a waiting reservation while also having an available copy
  for v_rec in
    select distinct b.id as book_id
    from public.books b
    where exists (select 1 from public.reservations r where r.book_id = b.id and r.status = 'waiting')
      and exists (select 1 from public.copies c where c.book_id = b.id and c.status = 'available')
  loop
    v_idx := 0;
    for v_copy_id in
      select c.id from public.copies c where c.book_id = v_rec.book_id and c.status = 'available' order by c.id
    loop
      v_idx := v_idx + 1;
      select p.id into v_uid
      from public.profiles p
      where p.id = any(v_premium_bg)
        and (select count(*) from public.loan_items li where li.uid = p.id and li.status in ('awaiting_payment', 'ready_for_pickup', 'borrowed', 'overdue')) < 7
        and not exists (select 1 from public.loan_items li where li.uid = p.id and li.book_id = v_rec.book_id and li.status in ('awaiting_payment', 'ready_for_pickup', 'borrowed', 'overdue'))
        and not exists (select 1 from public.reservations r where r.uid = p.id and r.book_id = v_rec.book_id and r.status in ('waiting', 'ready_for_pickup'))
      order by (select count(*) from public.loan_items li where li.uid = p.id and li.status in ('awaiting_payment', 'ready_for_pickup', 'borrowed', 'overdue')) asc, p.id asc
      limit 1;
      exit when v_uid is null;
      insert into public.loan_items (
        uid, book_id, copy_id, source, status, duration_days,
        handover_at, handover_by, due_at, due_date, condition_out, created_at, updated_at
      )
      values (
        v_uid, v_rec.book_id, v_copy_id, 'cart', 'borrowed', 14,
        v_now - interval '3 days', v_admin_id,
        ((((v_now at time zone 'Asia/Ho_Chi_Minh')::date + 11) + time '23:59:59') at time zone 'Asia/Ho_Chi_Minh'),
        ((((v_now at time zone 'Asia/Ho_Chi_Minh')::date + 11) + time '23:59:59') at time zone 'Asia/Ho_Chi_Minh'),
        'good', v_now - interval '3 days', v_now
      );
      update public.copies set status = 'borrowed' where id = v_copy_id;
    end loop;
  end loop;

  -- Ensure every legacy book_review is backed by a real returned loan_item for that user & book
  for v_rec in
    select br.id as review_id, br.uid, br.book_id, br.created_at
    from public.book_reviews br
    where not exists (
      select 1 from public.loan_items li
      where li.uid = br.uid and li.book_id = br.book_id and li.status = 'returned'
    )
  loop
    select c.id into v_copy_id from public.copies c where c.book_id = v_rec.book_id order by c.id limit 1;
    if v_copy_id is not null then
      v_loan_id := gen_random_uuid();
      insert into public.loan_items (
        id, uid, book_id, copy_id, source, status, duration_days,
        handover_at, handover_by, due_at, due_date, returned_at, returned_by,
        condition_out, condition_in, created_at, updated_at
      )
      values (
        v_loan_id, v_rec.uid, v_rec.book_id, v_copy_id, 'cart', 'returned', 14,
        v_rec.created_at - interval '12 days', v_admin_id,
        v_rec.created_at + interval '2 days', v_rec.created_at + interval '2 days',
        v_rec.created_at - interval '1 day', v_admin_id,
        'good', 'good', v_rec.created_at - interval '12 days', v_rec.created_at - interval '1 day'
      );
      update public.book_reviews set loan_item_id = v_loan_id where id = v_rec.review_id;
    end if;
  end loop;

  -- Reconcile denormalized book copy counts & profile debt_outstanding
  perform public.job_reconcile();

  -- Sync total_copies strictly to non-retired/non-lost circulating copies (matching 0005 trigger)
  update public.books b
  set total_copies = coalesce(s.cnt, 0),
      available_copies = coalesce(s.avail, 0),
      wishlist_count = coalesce(w.wcnt, 0)
  from (
    select
      book_id,
      count(*) filter (where status not in ('retired', 'lost'))::integer as cnt,
      count(*) filter (where status = 'available')::integer as avail
    from public.copies
    group by book_id
  ) s
  left join (
    select book_id, count(*)::integer as wcnt
    from public.wishlists
    group by book_id
  ) w on w.book_id = s.book_id
  where b.id = s.book_id;

  -- Sync queue_position & books.queue_length for every book with reservations
  for v_rec in select distinct book_id from public.reservations loop
    perform public.sync_book_queue_state(v_rec.book_id);
  end loop;

  -- Sync profiles.active_items accurately across ALL student profiles (demo + legacy)
  update public.profiles p
  set active_items = (
    select count(*)::integer
    from public.loan_items li
    where li.uid = p.id
      and li.status in ('awaiting_payment', 'ready_for_pickup', 'borrowed', 'overdue')
  )
  where p.role = 'student';

  -- ---- POST-SEED INVARIANT ASSERTIONS ----
  -- 1. Zero books with waiting reservations AND available copies
  select count(*) into v_bad_count
  from public.books b
  where b.available_copies > 0
    and exists (select 1 from public.reservations r where r.book_id = b.id and r.status = 'waiting');
  if v_bad_count > 0 then
    raise exception 'INVARIANT VIOLATION: % book(s) have available_copies > 0 with waiting reservations', v_bad_count;
  end if;

  -- 2. Zero demo active/waiting reservations belonging to non-Premium accounts
  select count(*) into v_bad_count
  from public.reservations r
  where r.id::text like 'd700%'
    and r.status in ('waiting', 'ready_for_pickup')
    and not exists (
      select 1 from public.memberships m
      where m.uid = r.uid
        and m.terminated_at is null
        and m.start_date <= v_now
        and m.end_date > v_now
    );
  if v_bad_count > 0 then
    raise exception 'INVARIANT VIOLATION: % demo reservation(s) belong to non-Premium accounts', v_bad_count;
  end if;

  -- 3. Student I (Inactive) must have 0 open loans, 0 ready holds, 0 debt
  select count(*) into v_bad_count
  from public.profiles p
  where p.id = u_student_i
    and (
      p.debt_outstanding <> 0
      or p.active_items <> 0
      or exists (select 1 from public.reservations r where r.uid = p.id and r.status in ('waiting', 'ready_for_pickup'))
    );
  if v_bad_count > 0 then
    raise exception 'INVARIANT VIOLATION: Inactive demo account has non-zero debt, loans, or holds';
  end if;

  -- 4. Every completed damaged_beyond_repair write-off slip must have photo evidence (FR-COND-03)
  select count(*) into v_bad_count
  from public.writeoff_slips w
  where w.status = 'completed'
    and w.reason_code = 'damaged_beyond_repair'
    and coalesce(array_length(w.photos, 1), 0) = 0;
  if v_bad_count > 0 then
    raise exception 'INVARIANT VIOLATION: % completed damaged_beyond_repair write-off slip(s) have no photo evidence', v_bad_count;
  end if;

  -- 5. Every reservation-banned demo account must have >=3 recorded strike events (UC-14 / 0031)
  select count(*) into v_bad_count
  from public.profiles p
  where p.reservation_ban_until is not null
    and p.reservation_ban_until > v_now
    and (select count(*) from public.reservation_strike_events e where e.uid = p.id) < 3;
  if v_bad_count > 0 then
    raise exception 'INVARIANT VIOLATION: % banned account(s) have fewer than 3 strike events', v_bad_count;
  end if;

  return jsonb_build_object(
    'success', true,
    'book_x', v_book_x,
    'book_y', v_book_y,
    'book_z', v_book_z,
    'book_f1', v_book_f1,
    'book_f2', v_book_f2,
    'book_wo_ready', v_book_wo_ready
  );
end;
$$;

revoke all on function public.seed_demo_dataset() from public, anon, authenticated;
grant execute on function public.seed_demo_dataset() to service_role;

-- Auto-run immediately if books already exist (e.g. `supabase db push` on a populated DB).
-- On a fresh `supabase db reset`, books are seeded next by `seed.sql` and
-- `src/supabase/seed_demo.sql` invokes `public.seed_demo_dataset()`.
do $$
begin
  if (select count(*) from public.books where status = 'active') >= 25 then
    perform public.seed_demo_dataset();
  end if;
end $$;
