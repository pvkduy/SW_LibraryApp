-- Seed data for local development (SRS §10.6).

-- Membership demonstration data is appended near the end, after all account
-- fixtures, so a normal reset presents the active Premium state requested by UC-05.

-- -----------------------------------------------------------------------------
-- Seed accounts for team development
-- 1. Student account: student@shelfhelp.edu.vn / Password123!
-- 2. Admin account: admin@shelfhelp.edu.vn / Password123!
-- -----------------------------------------------------------------------------

insert into auth.users (
  id,
  instance_id,
  aud,
  role,
  email,
  encrypted_password,
  email_confirmed_at,
  recovery_sent_at,
  last_sign_in_at,
  raw_app_meta_data,
  raw_user_meta_data,
  created_at,
  updated_at,
  confirmation_token,
  email_change,
  email_change_token_new,
  recovery_token
)
values
  (
    '11111111-1111-1111-1111-111111111111',
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    'student@shelfhelp.edu.vn',
    crypt('Password123!', gen_salt('bf', 10)),
    now(),
    now(),
    now(),
    '{"provider":"email","providers":["email"],"role":"student"}'::jsonb,
    '{"full_name":"Sinh Viên Nhóm 7","student_id":"24125000"}'::jsonb,
    now(),
    now(),
    '',
    '',
    '',
    ''
  ),
  (
    '22222222-2222-2222-2222-222222222222',
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    'admin@shelfhelp.edu.vn',
    crypt('Password123!', gen_salt('bf', 10)),
    now(),
    now(),
    now(),
    '{"provider":"email","providers":["email"],"role":"admin"}'::jsonb,
    '{"full_name":"Thủ Thư Nhóm 7"}'::jsonb,
    now(),
    now(),
    '',
    '',
    '',
    ''
  )
on conflict (id) do update set
  encrypted_password = excluded.encrypted_password,
  raw_app_meta_data = excluded.raw_app_meta_data,
  email_confirmed_at = now();

insert into auth.identities (
  id,
  user_id,
  identity_data,
  provider,
  provider_id,
  last_sign_in_at,
  created_at,
  updated_at
)
values
  (
    '11111111-1111-1111-1111-111111111111',
    '11111111-1111-1111-1111-111111111111',
    '{"sub":"11111111-1111-1111-1111-111111111111","email":"student@shelfhelp.edu.vn"}'::jsonb,
    'email',
    '11111111-1111-1111-1111-111111111111',
    now(),
    now(),
    now()
  ),
  (
    '22222222-2222-2222-2222-222222222222',
    '22222222-2222-2222-2222-222222222222',
    '{"sub":"22222222-2222-2222-2222-222222222222","email":"admin@shelfhelp.edu.vn"}'::jsonb,
    'email',
    '22222222-2222-2222-2222-222222222222',
    now(),
    now(),
    now()
  )
on conflict (provider, provider_id) do nothing;

insert into public.profiles (
  id,
  role,
  status,
  full_name,
  email,
  student_id,
  faculty,
  created_at,
  updated_at
)
values
  (
    '11111111-1111-1111-1111-111111111111',
    'student',
    'active',
    'Sinh Viên Nhóm 7',
    'student@shelfhelp.edu.vn',
    '24125000',
    'Công nghệ Thông tin',
    now(),
    now()
  ),
  (
    '22222222-2222-2222-2222-222222222222',
    'admin',
    'active',
    'Thủ Thư Nhóm 7',
    'admin@shelfhelp.edu.vn',
    null,
    'Thư viện Trung tâm',
    now(),
    now()
  )
on conflict (id) do update set
  role = excluded.role,
  status = excluded.status,
  full_name = excluded.full_name;

-- -----------------------------------------------------------------------------
-- Seed Books
-- -----------------------------------------------------------------------------

insert into public.books (
  title, authors, isbn13, publisher, year, language, category, field,
  description, collection, replacement_price, shelf_location, status
)
values
  (
    'Clean Code', array['Robert C. Martin'], '9780132350884',
    'Prentice Hall', 2008, 'en', 'Computer Science', 'Software Engineering',
    'A handbook of agile software craftsmanship.', 'standard',
    180000, 'CS-A1', 'active'
  )
on conflict do nothing;

-- Copies for the seeded books (one barcode per physical item, DEC-35).
insert into public.copies (book_id, barcode, status, shelf_location, condition)
select b.id, b.isbn13 || '-01', 'available', b.shelf_location, 'good'
from public.books b
where b.isbn13 in ('9780132350884')
on conflict (barcode) do nothing;

-- Copy -02 is under repair so Clean Code has 0/2 available copies while copy -01 is held,
-- keeping the seeded waiting reservation (#1) consistent with the 0-available-copy queue rule.
insert into public.copies (book_id, barcode, status, shelf_location, condition)
select b.id, b.isbn13 || '-02', 'under_repair', b.shelf_location, 'fair'
from public.books b
where b.isbn13 = '9780132350884'
on conflict (barcode) do nothing;

-- -----------------------------------------------------------------------------
-- Seed Second Student (for overdue & multi-user tests)
-- -----------------------------------------------------------------------------
insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, last_sign_in_at, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token
)
values (
  '33333333-3333-3333-3333-333333333333',
  '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated',
  'minh.nguyen@shelfhelp.edu.vn',
  crypt('Password123!', gen_salt('bf', 10)),
  now(), now(),
  '{"provider":"email","providers":["email"],"role":"student"}'::jsonb,
  '{"full_name":"Nguyễn Văn Minh","student_id":"24125088"}'::jsonb,
  now(), now(), '', '', '', ''
)
on conflict (id) do nothing;

insert into public.profiles (
  id, role, status, full_name, email, student_id, faculty, debt_outstanding, active_items, created_at, updated_at
)
values (
  '33333333-3333-3333-3333-333333333333',
  'student', 'active', 'Nguyễn Văn Minh', 'minh.nguyen@shelfhelp.edu.vn', '24125088',
  'Khoa Học Máy Tính', 0, 0, now(), now()
)
on conflict (id) do update set
  status = excluded.status,
  debt_outstanding = excluded.debt_outstanding,
  active_items = excluded.active_items;

-- -----------------------------------------------------------------------------
-- Seed Circulation: Loan Requests & Loan Items
-- -----------------------------------------------------------------------------
insert into public.loan_requests (id, uid, pickup_code, status, created_at, updated_at)
values (
  'aaaa1111-1111-1111-1111-111111111111',
  '11111111-1111-1111-1111-111111111111',
  'PICKUP-8921',
  'pending',
  now(), now()
)
on conflict (id) do nothing;

-- Item 1: Ready for pickup (Clean Code - copy 01)
insert into public.loan_items (
  id, request_id, uid, book_id, copy_id, source, status, duration_days, pickup_deadline, created_at, updated_at
)
select
  'bbbb1111-1111-1111-1111-111111111111',
  'aaaa1111-1111-1111-1111-111111111111',
  '11111111-1111-1111-1111-111111111111',
  b.id,
  c.id,
  'cart',
  'ready_for_pickup',
  14,
  now() + interval '48 hours',
  now(), now()
from public.books b
join public.copies c on c.book_id = b.id and c.barcode = '9780132350884-01'
where b.isbn13 = '9780132350884'
on conflict (id) do nothing;

update public.copies
set status = 'held', held_for_type = 'loan_item', held_until = now() + interval '48 hours'
where barcode = '9780132350884-01';

-- -----------------------------------------------------------------------------
-- Seed Reservations (Queues)
-- -----------------------------------------------------------------------------
-- Reservation 2: Waiting in queue #1 for Clean Code
insert into public.reservations (
  id, uid, book_id, copy_id, status, queue_position, created_at, updated_at
)
select
  'dddd2222-2222-2222-2222-222222222222',
  '33333333-3333-3333-3333-333333333333',
  b.id,
  null,
  'waiting',
  1,
  now() - interval '1 day', now()
from public.books b
where b.isbn13 = '9780132350884'
on conflict (id) do nothing;

update public.books
set queue_length = (
  select count(*)::integer
  from public.reservations r
  where r.book_id = public.books.id and r.status = 'waiting'
)
where isbn13 = '9780132350884';


-- -----------------------------------------------------------------------------
-- Seed Showcase Books, Copies & Reviews for Catalog / Book Detail / Checkout (002 & 004)
-- -----------------------------------------------------------------------------
update public.profiles
set phone = '0912-345-678'
where id = '11111111-1111-1111-1111-111111111111' and phone is null;

insert into public.books (
  title, authors, isbn13, publisher, year, pages, language, category, field,
  description, keywords, collection, replacement_price, shelf_location, status,
  rating_avg, rating_count, popularity_score, borrow_count
)
values
  (
    'The Design of Everyday Things',
    array['Don Norman'],
    '9780465050659',
    'Basic Books',
    2013,
    368,
    'English',
    'Non-Fiction',
    'UX & Design',
    'Even the smartest among us can feel inept as we fail to figure out which light switch or oven burner to turn on, or whether to push, pull, or slide a door. The fault, argues this ingenious—even liberating—book, lies not in ourselves, but in product design that ignores the needs of users and the principles of cognitive psychology.',
    array['design', 'ux', 'usability', 'psychology', 'interaction'],
    'premium',
    240000,
    'Floor 2 • Shelf B4 (West Wing)',
    'active',
    4.80,
    342,
    98.5,
    124
  ),
  (
    'Atomic Habits',
    array['James Clear'],
    '9780735211292',
    'Avery',
    2018,
    320,
    'English',
    'Non-Fiction',
    'Productivity',
    'No matter your goals, Atomic Habits offers a proven framework for improving every day. James Clear reveals practical strategies that will teach you exactly how to form good habits, break bad ones, and master the tiny behaviors that lead to remarkable results.',
    array['habits', 'productivity', 'psychology', 'self-improvement'],
    'standard',
    190000,
    'Floor 1 • Shelf A2 (North Wing)',
    'active',
    4.90,
    218,
    95.0,
    110
  ),
  (
    'Dune',
    array['Frank Herbert'],
    '9780441172719',
    'Ace Books',
    1965,
    688,
    'English',
    'Fiction',
    'Sci-Fi',
    'Set on the desert planet Arrakis, Dune is the story of the boy Paul Atreides, heir to a noble family tasked with ruling an inhospitable world where the only thing of value is the spice melange.',
    array['sci-fi', 'classic', 'arrakis', 'novel', 'fiction'],
    'premium',
    210000,
    'Floor 3 • Shelf F1 (South Wing)',
    'active',
    4.75,
    410,
    92.0,
    96
  ),
  (
    'A Brief History of Time',
    array['Stephen Hawking'],
    '9780553380163',
    'Bantam Books',
    1988,
    256,
    'English',
    'Science',
    'Physics',
    'A landmark volume in science writing by one of the great minds of our time, exploring the origins of the universe, black holes, wormholes, and the nature of time itself.',
    array['physics', 'cosmology', 'universe', 'science'],
    'standard',
    165000,
    'Floor 2 • Shelf S3 (East Wing)',
    'active',
    4.65,
    185,
    88.0,
    82
  ),
  (
    'Introduction to Algorithms',
    array['Thomas H. Cormen', 'Charles E. Leiserson'],
    '9780262046305',
    'MIT Press',
    2022,
    1312,
    'English',
    'Science',
    'Computer Science',
    'The comprehensive textbook covering a broad range of algorithms in depth, yet making their design and analysis accessible to all levels of readers.',
    array['algorithms', 'clrs', 'computer science', 'data structures'],
    'premium',
    450000,
    'Floor 2 • Shelf CS-01 (West Wing)',
    'active',
    4.85,
    276,
    90.5,
    89
  )
on conflict (isbn13) where isbn13 is not null do update set
  pages = excluded.pages,
  description = excluded.description,
  shelf_location = excluded.shelf_location;

-- Update pages on Clean Code fixture as well
update public.books set pages = 464, language = 'English', rating_avg = 4.70, rating_count = 156, popularity_score = 94.0 where isbn13 = '9780132350884';

-- Copies matching Figma Book Detail ("The Design of Everyday Things": BK-10019, BK-10020 available; BK-10021 borrowed)
insert into public.copies (book_id, barcode, status, shelf_location, condition)
select b.id, v.barcode, v.status, b.shelf_location, 'good'
from public.books b
cross join (values
  ('BK-10019', 'available'),
  ('BK-10020', 'available'),
  ('BK-10021', 'borrowed')
) as v(barcode, status)
where b.isbn13 = '9780465050659'
on conflict (barcode) do nothing;

insert into public.copies (book_id, barcode, status, shelf_location, condition)
select b.id, v.barcode, v.status, b.shelf_location, 'good'
from public.books b
cross join (values ('BK-10030', 'available'), ('BK-10031', 'available')) as v(barcode, status)
where b.isbn13 = '9780735211292'
on conflict (barcode) do nothing;

insert into public.copies (book_id, barcode, status, shelf_location, condition)
select b.id, v.barcode, v.status, b.shelf_location, 'good'
from public.books b
cross join (values ('BK-10040', 'available'), ('BK-10041', 'available')) as v(barcode, status)
where b.isbn13 = '9780441172719'
on conflict (barcode) do nothing;

insert into public.copies (book_id, barcode, status, shelf_location, condition)
select b.id, v.barcode, v.status, b.shelf_location, 'good'
from public.books b
cross join (values ('BK-10050', 'available'), ('BK-10051', 'available')) as v(barcode, status)
where b.isbn13 = '9780553380163'
on conflict (barcode) do nothing;

insert into public.copies (book_id, barcode, status, shelf_location, condition)
select b.id, 'BK-10060', 'borrowed', b.shelf_location, 'good'
from public.books b
where b.isbn13 = '9780262046305'
on conflict (barcode) do nothing;

-- Seed sample review matching Figma ("Essential reading for anyone in UX, architecture, or product design.")
insert into public.book_reviews (id, book_id, uid, rating, comment, created_at, updated_at)
select
  'eeee1111-1111-1111-1111-111111111111',
  b.id,
  '33333333-3333-3333-3333-333333333333',
  5,
  'Essential reading for anyone in UX, architecture, or product design.',
  now() - interval '14 days',
  now() - interval '14 days'
from public.books b
where b.isbn13 = '9780465050659'
on conflict (id) do nothing;

-- =============================================================================
-- BEGIN GENERATED BOOK SEED (SCRUM-81) — DO NOT EDIT MANUALLY
-- Regenerate with: node src/scripts/seed-books.mjs
-- =============================================================================
-- 133 real books with verified covers (+ 6 existing fixtures = 139 total titles, SRS §10.6)
insert into public.books (
  title, authors, isbn10, isbn13, publisher, year, pages, language, category, field,
  description, toc, keywords, collection, replacement_price, shelf_location, cover_path, status,
  rating_avg, rating_count, popularity_score, borrow_count, added_at
)
values
  ('Software Engineering', array['Roger S. Pressman', 'Bruce Maxim'], '0071127798', '9780071127790', 'McGraw Hill Publishing Company', 1982, 840, 'English', 'Computer Science', 'Software engineering', '"Have you ever noticed how the invention of one technology can have profound and unexpected effects on other seemingly unrelated technologies, on commercial enterprises, on people, and even on culture as a whole?" Software Engineering by Roger S. Pressman, Bruce Maxim (McGraw Hill Publishing Company, 1982, 840 pages) provides a structured, practical exploration of Software engineering covering software, engineering, electronic, digital. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Software engineering
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['software', 'engineering', 'electronic', 'digital', 'computers'], 'premium', 290000, 'Floor 2 • Shelf CS-01 (West Wing)', 'https://covers.openlibrary.org/b/id/66176-L.jpg', 'active', 4.53, 140, 80.2, 16, now() - interval '3 days'),
  ('The Mythical Man-Month', array['Frederick P. Brooks'], '7115156174', '9787115156174', 'Ren min you dian chu ban she', 1974, 195, 'English', 'Computer Science', 'Computer programming management', 'In many ways, managing a large computer programming project is like managing any other large undertaking—in more than most programmers believe. The Mythical Man-Month by Frederick P. Brooks (Ren min you dian chu ban she, 1974, 195 pages) provides a structured, practical exploration of Computer programming management covering mythical, man, month, computer. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Computer programming management
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['mythical', 'man', 'month', 'computer', 'programming'], 'standard', 175000, 'Floor 2 • Shelf CS-02 (West Wing)', 'https://covers.openlibrary.org/b/id/6915361-L.jpg', 'active', 3.84, 47, 46.1, 36, now() - interval '5 days'),
  ('Advances in Computers, Volume 49', array['Marvin V. Zelkowitz', 'Marshall C. Yovits'], '0120121409', '9780120121403', 'Elsevier Science & Technology', 1995, 345, 'English', 'Computer Science', 'Computers, periodicals', 'Distributed computing helps improve application performance through multi-processing; reliability and availability through replication; scalability, extensibility, and portability through modularity; and cost effectiveness though resources sharing and open systems. Advances in Computers, Volume 49 by Marvin V. Zelkowitz, Marshall C. Yovits (Elsevier Science & Technology, 1995, 345 pages) provides a structured, practical exploration of Computers, periodicals covering advances, computers, volume, periodicals. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Computers, periodicals
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['advances', 'computers', 'volume', 'periodicals', 'electronic'], 'standard', 175000, 'Floor 2 • Shelf CS-03 (West Wing)', 'https://covers.openlibrary.org/b/id/1094406-L.jpg', 'active', 4.40, 127, 33.6, 14, now() - interval '7 days'),
  ('Numerical Methods for Engineers', array['Steven C. Chapra', 'Raymond P. Canale'], '0070664374', '9780070664371', 'McGraw Hill', 1985, 944, 'English', 'Computer Science', 'Data processing', 'Numerical methods are techniques by which mathematical problems are formulated so that they can be solved with arithmetic operations. Numerical Methods for Engineers by Steven C. Chapra, Raymond P. Canale (McGraw Hill, 1985, 944 pages) provides a structured, practical exploration of Data processing covering numerical, methods, engineers, data. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Data processing
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['numerical', 'methods', 'engineers', 'data', 'processing'], 'standard', 350000, 'Floor 2 • Shelf CS-04 (West Wing)', 'https://covers.openlibrary.org/b/id/63301-L.jpg', 'active', 4.55, 49, 84.4, 5, now() - interval '9 days'),
  ('Classical and Object-Oriented Software Engineering', array['Stephen R. Schach'], '0071147632', '9780071147637', 'McGraw-Hill Science/Engineering/Math', 1996, 628, 'English', 'Computer Science', 'Software engineering', 'A well-known story tells of an executive who received a computer-generated bill for $0.00. Classical and Object-Oriented Software Engineering by Stephen R. Schach (McGraw-Hill Science/Engineering/Math, 1996, 628 pages) provides a structured, practical exploration of Software engineering covering classical, object, oriented, software. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Software engineering
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['classical', 'object', 'oriented', 'software', 'engineering'], 'premium', 270000, 'Floor 2 • Shelf CS-05 (West Wing)', 'https://covers.openlibrary.org/b/id/3888779-L.jpg', 'active', 4.18, 158, 29.1, 44, now() - interval '11 days'),
  ('The Art of Doing Science and Engineering', array['Richard Hamming', 'Bret Victor'], '1482283190', '9781482283198', 'Stripe Press', 1996, 376, 'English', 'Computer Science', 'Science', 'The purpose of this course is to prepare you for your technical future. The Art of Doing Science and Engineering by Richard Hamming, Bret Victor (Stripe Press, 1996, 376 pages) provides a structured, practical exploration of Science covering art, doing, science, engineering. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Science
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['art', 'doing', 'science', 'engineering', 'popular'], 'standard', 315000, 'Floor 2 • Shelf CS-06 (West Wing)', 'https://covers.openlibrary.org/b/id/14153910-L.jpg', 'active', 3.98, 9, 75.4, 69, now() - interval '13 days'),
  ('Object-Oriented Software Construction', array['Bertrand Meyer'], '0136290493', '9780136290490', 'Prentice-Hall', 1988, 894, 'English', 'Computer Science', 'Development', 'The principal aim of software engineering is to help produce quality software. Object-Oriented Software Construction by Bertrand Meyer (Prentice-Hall, 1988, 894 pages) provides a structured, practical exploration of Development covering object, oriented, software, construction. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Development
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['object', 'oriented', 'software', 'construction', 'development'], 'premium', 175000, 'Floor 2 • Shelf CS-07 (West Wing)', 'https://covers.openlibrary.org/b/id/91282-L.jpg', 'active', 4.44, 155, 82.1, 61, now() - interval '14 days'),
  ('Usability Engineering (Interactive Technologies)', array['Jakob Nielsen'], '0125184069', '9780125184069', 'Morgan Kaufmann Publishers', 1993, 373, 'English', 'Computer Science', 'Development', 'Have you ever seen one of the people who will be users of your current project? Usability Engineering (Interactive Technologies) by Jakob Nielsen (Morgan Kaufmann Publishers, 1993, 373 pages) provides a structured, practical exploration of Development covering usability, engineering, interactive, technologies. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Development
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['usability', 'engineering', 'interactive', 'technologies', 'development'], 'standard', 280000, 'Floor 2 • Shelf CS-08 (West Wing)', 'https://covers.openlibrary.org/b/id/80227-L.jpg', 'active', 4.55, 37, 64.6, 72, now() - interval '16 days'),
  ('Software Science and Engineering', array['Ikuo Nakata'], '981020776X', '9789810207762', 'Not Avail', 1991, 251, 'English', 'Computer Science', 'Computer software', 'A set of rewrite rules is called a term rewriting system or TRS. Software Science and Engineering by Ikuo Nakata (Not Avail, 1991, 251 pages) provides a structured, practical exploration of Computer software covering software, science, engineering, computer. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Computer software
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['software', 'science', 'engineering', 'computer', 'programming'], 'standard', 310000, 'Floor 2 • Shelf CS-09 (West Wing)', 'https://covers.openlibrary.org/b/id/3357186-L.jpg', 'active', 4.13, 118, 28.3, 18, now() - interval '18 days'),
  ('Software Defined Radio', array['Wally H. W. Tuttlebee'], '0470843187', '9780470843185', 'Wiley', 2002, 384, 'English', 'Computer Science', 'Software radio', 'This chapter offers an introduction to software based radio (SBR), discusses some top-level global drivers for (SBR) designs, and postulates potential evolutionary implications for software radio in one key market space (commercial wireless). Software Defined Radio by Wally H. W. Tuttlebee (Wiley, 2002, 384 pages) provides a structured, practical exploration of Software radio covering software, defined, radio, transmitters. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Software radio
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['software', 'defined', 'radio', 'transmitters', 'transmission'], 'premium', 230000, 'Floor 2 • Shelf CS-10 (West Wing)', 'https://covers.openlibrary.org/b/id/299988-L.jpg', 'active', 4.15, 70, 81.1, 22, now() - interval '20 days'),
  ('Affective Computing', array['Rosalind W. Picard'], '0262661152', '9780262661157', 'The MIT Press', 1997, 298, 'English', 'Computer Science', 'Human-computer interaction', 'How do you recognize another person''s emotional state? Affective Computing by Rosalind W. Picard (The MIT Press, 1997, 298 pages) provides a structured, practical exploration of Human-computer interaction covering affective, computing, human, computer. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Human-computer interaction
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['affective', 'computing', 'human', 'computer', 'interaction'], 'standard', 400000, 'Floor 2 • Shelf CS-11 (West Wing)', 'https://covers.openlibrary.org/b/id/150480-L.jpg', 'active', 4.50, 137, 73.9, 45, now() - interval '22 days'),
  ('Verification of Computer Codes in Computational Science and Engineering', array['Patrick M. Knupp', 'Patrick Knupp', 'Kambiz Salari'], '0429122756', '9780429122750', 'Chapman & Hall/CRC', 2002, 160, 'English', 'Computer Science', 'Numerical calculations', 'A significant development of the Scientific Revolution was the discovery and derivation of mathematical equations that could be used to describe the behavior of physical systems. Verification of Computer Codes in Computational Science and Engineering by Patrick M. Knupp, Patrick Knupp, Kambiz Salari (Chapman & Hall/CRC, 2002, 160 pages) provides a structured, practical exploration of Numerical calculations covering verification, computer, codes, computational. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Numerical calculations
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['verification', 'computer', 'codes', 'computational', 'science'], 'standard', 310000, 'Floor 2 • Shelf CS-12 (West Wing)', 'https://covers.openlibrary.org/b/id/8732218-L.jpg', 'active', 4.48, 88, 76.1, 54, now() - interval '24 days'),
  ('Data Structures and Algorithms in C++', array['Adam Drozdek'], '0534949746', '9780534949747', 'PWS-Kent', 1995, 635, 'English', 'Computer Science', 'Computer algorithms', 'Before a program is written, we should have a fairly good idea how to accomplish the task being implemented by this program. Data Structures and Algorithms in C++ by Adam Drozdek (PWS-Kent, 1995, 635 pages) provides a structured, practical exploration of Computer algorithms covering data, structures, algorithms, computer. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Computer algorithms
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['data', 'structures', 'algorithms', 'computer', 'program'], 'standard', 240000, 'Floor 2 • Shelf CS-01 (West Wing)', 'https://covers.openlibrary.org/b/id/1274082-L.jpg', 'active', 4.19, 108, 35.9, 18, now() - interval '26 days'),
  ('Data Structures and Algorithms in Java', array['Michael T. Goodrich', 'Roberto Tamassia'], '0471644528', '9780471644521', 'John Wiley', 2001, 689, 'English', 'Computer Science', 'Computer algorithms', 'Building data structures and algorithms requires that we communicate detailed instructions to a computer, and an excellent way to perform such communication is using a high-level computer language, such as Java. Data Structures and Algorithms in Java by Michael T. Goodrich, Roberto Tamassia (John Wiley, 2001, 689 pages) provides a structured, practical exploration of Computer algorithms covering data, structures, algorithms, java. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Computer algorithms
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['data', 'structures', 'algorithms', 'java', 'computer'], 'standard', 390000, 'Floor 2 • Shelf CS-02 (West Wing)', 'https://covers.openlibrary.org/b/id/9671168-L.jpg', 'active', 4.72, 58, 54.2, 55, now() - interval '27 days'),
  ('Algorithms in C, Parts 1-4', array['Robert Sedgewick'], '0201314525', '9780201314526', 'Addison-Wesley Professional', 1997, 720, 'English', 'Computer Science', 'Computer algorithms', 'THE OBJECTIVE OF this book is to study a broad variety of important and useful algorithms: methods for solving problems that are suited for computer implementation. Algorithms in C, Parts 1-4 by Robert Sedgewick (Addison-Wesley Professional, 1997, 720 pages) provides a structured, practical exploration of Computer algorithms covering algorithms, parts, computer, program. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Computer algorithms
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['algorithms', 'parts', 'computer', 'program', 'language'], 'standard', 145000, 'Floor 2 • Shelf CS-03 (West Wing)', 'https://covers.openlibrary.org/b/id/134366-L.jpg', 'active', 4.02, 32, 76.0, 63, now() - interval '29 days'),
  ('Beginning Programming for Dummies', array['Wallace Wang', 'Olivier Engler'], '1118051076', '9781118051078', 'I D G Books Worldwide', 1996, 408, 'English', 'Computer Science', 'Computer programming', 'Despite what you may have heard, programming a computer isn''t difficult. Beginning Programming for Dummies by Wallace Wang, Olivier Engler (I D G Books Worldwide, 1996, 408 pages) provides a structured, practical exploration of Computer programming covering beginning, programming, dummies, computer. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Computer programming
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['beginning', 'programming', 'dummies', 'computer', 'qbasic'], 'premium', 165000, 'Floor 2 • Shelf CS-04 (West Wing)', 'https://covers.openlibrary.org/b/id/520470-L.jpg', 'active', 3.88, 98, 40.3, 42, now() - interval '31 days'),
  ('C How to Program', array['Paul J. Deitel', 'Harvey M. Deitel'], '0132404168', '9780132404167', 'Pearson Prentice Hall', 2007, 1008, 'English', 'Computer Science', 'Java (Computer program language)', 'Welcome to C—one of the world’s most senior computer programming languages and, according to the Tiobe Index, the world’s most popular.1 You’re probably famil- iar with many of the powerful tasks computers perform. In this textbook, you’ll get intensive, hands-on experience writing C instructions that command computers to perform those and other tasks. Software (that is, the C instructions you write, which are also called code) controls hardware (that is, computers and related devices). C How to Program by Paul J. Deitel, Harvey M. Deitel (Pearson Prentice Hall, 2007, 1008 pages) provides a structured, practical exploration of Java (Computer program language) covering how, program, java, computer. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Java (Computer program language)
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['how', 'program', 'java', 'computer', 'language'], 'standard', 335000, 'Floor 2 • Shelf CS-05 (West Wing)', 'https://covers.openlibrary.org/b/id/11603839-L.jpg', 'active', 4.10, 152, 41.4, 37, now() - interval '33 days'),
  ('How to Design Programs', array['Matthias Felleisen'], '0262344114', '9780262344111', 'The MIT Press', 2001, 728, 'English', 'Computer Science', 'Electronic data processing', 'Getting Started We learn to compute at a young age. How to Design Programs by Matthias Felleisen (The MIT Press, 2001, 728 pages) provides a structured, practical exploration of Electronic data processing covering how, design, programs, electronic. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Electronic data processing
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['how', 'design', 'programs', 'electronic', 'data'], 'premium', 185000, 'Floor 2 • Shelf CS-06 (West Wing)', 'https://covers.openlibrary.org/b/id/8126199-L.jpg', 'active', 4.56, 121, 62.0, 42, now() - interval '35 days'),
  ('Computer Science', array['J. Glenn Brookshear', 'Brookshear'], '0805309004', '9780805309003', 'Addison-Wesley', 1985, 517, 'English', 'Computer Science', 'Computer science', 'Computer Science by J. Glenn Brookshear, Brookshear (Addison-Wesley, 1985, 517 pages) provides a structured, practical exploration of Computer science covering computer, science, electronic, digital. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Computer science
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['computer', 'science', 'electronic', 'digital', 'computers'], 'standard', 165000, 'Floor 2 • Shelf CS-07 (West Wing)', 'https://covers.openlibrary.org/b/id/193281-L.jpg', 'active', 4.03, 139, 78.4, 30, now() - interval '37 days'),
  ('Transactions on Engineering Technologies', array['Sio-Iong Ao', 'Haeng Kon Kim', 'Oscar Castillo'], '9401795894', '9789401795890', 'Springer', 2013, 474, 'English', 'Computer Science', 'Computer engineering', 'Transactions on Engineering Technologies by Sio-Iong Ao, Haeng Kon Kim, Oscar Castillo (Springer, 2013, 474 pages) provides a structured, practical exploration of Computer engineering covering transactions, engineering, technologies, computer. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Computer engineering
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['transactions', 'engineering', 'technologies', 'computer', 'software'], 'standard', 400000, 'Floor 2 • Shelf CS-08 (West Wing)', 'https://covers.openlibrary.org/b/id/9334768-L.jpg', 'active', 4.26, 94, 74.9, 37, now() - interval '39 days'),
  ('Object-Oriented Software Engineering', array['Ivar Jacobson'], '0201544350', '9780201544350', 'Addison-Wesley Pub (Sd)', 1992, 526, 'English', 'Computer Science', 'Development', 'Object-Oriented Software Engineering by Ivar Jacobson (Addison-Wesley Pub (Sd), 1992, 526 pages) provides a structured, practical exploration of Development covering object, oriented, software, engineering. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Development
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['object', 'oriented', 'software', 'engineering', 'development'], 'premium', 205000, 'Floor 2 • Shelf CS-09 (West Wing)', 'https://covers.openlibrary.org/b/id/135140-L.jpg', 'active', 3.83, 27, 32.2, 70, now() - interval '40 days'),
  ('Invitation to Computer Science', array['G. Michael Schneider', 'Judith L. Gersting', 'Judith Gersting'], '1305075773', '9781305075771', 'Course Technology', 1995, 734, 'English', 'Computer Science', 'Computer science', 'Invitation to Computer Science by G. Michael Schneider, Judith L. Gersting, Judith Gersting (Course Technology, 1995, 734 pages) provides a structured, practical exploration of Computer science covering invitation, computer, science, java. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Computer science
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['invitation', 'computer', 'science', 'java', 'program'], 'standard', 405000, 'Floor 2 • Shelf CS-10 (West Wing)', 'https://covers.openlibrary.org/b/id/8524066-L.jpg', 'active', 4.63, 99, 64.4, 63, now() - interval '42 days'),
  ('ALA từ điển giải nghĩa thư viện học và tin học Anh-Việt', array['Vĩnh-Thế Lâm', 'Thị Nga Nguyễn'], '1883620155', '9781883620158', 'Galen Press', 1996, 279, 'Vietnamese', 'Computer Science', 'Công nghệ Thông tin', 'Giáo trình và tài liệu chuyên khảo "ALA từ điển giải nghĩa thư viện học và tin học Anh-Việt" của Vĩnh-Thế Lâm, Thị Nga Nguyễn (Galen Press, 1996, 279 trang) trình bày hệ thống kiến thức nền tảng đến nâng cao trong lĩnh vực Công nghệ Thông tin. Sách kết hợp lý thuyết cốt lõi, ví dụ minh họa và bài tập thực hành xoay quanh ala, điển, giải, nghĩa, phục vụ hiệu quả cho học tập và nghiên cứu tại Thư viện ShelfHelp.', '1. Tổng quan về Công nghệ Thông tin
2. Nền tảng lý thuyết và phương pháp luận
3. Phân tích tình huống thực tế
4. Bài tập ứng dụng và tài liệu tham khảo', array['ala', 'điển', 'giải', 'nghĩa', 'thư'], 'premium', 280000, 'Floor 2 • Shelf CS-11 (West Wing)', 'https://covers.openlibrary.org/b/id/14438823-L.jpg', 'draft', 3.80, 0, 0.0, 0, now() - interval '44 days'),
  ('Quantum Cosmology', array['Li Zhi Fang', 'Remo Ruffini'], '9971502933', '9789971502935', 'World Scientific Publishing', 1987, 335, 'English', 'Science', 'Quantum theory', 'The standard Big Bang cosmological model is a successful theory to explain the most important astronomical observations, namely, Hubble''s redshsift law, the cosmic helium abundance and the cosmic microwave background. Quantum Cosmology by Li Zhi Fang, Remo Ruffini (World Scientific Publishing, 1987, 335 pages) provides a structured, practical exploration of Quantum theory covering quantum, cosmology, theory, gravity. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Quantum theory
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['quantum', 'cosmology', 'theory', 'gravity', 'wave'], 'premium', 160000, 'Floor 2 • Shelf SC-01 (East Wing)', 'https://covers.openlibrary.org/b/id/2305052-L.jpg', 'active', 4.15, 14, 80.5, 76, now() - interval '46 days'),
  ('Other Worlds', array['Paul Davies'], '0671422278', '9780671422271', 'Simon and Schuster', 1980, 207, 'English', 'Science', 'Quantum theory', 'In the early 1920s an American physicist, Clinton Joseph Davisson, began a series of investigations for the Bell Telephone Company in which nickel crystals were bombarded by a beam of electrons, similar to the beam which produces an image on a television screen. Other Worlds by Paul Davies (Simon and Schuster, 1980, 207 pages) provides a structured, practical exploration of Quantum theory covering other, worlds, quantum, theory. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Quantum theory
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['other', 'worlds', 'quantum', 'theory', 'philosophy'], 'premium', 295000, 'Floor 2 • Shelf SC-02 (East Wing)', 'https://covers.openlibrary.org/b/id/95563-L.jpg', 'active', 4.20, 81, 60.8, 50, now() - interval '48 days'),
  ('Planck Scale Effects in Astrophysics and Cosmology', array['Giovanni Amelino-Camelia', 'Jurek Kowalski-Glikman'], '3540252630', '9783540252634', 'Springer', 2005, 413, 'English', 'Science', 'Astrophysics', 'Abstract. Quite unexpectedly, to many of us at least, Planck scale physics has in last years made irruption in present experimental physics. Planck Scale Effects in Astrophysics and Cosmology by Giovanni Amelino-Camelia, Jurek Kowalski-Glikman (Springer, 2005, 413 pages) provides a structured, practical exploration of Astrophysics covering planck, scale, effects, astrophysics. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Astrophysics
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['planck', 'scale', 'effects', 'astrophysics', 'cosmology'], 'premium', 345000, 'Floor 2 • Shelf SC-03 (East Wing)', 'https://covers.openlibrary.org/b/id/2220136-L.jpg', 'active', 4.32, 79, 46.3, 63, now() - interval '50 days'),
  ('Introduction to General Relativity and Cosmology', array['Jerzy Plebanski', 'Andrzej Krasinski'], '0511241259', '9780511241253', 'University of Cambridge ESOL Examinations', 2006, 546, 'English', 'Science', 'Cosmology', 'The name ''relativity'' covers two physical theories. Introduction to General Relativity and Cosmology by Jerzy Plebanski, Andrzej Krasinski (University of Cambridge ESOL Examinations, 2006, 546 pages) provides a structured, practical exploration of Cosmology covering general, relativity, cosmology, astrophysics. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Cosmology
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['general', 'relativity', 'cosmology', 'astrophysics', 'physics'], 'standard', 250000, 'Floor 2 • Shelf SC-04 (East Wing)', 'https://covers.openlibrary.org/b/id/359671-L.jpg', 'active', 4.24, 18, 75.1, 34, now() - interval '51 days'),
  ('Theoretical and Observational Cosmology', array['Marc Lachièze-Rey'], '0792359461', '9780792359463', 'Springer', 1999, 420, 'English', 'Science', 'Cosmology', 'A cosmological model represents the universe at a particular scale. Theoretical and Observational Cosmology by Marc Lachièze-Rey (Springer, 1999, 420 pages) provides a structured, practical exploration of Cosmology covering theoretical, observational, cosmology, nato. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Cosmology
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['theoretical', 'observational', 'cosmology', 'nato', 'science'], 'standard', 230000, 'Floor 2 • Shelf SC-05 (East Wing)', 'https://covers.openlibrary.org/b/id/1498843-L.jpg', 'active', 4.02, 95, 38.5, 18, now() - interval '53 days'),
  ('Elements of Newtonian Mechanics', array['J. M. Knudsen', 'Jens M. Knudsen', 'Poul G. Hjorth'], '3540608419', '9783540608417', 'Springer', 1995, 435, 'English', 'Science', 'Mechanics', 'It was an important event in the history of physics when Sir Isaac Newton in 1687 published his book Philosophiae Naturalis Principia Mathematica. Elements of Newtonian Mechanics by J. M. Knudsen, Jens M. Knudsen, Poul G. Hjorth (Springer, 1995, 435 pages) provides a structured, practical exploration of Mechanics covering elements, newtonian, mechanics, problems. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Mechanics
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['elements', 'newtonian', 'mechanics', 'problems', 'exercises'], 'standard', 200000, 'Floor 2 • Shelf SC-06 (East Wing)', 'https://covers.openlibrary.org/b/id/2225977-L.jpg', 'active', 4.90, 94, 64.2, 77, now() - interval '55 days'),
  ('The Physics of the Early Universe', array['E. Papantonopoulos'], '3540227121', '9783540227120', 'Springer', 2005, 300, 'English', 'Science', 'Nuclear astrophysics', 'In a restricted sense Cosmology is the study of the large scale structure of the universe. The Physics of the Early Universe by E. Papantonopoulos (Springer, 2005, 300 pages) provides a structured, practical exploration of Nuclear astrophysics covering physics, early, universe, nuclear. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Nuclear astrophysics
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['physics', 'early', 'universe', 'nuclear', 'astrophysics'], 'standard', 135000, 'Floor 2 • Shelf SC-07 (East Wing)', 'https://covers.openlibrary.org/b/id/2219184-L.jpg', 'active', 4.37, 66, 78.6, 54, now() - interval '57 days'),
  ('Krylov Solvers for Linear Algebraic Systems', array['Charles George Broyden', 'Maria Teresa Vespucci'], '0080478875', '9780080478876', 'Elsevier Science', 2004, 342, 'English', 'Science', 'Numerical solutions', 'We wish to solve the system of linear equations Ax = b where A Rm xn is a real large sparse matrix and b is a real vector. Krylov Solvers for Linear Algebraic Systems by Charles George Broyden, Maria Teresa Vespucci (Elsevier Science, 2004, 342 pages) provides a structured, practical exploration of Numerical solutions covering krylov, solvers, linear, algebraic. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Numerical solutions
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['krylov', 'solvers', 'linear', 'algebraic', 'systems'], 'standard', 255000, 'Floor 2 • Shelf SC-08 (East Wing)', 'https://covers.openlibrary.org/b/id/1233060-L.jpg', 'active', 4.52, 136, 55.6, 76, now() - interval '59 days'),
  ('Differential Equations, Dynamical Systems, and an Introduction to Chaos', array['Morris W. Hirsch', 'Morris W. Hirsch', 'Stephen Smale'], '0123820103', '9780123820105', 'Elsevier Science & Technology', 2003, 425, 'English', 'Science', 'Chaotic behavior in systems', 'The differential equation familiar to all calculus students dx/dt = ax is the simplest differential equation. Differential Equations, Dynamical Systems, and an Introduction to Chaos by Morris W. Hirsch, Morris W. Hirsch, Stephen Smale (Elsevier Science & Technology, 2003, 425 pages) provides a structured, practical exploration of Chaotic behavior in systems covering differential, equations, dynamical, systems. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Chaotic behavior in systems
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['differential', 'equations', 'dynamical', 'systems', 'chaos'], 'standard', 345000, 'Floor 2 • Shelf SC-09 (East Wing)', 'https://covers.openlibrary.org/b/id/14403477-L.jpg', 'active', 4.03, 60, 30.6, 24, now() - interval '61 days'),
  ('Convolution Operators and Factorization of Almost Periodic Matrix Functions', array['Albrecht Böttcher', 'Yuri I. Karlovich', 'Ilya M. Spitkovsky'], '3034881525', '9783034881524', 'Birkhäuser Basel', 2002, 473, 'English', 'Science', 'Factorization (Mathematics)', 'In this chapter we introduce convolution operators on the line, on a half-line, and on finite intervals. Convolution Operators and Factorization of Almost Periodic Matrix Functions by Albrecht Böttcher, Yuri I. Karlovich, Ilya M. Spitkovsky (Birkhäuser Basel, 2002, 473 pages) provides a structured, practical exploration of Factorization (Mathematics) covering convolution, operators, factorization, almost. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Factorization (Mathematics)
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['convolution', 'operators', 'factorization', 'almost', 'periodic'], 'premium', 290000, 'Floor 2 • Shelf SC-10 (East Wing)', 'https://covers.openlibrary.org/b/id/5364675-L.jpg', 'active', 4.44, 147, 38.1, 58, now() - interval '63 days'),
  ('Physics for Scientists and Engineers with Modern Physics', array['Douglas C. Giancoli'], '0136740529', '9780136740520', 'Pearson College Div', 1988, 1088, 'English', 'Science', 'Physics', 'Physics for Scientists and Engineers with Modern Physics by Douglas C. Giancoli (Pearson College Div, 1988, 1088 pages) provides a structured, practical exploration of Physics covering physics, scientists, engineers, textbooks. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Physics
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['physics', 'scientists', 'engineers', 'textbooks', 'natuurkunde'], 'standard', 280000, 'Floor 2 • Shelf SC-11 (East Wing)', 'https://covers.openlibrary.org/b/id/81753-L.jpg', 'active', 4.06, 129, 78.8, 16, now() - interval '64 days'),
  ('Quantum Gravity, Quantum Cosmology, and Lorentzian Geometries', array['Giampiero Esposito'], '0387558365', '9780387558363', 'Springer Verlag', 1992, 349, 'English', 'Science', 'Quantum gravity', 'Quantum Gravity, Quantum Cosmology, and Lorentzian Geometries by Giampiero Esposito (Springer Verlag, 1992, 349 pages) provides a structured, practical exploration of Quantum gravity covering quantum, gravity, cosmology, lorentzian. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Quantum gravity
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['quantum', 'gravity', 'cosmology', 'lorentzian', 'geometries'], 'standard', 150000, 'Floor 2 • Shelf SC-12 (East Wing)', 'https://covers.openlibrary.org/b/id/8712446-L.jpg', 'active', 4.60, 71, 80.6, 12, now() - interval '66 days'),
  ('Quantum Cosmology and Baby Universes', array['Jerusalem Winter School for Theoretical Physics. (7th 1989-1990 Jerusalem)', 'S. Coleman', 'J. B. Hartle'], '1322063664', '9781322063669', 'World Scientific Pub Co Inc', 1991, 300, 'English', 'Science', 'Congresses', 'Quantum Cosmology and Baby Universes by Jerusalem Winter School for Theoretical Physics. (7th 1989-1990 Jerusalem), S. Coleman, J. B. Hartle (World Scientific Pub Co Inc, 1991, 300 pages) provides a structured, practical exploration of Congresses covering quantum, cosmology, baby, universes. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Congresses
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['quantum', 'cosmology', 'baby', 'universes', 'congresses'], 'standard', 320000, 'Floor 2 • Shelf SC-01 (East Wing)', 'https://covers.openlibrary.org/b/id/8662328-L.jpg', 'active', 4.38, 56, 67.3, 75, now() - interval '68 days'),
  ('Relativistic Cosmology', array['George F. R. Ellis'], '113921053X', '9781139210539', 'Cambridge University Press', 2012, 622, 'English', 'Science', 'SCIENCE / Cosmology', 'Relativistic Cosmology by George F. R. Ellis (Cambridge University Press, 2012, 622 pages) provides a structured, practical exploration of SCIENCE / Cosmology covering relativistic, cosmology, science, astrophysics. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of SCIENCE / Cosmology
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['relativistic', 'cosmology', 'science', 'astrophysics', 'quantum'], 'standard', 155000, 'Floor 2 • Shelf SC-02 (East Wing)', 'https://covers.openlibrary.org/b/id/8714546-L.jpg', 'active', 4.43, 69, 64.1, 48, now() - interval '70 days'),
  ('Lost in Math', array['Sabine Hossenfelder'], '8378864596', '9788378864592', 'Copernicus Center Press', 2018, 326, 'English', 'Science', 'Quantum theory', 'Lost in Math by Sabine Hossenfelder (Copernicus Center Press, 2018, 326 pages) provides a structured, practical exploration of Quantum theory covering lost, math, quantum, theory. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Quantum theory
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['lost', 'math', 'quantum', 'theory', 'aesthetics'], 'premium', 140000, 'Floor 2 • Shelf SC-03 (East Wing)', 'https://covers.openlibrary.org/b/id/12391450-L.jpg', 'active', 3.77, 128, 39.3, 12, now() - interval '72 days'),
  ('Lectures on Particle Physics, Astrophysics and Cosmology', array['Carlos Merino'], '3319122371', '9783319122373', 'Springer', 2014, 480, 'English', 'Science', 'Astrophysics', 'Lectures on Particle Physics, Astrophysics and Cosmology by Carlos Merino (Springer, 2014, 480 pages) provides a structured, practical exploration of Astrophysics covering lectures, particle, physics, astrophysics. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Astrophysics
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['lectures', 'particle', 'physics', 'astrophysics', 'cosmology'], 'standard', 170000, 'Floor 2 • Shelf SC-04 (East Wing)', 'https://covers.openlibrary.org/b/id/10211799-L.jpg', 'active', 4.66, 49, 30.0, 45, now() - interval '74 days'),
  ('Relativistic Astrophysics and Cosmology', array['Peter Höyng'], '1402045212', '9781402045219', 'Springer', 2006, 291, 'English', 'Science', 'Relativistic astrophysics', 'Relativistic Astrophysics and Cosmology by Peter Höyng (Springer, 2006, 291 pages) provides a structured, practical exploration of Relativistic astrophysics covering relativistic, astrophysics, cosmology, physics. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Relativistic astrophysics
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['relativistic', 'astrophysics', 'cosmology', 'physics', 'astronomy'], 'premium', 195000, 'Floor 2 • Shelf SC-05 (East Wing)', 'https://covers.openlibrary.org/b/id/8714541-L.jpg', 'active', 4.24, 43, 40.4, 67, now() - interval '76 days'),
  ('Quantum', array['Edgard Elbaz'], '3642643272', '9783642643279', 'Springer Berlin Heidelberg', 1998, 613, 'English', 'Science', 'Quantum theory', 'Quantum by Edgard Elbaz (Springer Berlin Heidelberg, 1998, 613 pages) provides a structured, practical exploration of Quantum theory covering quantum, theory, astronomy, physics. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Quantum theory
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['quantum', 'theory', 'astronomy', 'physics', 'astrophysics'], 'standard', 250000, 'Floor 2 • Shelf SC-06 (East Wing)', 'https://covers.openlibrary.org/b/id/8712606-L.jpg', 'active', 4.67, 18, 28.4, 48, now() - interval '77 days'),
  ('Quantum Gravity and Quantum Cosmology', array['Gianluca Calcagni'], '3642330363', '9783642330360', 'Springer Berlin Heidelberg', 2013, 399, 'English', 'Science', 'Astronomy', 'Quantum Gravity and Quantum Cosmology by Gianluca Calcagni (Springer Berlin Heidelberg, 2013, 399 pages) provides a structured, practical exploration of Astronomy covering quantum, gravity, cosmology, astronomy. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Astronomy
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['quantum', 'gravity', 'cosmology', 'astronomy', 'relativity'], 'standard', 275000, 'Floor 2 • Shelf SC-07 (East Wing)', 'https://covers.openlibrary.org/b/id/8712445-L.jpg', 'active', 4.16, 14, 70.6, 11, now() - interval '79 days'),
  ('Beyond Einstein Gravity', array['Valerio Faraoni'], '9400701640', '9789400701649', 'Springer Science+Business Media B.V.', 2010, 448, 'English', 'Science', 'Mathematics', 'Beyond Einstein Gravity by Valerio Faraoni (Springer Science+Business Media B.V., 2010, 448 pages) provides a structured, practical exploration of Mathematics covering beyond, einstein, gravity, mathematics. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Mathematics
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['beyond', 'einstein', 'gravity', 'mathematics', 'astronomy'], 'standard', 350000, 'Floor 2 • Shelf SC-08 (East Wing)', 'https://covers.openlibrary.org/b/id/8623007-L.jpg', 'active', 4.29, 79, 32.4, 45, now() - interval '81 days'),
  ('Particle Physics and Astrophysics Current Viewpoints', array['Heinrich Mitter'], '3642743935', '9783642743931', 'Springer Berlin Heidelberg', 1989, 309, 'English', 'Science', 'Quantum theory', 'Particle Physics and Astrophysics Current Viewpoints by Heinrich Mitter (Springer Berlin Heidelberg, 1989, 309 pages) provides a structured, practical exploration of Quantum theory covering particle, physics, astrophysics, current. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Quantum theory
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['particle', 'physics', 'astrophysics', 'current', 'viewpoints'], 'premium', 185000, 'Floor 2 • Shelf SC-09 (East Wing)', 'https://covers.openlibrary.org/b/id/9324925-L.jpg', 'active', 4.17, 145, 32.5, 24, now() - interval '83 days'),
  ('The Psychology of Everyday Things', array['Donald A. Norman'], '0465072992', '9780465072996', 'MIT Press', 1988, 271, 'English', 'Non-Fiction', 'Ergonomie', '"You would need an engineering degree from MIT to work this," someone once told me, shaking his head in puzzlement over his brand new digital watch. The Psychology of Everyday Things by Donald A. Norman (MIT Press, 1988, 271 pages) provides a structured, practical exploration of Ergonomie covering psychology, everyday, things, ergonomie. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Ergonomie
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['psychology', 'everyday', 'things', 'ergonomie', 'industrial'], 'standard', 210000, 'Floor 1 • Shelf NF-01 (North Wing)', 'https://covers.openlibrary.org/b/id/10007224-L.jpg', 'active', 4.26, 23, 73.2, 60, now() - interval '85 days'),
  ('The Psychology of Decision Making', array['Lee Roy Beach', 'Lee R. (Roy) Beach', 'Terry Connolly'], '1322283230', '9781322283234', 'SAGE Publications, Incorporated', 1997, 228, 'English', 'Non-Fiction', 'Decision making', 'To better understand the problems Ralph faces, we need way of structuring our thinking. The Psychology of Decision Making by Lee Roy Beach, Lee R. (Roy) Beach, Terry Connolly (SAGE Publications, Incorporated, 1997, 228 pages) provides a structured, practical exploration of Decision making covering psychology, decision, making, organization. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Decision making
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['psychology', 'decision', 'making', 'organization', 'management'], 'standard', 105000, 'Floor 1 • Shelf NF-02 (North Wing)', 'https://covers.openlibrary.org/b/id/511355-L.jpg', 'active', 4.22, 108, 44.3, 65, now() - interval '87 days'),
  ('Behavioral Insights', array['Michael Hallsworth', 'Elspeth Kirkman'], '0262539403', '9780262539401', 'MIT Press', 2020, 140, 'English', 'Non-Fiction', 'Social history', 'The idea of a “behavioral” solution or approach should become meaningless, since the principles will have become absorbed into standard ways of working. Behavioral Insights by Michael Hallsworth, Elspeth Kirkman (MIT Press, 2020, 140 pages) provides a structured, practical exploration of Social history covering behavioral, insights, social, history. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Social history
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['behavioral', 'insights', 'social', 'history', 'political'], 'standard', 230000, 'Floor 1 • Shelf NF-03 (North Wing)', 'https://covers.openlibrary.org/b/id/13753112-L.jpg', 'draft', 4.37, 0, 0.0, 0, now() - interval '88 days'),
  ('Why Smart People Make Big Money Mistakes - And How to Correct Them', array['Gary Belsky', 'Thomas Gilovich'], '0684859386', '9780684859385', 'Simon & Schuster', 2000, 220, 'English', 'Non-Fiction', 'Personal Finance', 'By the third day of their honeymoon in Las Vegas, the newlyweds had lost their $1,000 gambling allowance. Why Smart People Make Big Money Mistakes - And How to Correct Them by Gary Belsky, Thomas Gilovich (Simon & Schuster, 2000, 220 pages) provides a structured, practical exploration of Personal Finance covering why, smart, people, make. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Personal Finance
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['why', 'smart', 'people', 'make', 'big'], 'standard', 260000, 'Floor 1 • Shelf NF-04 (North Wing)', 'https://covers.openlibrary.org/b/id/428102-L.jpg', 'active', 4.67, 153, 76.2, 33, now() - interval '90 days'),
  ('Resource-Allocation Behavior', array['Harvey J. Langholtz', 'Antoinette T. Marty', 'Christopher T. Ball'], '1402072279', '9781402072277', 'Springer London, Limited', 2002, 248, 'English', 'Non-Fiction', 'Resource allocation', 'How do people make decisions about the allocation of resources? Resource-Allocation Behavior by Harvey J. Langholtz, Antoinette T. Marty, Christopher T. Ball (Springer London, Limited, 2002, 248 pages) provides a structured, practical exploration of Resource allocation covering resource, allocation, behavior, decision. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Resource allocation
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['resource', 'allocation', 'behavior', 'decision', 'making'], 'premium', 215000, 'Floor 1 • Shelf NF-05 (North Wing)', 'https://covers.openlibrary.org/b/id/1734712-L.jpg', 'active', 4.56, 133, 46.1, 39, now() - interval '92 days'),
  ('The Art of War', array['孙武 (Sun Tzu)'], null, '9798640575125', 'Shi jie shu ju', 2016, 90, 'English', 'Non-Fiction', 'Open Library Staff Picks', 'SUN TZU SAID: The military is a great matter of the state. The Art of War by 孙武 (Sun Tzu) (Shi jie shu ju, 2016, 90 pages) provides a structured, practical exploration of Open Library Staff Picks covering art, war, open, library. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Open Library Staff Picks
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['art', 'war', 'open', 'library', 'staff'], 'premium', 125000, 'Floor 1 • Shelf NF-06 (North Wing)', 'https://covers.openlibrary.org/b/id/4849549-L.jpg', 'active', 4.13, 15, 72.6, 10, now() - interval '94 days'),
  ('The Prince', array['Niccolò Machiavelli'], null, '9798747013209', 'Sensoni', 2016, 156, 'English', 'Non-Fiction', 'Political science, early works to 1800', 'All the states, all the dominions that have held over men, have been either republics or principalities. The Prince by Niccolò Machiavelli (Sensoni, 2016, 156 pages) provides a structured, practical exploration of Political science, early works to 1800 covering prince, political, science, early. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Political science, early works to 1800
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['prince', 'political', 'science', 'early', 'works'], 'standard', 165000, 'Floor 1 • Shelf NF-07 (North Wing)', 'https://covers.openlibrary.org/b/id/12726168-L.jpg', 'active', 3.92, 155, 65.8, 62, now() - interval '96 days'),
  ('Misbehaving', array['Richard H. Thaler'], '039335279X', '9780393352795', 'Norton & Company, Incorporated, W. W.', 2015, 432, 'English', 'Non-Fiction', 'behavioral economics', 'Misbehaving by Richard H. Thaler (Norton & Company, Incorporated, W. W., 2015, 432 pages) provides a structured, practical exploration of behavioral economics covering misbehaving, behavioral, economics, psychology. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of behavioral economics
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['misbehaving', 'behavioral', 'economics', 'psychology', 'decision'], 'standard', 240000, 'Floor 1 • Shelf NF-08 (North Wing)', 'https://covers.openlibrary.org/b/id/8270508-L.jpg', 'active', 4.45, 28, 40.5, 13, now() - interval '98 days'),
  ('Thinking in Bets', array['Annie Duke'], '0735216371', '9780735216372', 'Mediacat Kitaplari', 2018, 276, 'English', 'Non-Fiction', 'Management games', 'Thinking in Bets by Annie Duke (Mediacat Kitaplari, 2018, 276 pages) provides a structured, practical exploration of Management games covering thinking, bets, management, games. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Management games
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['thinking', 'bets', 'management', 'games', 'decision'], 'standard', 230000, 'Floor 1 • Shelf NF-09 (North Wing)', 'https://covers.openlibrary.org/b/id/8792782-L.jpg', 'active', 4.06, 28, 43.6, 8, now() - interval '100 days'),
  ('Nudge', array['Richard H. Thaler', 'Cass R. Sunstein'], '0141976101', '9780141976105', 'Yale University Press', 2008, 312, 'English', 'Non-Fiction', 'Business', 'Nudge by Richard H. Thaler, Cass R. Sunstein (Yale University Press, 2008, 312 pages) provides a structured, practical exploration of Business covering nudge, business, choice, psychology. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Business
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['nudge', 'business', 'choice', 'psychology', 'consumer'], 'premium', 225000, 'Floor 1 • Shelf NF-10 (North Wing)', 'https://covers.openlibrary.org/b/id/6402116-L.jpg', 'active', 4.43, 159, 47.6, 18, now() - interval '101 days'),
  ('Predictably Irrational', array['Dan Ariely'], '006135323X', '9780061353239', 'Harper Perennial', 2008, 368, 'English', 'Non-Fiction', 'Psychological aspects of Economics', 'Predictably Irrational by Dan Ariely (Harper Perennial, 2008, 368 pages) provides a structured, practical exploration of Psychological aspects of Economics covering predictably, irrational, psychological, aspects. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Psychological aspects of Economics
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['predictably', 'irrational', 'psychological', 'aspects', 'economics'], 'standard', 125000, 'Floor 1 • Shelf NF-11 (North Wing)', 'https://covers.openlibrary.org/b/id/2314080-L.jpg', 'active', 4.68, 15, 39.0, 24, now() - interval '103 days'),
  ('A Course in Behavioral Economics', array['Erik Angner'], '113751292X', '9781137512925', 'Red Globe Press', 2012, 336, 'English', 'Non-Fiction', 'Economics', 'A Course in Behavioral Economics by Erik Angner (Red Globe Press, 2012, 336 pages) provides a structured, practical exploration of Economics covering course, behavioral, economics, business. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Economics
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['course', 'behavioral', 'economics', 'business', 'general'], 'standard', 250000, 'Floor 1 • Shelf NF-12 (North Wing)', 'https://covers.openlibrary.org/b/id/10326568-L.jpg', 'active', 4.26, 156, 84.7, 59, now() - interval '105 days'),
  ('Handbook of Behavioral Economics', array['Benjamin Gilad', 'Stanley Kaish'], '0892327014', '9780892327010', 'Jai', 1986, 376, 'English', 'Non-Fiction', 'Economics', 'Handbook of Behavioral Economics by Benjamin Gilad, Stanley Kaish (Jai, 1986, 376 pages) provides a structured, practical exploration of Economics covering behavioral, economics, handbooks, manuals. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Economics
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['behavioral', 'economics', 'handbooks', 'manuals', 'psychological'], 'standard', 230000, 'Floor 1 • Shelf NF-01 (North Wing)', 'https://covers.openlibrary.org/b/id/4761405-L.jpg', 'active', 4.35, 15, 31.5, 26, now() - interval '107 days'),
  ('Psychological Foundations of Marketing', array['Allan J. Kimmel'], '1315436078', '9781315436074', 'Taylor & Francis Group', 2012, 376, 'English', 'Non-Fiction', 'Marketing', 'Psychological Foundations of Marketing by Allan J. Kimmel (Taylor & Francis Group, 2012, 376 pages) provides a structured, practical exploration of Marketing covering psychological, foundations, marketing, aspects. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Marketing
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['psychological', 'foundations', 'marketing', 'aspects', 'aspect'], 'standard', 260000, 'Floor 1 • Shelf NF-02 (North Wing)', 'https://covers.openlibrary.org/b/id/13614454-L.jpg', 'active', 3.76, 146, 71.4, 42, now() - interval '109 days'),
  ('Real-World Decision Making', array['Morris Altman'], '1440828156', '9781440828157', 'Greenwood, An imprint of ABC-CLIO, LLC', 2015, 499, 'English', 'Non-Fiction', 'Economics, psychological aspects', 'Real-World Decision Making by Morris Altman (Greenwood, An imprint of ABC-CLIO, LLC, 2015, 499 pages) provides a structured, practical exploration of Economics, psychological aspects covering real, world, decision, making. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Economics, psychological aspects
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['real', 'world', 'decision', 'making', 'economics'], 'standard', 175000, 'Floor 1 • Shelf NF-03 (North Wing)', 'https://covers.openlibrary.org/b/id/14308203-L.jpg', 'active', 4.48, 9, 49.4, 75, now() - interval '111 days'),
  ('Neuroeconomics', array['Paul W. Glimcher', 'Colin F. Camerer', 'Ernst Fehr'], '0123741769', '9780123741769', 'Academic Press', 2008, 549, 'English', 'Non-Fiction', 'Neuroeconomics', 'Neuroeconomics by Paul W. Glimcher, Colin F. Camerer, Ernst Fehr (Academic Press, 2008, 549 pages) provides a structured, practical exploration of Neuroeconomics covering neuroeconomics, economic, man, decision. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Neuroeconomics
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['neuroeconomics', 'economic', 'man', 'decision', 'making'], 'premium', 160000, 'Floor 1 • Shelf NF-04 (North Wing)', 'https://covers.openlibrary.org/b/id/6756470-L.jpg', 'active', 3.94, 103, 38.7, 80, now() - interval '113 days'),
  ('Behavioral Finance and Investor Types', array['Michael M. Pompian'], '1118011503', '9781118011508', 'Wiley', 2012, 256, 'English', 'Non-Fiction', 'Investments', 'Behavioral Finance and Investor Types by Michael M. Pompian (Wiley, 2012, 256 pages) provides a structured, practical exploration of Investments covering behavioral, finance, investor, types. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Investments
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['behavioral', 'finance', 'investor', 'types', 'business'], 'premium', 100000, 'Floor 1 • Shelf NF-05 (North Wing)', 'https://covers.openlibrary.org/b/id/7268872-L.jpg', 'active', 3.99, 65, 82.5, 15, now() - interval '114 days'),
  ('Modern Developments in Behavioral Economics', array['J. Malcolm Dowling', 'John Malcolm Dowling', 'Yap Chin-Fang'], '9813203374', '9789813203372', 'World Scientific Publishing Company', 2007, 453, 'English', 'Non-Fiction', 'Behaviorisme', 'Modern Developments in Behavioral Economics by J. Malcolm Dowling, John Malcolm Dowling, Yap Chin-Fang (World Scientific Publishing Company, 2007, 453 pages) provides a structured, practical exploration of Behaviorisme covering developments, behavioral, economics, behaviorisme. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Behaviorisme
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['developments', 'behavioral', 'economics', 'behaviorisme', 'besliskunde'], 'standard', 150000, 'Floor 1 • Shelf NF-06 (North Wing)', 'https://covers.openlibrary.org/b/id/3358408-L.jpg', 'active', 3.75, 131, 73.3, 27, now() - interval '116 days'),
  ('Decision Making in the Workplace', array['Lee Roy Beach'], '1317779282', '9781317779285', 'Lawrence Erlbaum Associates', 1996, 224, 'English', 'Non-Fiction', 'Verbeelding', 'Decision Making in the Workplace by Lee Roy Beach (Lawrence Erlbaum Associates, 1996, 224 pages) provides a structured, practical exploration of Verbeelding covering decision, making, workplace, verbeelding. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Verbeelding
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['decision', 'making', 'workplace', 'verbeelding', 'moral'], 'standard', 150000, 'Floor 1 • Shelf NF-07 (North Wing)', 'https://covers.openlibrary.org/b/id/4695662-L.jpg', 'active', 4.03, 151, 44.2, 60, now() - interval '118 days'),
  ('Handbook of Consumer Psychology', array['Paul M. Herr', 'Frank R. Kardes'], '1317300785', '9781317300786', 'Routledge', 2007, 1296, 'English', 'Non-Fiction', 'Marketing', 'Handbook of Consumer Psychology by Paul M. Herr, Frank R. Kardes (Routledge, 2007, 1296 pages) provides a structured, practical exploration of Marketing covering consumer, psychology, marketing, behavior. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Marketing
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['consumer', 'psychology', 'marketing', 'behavior', 'advertising'], 'standard', 275000, 'Floor 1 • Shelf NF-08 (North Wing)', 'https://covers.openlibrary.org/b/id/2641086-L.jpg', 'active', 3.84, 85, 66.5, 6, now() - interval '120 days'),
  ('Nhất thống sơn hà', array['Vũ Thanh'], '099611131X', '9780996111317', 'Nhà xuất bản Hội nhà văn', 2015, 422, 'Vietnamese', 'Non-Fiction', 'Kinh tế & Lịch sử', '"Nhất thống sơn hà" của Vũ Thanh (Nhà xuất bản Hội nhà văn, 2015, 422 trang) cung cấp góc nhìn sâu sắc và dẫn chứng thực tiễn về Kinh tế & Lịch sử. Tác phẩm đi sâu vào các chủ đề nhất, thống, sơn, fiction, giúp sinh viên và bạn đọc mở rộng tư duy phản biện, kiến thức xã hội và kỹ năng ứng dụng.', '1. Tổng quan về Kinh tế & Lịch sử
2. Nền tảng lý thuyết và phương pháp luận
3. Phân tích tình huống thực tế
4. Bài tập ứng dụng và tài liệu tham khảo', array['nhất', 'thống', 'sơn', 'fiction', 'history'], 'standard', 145000, 'Floor 1 • Shelf NF-09 (North Wing)', 'https://covers.openlibrary.org/b/id/12464849-L.jpg', 'active', 4.52, 68, 69.7, 38, now() - interval '122 days'),
  ('Tìm hiểu nước Mỹ', array['Dức Trí Tạ'], '0991093720', '9780991093724', 'Việt Tide', 2015, 206, 'Vietnamese', 'Non-Fiction', 'Kinh tế & Lịch sử', '"Tìm hiểu nước Mỹ" của Dức Trí Tạ (Việt Tide, 2015, 206 trang) cung cấp góc nhìn sâu sắc và dẫn chứng thực tiễn về Kinh tế & Lịch sử. Tác phẩm đi sâu vào các chủ đề tìm, hiểu, nước, history, giúp sinh viên và bạn đọc mở rộng tư duy phản biện, kiến thức xã hội và kỹ năng ứng dụng.', '1. Tổng quan về Kinh tế & Lịch sử
2. Nền tảng lý thuyết và phương pháp luận
3. Phân tích tình huống thực tế
4. Bài tập ứng dụng và tài liệu tham khảo', array['tìm', 'hiểu', 'nước', 'history', 'politics'], 'standard', 155000, 'Floor 1 • Shelf NF-10 (North Wing)', 'https://covers.openlibrary.org/b/id/12940060-L.jpg', 'active', 3.87, 91, 50.0, 30, now() - interval '124 days'),
  ('Triết học là gì?', array['Công Tiến Trần'], '0966854241', '9780966854244', 'Văn Gia', 1999, 60, 'Vietnamese', 'Non-Fiction', 'Kinh tế & Lịch sử', '"Triết học là gì?" của Công Tiến Trần (Văn Gia, 1999, 60 trang) cung cấp góc nhìn sâu sắc và dẫn chứng thực tiễn về Kinh tế & Lịch sử. Tác phẩm đi sâu vào các chủ đề triết, học, philosophy, kinh tế, giúp sinh viên và bạn đọc mở rộng tư duy phản biện, kiến thức xã hội và kỹ năng ứng dụng.', '1. Tổng quan về Kinh tế & Lịch sử
2. Nền tảng lý thuyết và phương pháp luận
3. Phân tích tình huống thực tế
4. Bài tập ứng dụng và tài liệu tham khảo', array['triết', 'học', 'philosophy', 'kinh tế', 'lịch sử'], 'premium', 280000, 'Floor 1 • Shelf NF-11 (North Wing)', 'https://covers.openlibrary.org/b/id/12754745-L.jpg', 'active', 4.72, 44, 85.3, 59, now() - interval '125 days'),
  ('Top 10 kỹ năng mềm cho bạn trẻ', array['Vĩnh Thắng'], '6041003514', '9786041003514', 'Nhà xuất bản Trẻ', 2012, 154, 'Vietnamese', 'Non-Fiction', 'Kinh tế & Lịch sử', '"Top 10 kỹ năng mềm cho bạn trẻ" của Vĩnh Thắng (Nhà xuất bản Trẻ, 2012, 154 trang) cung cấp góc nhìn sâu sắc và dẫn chứng thực tiễn về Kinh tế & Lịch sử. Tác phẩm đi sâu vào các chủ đề top, năng, mềm, bạn, giúp sinh viên và bạn đọc mở rộng tư duy phản biện, kiến thức xã hội và kỹ năng ứng dụng.', '1. Tổng quan về Kinh tế & Lịch sử
2. Nền tảng lý thuyết và phương pháp luận
3. Phân tích tình huống thực tế
4. Bài tập ứng dụng và tài liệu tham khảo', array['top', 'năng', 'mềm', 'bạn', 'trẻ'], 'premium', 200000, 'Floor 1 • Shelf NF-12 (North Wing)', 'https://covers.openlibrary.org/b/id/10651810-L.jpg', 'active', 3.77, 85, 66.3, 40, now() - interval '127 days'),
  ('15 kỹ năng sinh tồn trong công sở', array['Debra Fine'], '6046517087', '9786046517085', 'Nhà xuất bản Lao động-xã hội', 2014, 238, 'Vietnamese', 'Non-Fiction', 'Kinh tế & Lịch sử', '"15 kỹ năng sinh tồn trong công sở" của Debra Fine (Nhà xuất bản Lao động-xã hội, 2014, 238 trang) cung cấp góc nhìn sâu sắc và dẫn chứng thực tiễn về Kinh tế & Lịch sử. Tác phẩm đi sâu vào các chủ đề năng, sinh, tồn, công, giúp sinh viên và bạn đọc mở rộng tư duy phản biện, kiến thức xã hội và kỹ năng ứng dụng.', '1. Tổng quan về Kinh tế & Lịch sử
2. Nền tảng lý thuyết và phương pháp luận
3. Phân tích tình huống thực tế
4. Bài tập ứng dụng và tài liệu tham khảo', array['năng', 'sinh', 'tồn', 'công', 'business'], 'standard', 95000, 'Floor 1 • Shelf NF-01 (North Wing)', 'https://covers.openlibrary.org/b/id/10726123-L.jpg', 'active', 4.54, 156, 61.9, 46, now() - interval '129 days'),
  ('Maurice', array['E. M. Forster'], '2264038470', '9782264038470', 'Audible Studios on Brilliance Audio', 1971, 256, 'English', 'Fiction', 'Fiction', 'Once a term the whole school went for a walk-that is to say the three masters took part as well as all the boys. Maurice by E. M. Forster (Audible Studios on Brilliance Audio, 1971, 256 pages) is a celebrated work of Fiction exploring themes of maurice, fiction, gay, men. Widely read for its memorable storytelling and craft, this edition is curated for university readers and literature courses at ShelfHelp Library.', '1. Foundations of Fiction
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['maurice', 'fiction', 'gay', 'men', 'england'], 'standard', 75000, 'Floor 3 • Shelf FI-01 (South Wing)', 'https://covers.openlibrary.org/b/id/1364882-L.jpg', 'active', 4.44, 123, 78.7, 41, now() - interval '131 days'),
  ('Pollyanna', array['Eleanor Hodgman Porter', 'Porter', 'Neil Reed'], '1533654980', '9781533654984', 'HarperCollins Publishers Limited', 2016, 194, 'English', 'Fiction', 'Aunts', 'With a frown Miss Polly folded the letter and tucked it into its envelope. Pollyanna by Eleanor Hodgman Porter, Porter, Neil Reed (HarperCollins Publishers Limited, 2016, 194 pages) is a celebrated work of Aunts exploring themes of pollyanna, aunts, cheerfulness, classic. Widely read for its memorable storytelling and craft, this edition is curated for university readers and literature courses at ShelfHelp Library.', '1. Foundations of Aunts
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['pollyanna', 'aunts', 'cheerfulness', 'classic', 'literature'], 'premium', 75000, 'Floor 3 • Shelf FI-02 (South Wing)', 'https://covers.openlibrary.org/b/id/902113-L.jpg', 'draft', 4.85, 0, 0.0, 0, now() - interval '133 days'),
  ('Treasure Island', array['Robert Louis Stevenson'], null, '9798540664516', 'Tutis Digital Publishing Pvt. Limited', 2016, 248, 'English', 'Fiction', 'Fiction', 'SQUIRE TRELAWNEY, le Dr Livesey et le reste de ces messieurs m''ayant demandé d''écrire tous les détails concernant l''île au trésor, du début à la fin, en ne conservant que les coordonnées de l''île, et ce uniquement parce qu''il y a encore un trésor qui n''a pas encore été levé, je prends ma plume en l''an de grâce 17 et remonte jusqu''à l''époque où mon père tenait l''auberge de l''Amiral Benbow et où le vieux marin brun au sabre coupé a pris pour la première fois son logement sous notre toit. Treasure Island by Robert Louis Stevenson (Tutis Digital Publishing Pvt. Limited, 2016, 248 pages) is a celebrated work of Fiction exploring themes of treasure, island, fiction, imaginary. Widely read for its memorable storytelling and craft, this edition is curated for university readers and literature courses at ShelfHelp Library.', '1. Foundations of Fiction
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['treasure', 'island', 'fiction', 'imaginary', 'place'], 'standard', 165000, 'Floor 3 • Shelf FI-03 (South Wing)', 'https://covers.openlibrary.org/b/id/13859660-L.jpg', 'active', 4.85, 22, 54.2, 60, now() - interval '135 days'),
  ('Dracula', array['Bram Stoker'], '0754055477', '9780754055471', 'Yoyo Music USA Inc', 2016, 384, 'English', 'Fiction', 'English literature', 'How these papers have been placed in sequence will be made manifest in the reading of them. Dracula by Bram Stoker (Yoyo Music USA Inc, 2016, 384 pages) is a celebrated work of English literature exploring themes of dracula, english, literature, fiction. Widely read for its memorable storytelling and craft, this edition is curated for university readers and literature courses at ShelfHelp Library.', '1. Foundations of English literature
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['dracula', 'english', 'literature', 'fiction', 'horror'], 'standard', 220000, 'Floor 3 • Shelf FI-04 (South Wing)', 'https://covers.openlibrary.org/b/id/12216503-L.jpg', 'active', 4.70, 155, 42.5, 37, now() - interval '137 days'),
  ('The Secret Garden', array['Frances Hodgson Burnett'], '107456622X', '9781074566227', 'Tutis Digital Publishing Pvt. Limited', 2016, 256, 'English', 'Fiction', 'Fiction, general', 'Near everyone agreed Mary Lennox was a most disagreeable child. The Secret Garden by Frances Hodgson Burnett (Tutis Digital Publishing Pvt. Limited, 2016, 256 pages) is a celebrated work of Fiction, general exploring themes of secret, garden, fiction, general. Widely read for its memorable storytelling and craft, this edition is curated for university readers and literature courses at ShelfHelp Library.', '1. Foundations of Fiction, general
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['secret', 'garden', 'fiction', 'general', 'friendship'], 'standard', 125000, 'Floor 3 • Shelf FI-05 (South Wing)', 'https://covers.openlibrary.org/b/id/12622062-L.jpg', 'active', 4.79, 81, 45.2, 38, now() - interval '138 days'),
  ('Persuasion', array['Jane Austen'], '8401461642', '9788401461644', 'Murine Publications', 2016, 268, 'English', 'Fiction', 'Fiction, Romance, Historical, Regency', 'SIR WALTER ELLIOT, of Kellynch Hall, in Somersetshire, was a man who, for his own amusement, never took up any book but the Baronetage; there he found occupation for an idle hour, and consolation in a distressed one; there his faculties were roused into admiration and respect, by contemplating the limited remnant of the earliest patents; there any unwelcome sensations, arising from domestic affairs, changed naturally into pity and contempt. Persuasion by Jane Austen (Murine Publications, 2016, 268 pages) is a celebrated work of Fiction, Romance, Historical, Regency exploring themes of persuasion, fiction, romance, historical. Widely read for its memorable storytelling and craft, this edition is curated for university readers and literature courses at ShelfHelp Library.', '1. Foundations of Fiction, Romance, Historical, Regency
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['persuasion', 'fiction', 'romance', 'historical', 'regency'], 'premium', 220000, 'Floor 3 • Shelf FI-06 (South Wing)', 'https://covers.openlibrary.org/b/id/12824691-L.jpg', 'active', 3.85, 115, 44.5, 77, now() - interval '140 days'),
  ('Summer', array['Edith Wharton'], '0786172932', '9780786172931', 'G.K. Hall', 2016, 168, 'English', 'Fiction', 'Young women, fiction', 'A girl came out of lawyer Royall''s house, at the end of the one street of North Dormer, and stood on the doorstep. Summer by Edith Wharton (G.K. Hall, 2016, 168 pages) is a celebrated work of Young women, fiction exploring themes of summer, young, women, fiction. Widely read for its memorable storytelling and craft, this edition is curated for university readers and literature courses at ShelfHelp Library.', '1. Foundations of Young women, fiction
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['summer', 'young', 'women', 'fiction', 'guardian'], 'standard', 115000, 'Floor 3 • Shelf FI-07 (South Wing)', 'https://covers.openlibrary.org/b/id/9329550-L.jpg', 'active', 3.96, 123, 58.9, 56, now() - interval '142 days'),
  ('Little Women', array['Louisa May Alcott'], null, '9798500433633', 'Dutton', 2016, 416, 'English', 'Fiction', 'Romans', 'CHRISTMAS won''t be Christmas without any pres- " grumbled Jo, lying on the rug. Little Women by Louisa May Alcott (Dutton, 2016, 416 pages) is a celebrated work of Romans exploring themes of little, women, romans, jeunes. Widely read for its memorable storytelling and craft, this edition is curated for university readers and literature courses at ShelfHelp Library.', '1. Foundations of Romans
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['little', 'women', 'romans', 'jeunes', 'filles'], 'premium', 230000, 'Floor 3 • Shelf FI-08 (South Wing)', 'https://covers.openlibrary.org/b/id/8775559-L.jpg', 'active', 3.87, 9, 78.0, 32, now() - interval '144 days'),
  ('Nervous Conditions', array['Tsitsi Dangarembga'], '0571368131', '9780571368136', 'Seal', 1988, 205, 'English', 'Fiction', 'African fiction (English)', 'I was not sorry when my brother died. Nervous Conditions by Tsitsi Dangarembga (Seal, 1988, 205 pages) is a celebrated work of African fiction (English) exploring themes of nervous, conditions, african, fiction. Widely read for its memorable storytelling and craft, this edition is curated for university readers and literature courses at ShelfHelp Library.', '1. Foundations of African fiction (English)
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['nervous', 'conditions', 'african', 'fiction', 'english'], 'premium', 120000, 'Floor 3 • Shelf FI-09 (South Wing)', 'https://covers.openlibrary.org/b/id/7934158-L.jpg', 'active', 4.12, 33, 36.8, 68, now() - interval '146 days'),
  ('La Peste', array['Albert Camus'], '9579093679', '9789579093675', 'Quality Paperback Book Club', 2016, 278, 'English', 'Fiction', 'Fiction', 'De merkwaardige gebeurtenissen die in deze kroniek worden beschreven, vonden plaats in 194., in Oran. La Peste by Albert Camus (Quality Paperback Book Club, 2016, 278 pages) is a celebrated work of Fiction exploring themes of peste, fiction, plague, literature. Widely read for its memorable storytelling and craft, this edition is curated for university readers and literature courses at ShelfHelp Library.', '1. Foundations of Fiction
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['peste', 'fiction', 'plague', 'literature', 'epidemics'], 'standard', 185000, 'Floor 3 • Shelf FI-10 (South Wing)', 'https://covers.openlibrary.org/b/id/13151272-L.jpg', 'active', 4.71, 149, 47.5, 18, now() - interval '148 days'),
  ('Giovanni''s Room', array['James Baldwin'], '0385334583', '9780385334587', 'Quality Paperback Book Club', 1956, 224, 'English', 'Fiction', 'Race relations', 'I stand at the window of this great house in the south of France as night falls, the night which is leading me to the most terrible morning of my life. Giovanni''s Room by James Baldwin (Quality Paperback Book Club, 1956, 224 pages) is a celebrated work of Race relations exploring themes of giovanni, room, race, relations. Widely read for its memorable storytelling and craft, this edition is curated for university readers and literature courses at ShelfHelp Library.', '1. Foundations of Race relations
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['giovanni', 'room', 'race', 'relations', 'african'], 'standard', 90000, 'Floor 3 • Shelf FI-11 (South Wing)', 'https://covers.openlibrary.org/b/id/97395-L.jpg', 'active', 4.82, 42, 74.3, 57, now() - interval '150 days'),
  ('Emma', array['Jane Austen'], '1402570724', '9781402570728', 'Quiet Vision Pub', 2016, 457, 'English', 'Fiction', 'Social life and customs', 'Emma Woodhouse, handsome, clever, and rich, with a comfortable home and happy disposition, seemed to unite some of the best blessings of existence, and had lived nearly twenty-one years in the world with very little to distress or vex her. Emma by Jane Austen (Quiet Vision Pub, 2016, 457 pages) is a celebrated work of Social life and customs exploring themes of emma, social, life, customs. Widely read for its memorable storytelling and craft, this edition is curated for university readers and literature courses at ShelfHelp Library.', '1. Foundations of Social life and customs
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['emma', 'social', 'life', 'customs', 'mate'], 'standard', 75000, 'Floor 3 • Shelf FI-12 (South Wing)', 'https://covers.openlibrary.org/b/id/9278312-L.jpg', 'active', 4.45, 31, 73.1, 75, now() - interval '151 days'),
  ('Vanity Fair', array['William Makepeace Thackeray'], '0671481193', '9780671481193', 'Nelson', 2016, 699, 'English', 'Fiction', 'Social life and customs, fiction', 'WHILE the present century was in its teens, and on one sunshiny morning in June, there drove up to the great iron gate of Miss Pinkerton''s academy for young ladies, on Chiswick Mall, a large family coach, with two fat horses in blazing harness, driven by a fat coachman in a three-cornered hat and wig, at the rate of four miles an hour. Vanity Fair by William Makepeace Thackeray (Nelson, 2016, 699 pages) is a celebrated work of Social life and customs, fiction exploring themes of vanity, fair, social, life. Widely read for its memorable storytelling and craft, this edition is curated for university readers and literature courses at ShelfHelp Library.', '1. Foundations of Social life and customs, fiction
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['vanity', 'fair', 'social', 'life', 'customs'], 'standard', 195000, 'Floor 3 • Shelf FI-01 (South Wing)', 'https://covers.openlibrary.org/b/id/417329-L.jpg', 'active', 4.04, 29, 33.2, 46, now() - interval '153 days'),
  ('Jane Eyre', array['Charlotte Brontë'], '1593081170', '9781593081171', 'Dutton', 2016, 480, 'English', 'Fiction', 'Fiction', 'There was no possibility of taking a walk that day. Jane Eyre by Charlotte Brontë (Dutton, 2016, 480 pages) is a celebrated work of Fiction exploring themes of jane, eyre, fiction, romance. Widely read for its memorable storytelling and craft, this edition is curated for university readers and literature courses at ShelfHelp Library.', '1. Foundations of Fiction
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['jane', 'eyre', 'fiction', 'romance', 'historical'], 'standard', 100000, 'Floor 3 • Shelf FI-02 (South Wing)', 'https://covers.openlibrary.org/b/id/8235363-L.jpg', 'active', 4.15, 53, 55.5, 45, now() - interval '155 days'),
  ('The Jungle', array['Upton Sinclair'], '1105982076', '9781105982071', 'Signet', 2016, 350, 'English', 'Fiction', 'Slaughtering and slaughter-houses', 'THERE''S A BOARDINGHOUSE NOT FAR FROM HERE. The Jungle by Upton Sinclair (Signet, 2016, 350 pages) is a celebrated work of Slaughtering and slaughter-houses exploring themes of jungle, slaughtering, slaughter, houses. Widely read for its memorable storytelling and craft, this edition is curated for university readers and literature courses at ShelfHelp Library.', '1. Foundations of Slaughtering and slaughter-houses
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['jungle', 'slaughtering', 'slaughter', 'houses', 'sociology'], 'standard', 195000, 'Floor 3 • Shelf FI-03 (South Wing)', 'https://covers.openlibrary.org/b/id/8231790-L.jpg', 'active', 4.11, 162, 31.4, 53, now() - interval '157 days'),
  ('The Scarlet Letter', array['Nathaniel Hawthorne'], '1514679884', '9781514679883', 'Dutton', 2016, 272, 'English', 'Fiction', 'Fiction', 'IT IS A LITTLE REMARKABLE THAT-THOUGH DISINCLINED to talk overmuch of myself and my affairs at the fireside, and to my personal friends-an autobiographical impulse should twice in my life have taken possession of me, in addressing the public. The Scarlet Letter by Nathaniel Hawthorne (Dutton, 2016, 272 pages) is a celebrated work of Fiction exploring themes of scarlet, letter, fiction, puritans. Widely read for its memorable storytelling and craft, this edition is curated for university readers and literature courses at ShelfHelp Library.', '1. Foundations of Fiction
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['scarlet', 'letter', 'fiction', 'puritans', 'history'], 'standard', 145000, 'Floor 3 • Shelf FI-04 (South Wing)', 'https://covers.openlibrary.org/b/id/5654516-L.jpg', 'active', 4.83, 6, 71.9, 28, now() - interval '159 days'),
  ('The Scarlet Pimpernel', array['Emma Orczy'], '1974195384', '9781974195381', 'Nelson', 2016, 302, 'English', 'Fiction', 'Classic Literature', 'A SURGING, SEETHING, MURMURING CROWD of beings that are human only in name, for to the eye and ear they seem naught but savage creatures, animated by vile passions and by the lust of vengeance and of hate. The Scarlet Pimpernel by Emma Orczy (Nelson, 2016, 302 pages) is a celebrated work of Classic Literature exploring themes of scarlet, pimpernel, classic, literature. Widely read for its memorable storytelling and craft, this edition is curated for university readers and literature courses at ShelfHelp Library.', '1. Foundations of Classic Literature
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['scarlet', 'pimpernel', 'classic', 'literature', 'adventure'], 'standard', 220000, 'Floor 3 • Shelf FI-05 (South Wing)', 'https://covers.openlibrary.org/b/id/479102-L.jpg', 'active', 3.94, 116, 39.7, 53, now() - interval '161 days'),
  ('The Enchanted Castle', array['Edith Nesbit'], '197637779X', '9781976377792', 'tredition Verlag', 2016, 186, 'English', 'Fiction', 'Fiction', 'There were three of them-Jerry, Jimmy, and Kathleen. Of course, Jerry''s name was Gerald, and not Jeremiah, whatever you may think; and Jimmy''s name was James; and Kathleen was never called by her name at all, but Cathy, or Catty, or Puss Cat, when her brothers were pleased with her, and Scratch Cat when they were not pleased. The Enchanted Castle by Edith Nesbit (tredition Verlag, 2016, 186 pages) is a celebrated work of Fiction exploring themes of enchanted, castle, fiction, fantasy. Widely read for its memorable storytelling and craft, this edition is curated for university readers and literature courses at ShelfHelp Library.', '1. Foundations of Fiction
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['enchanted', 'castle', 'fiction', 'fantasy', 'magic'], 'standard', 145000, 'Floor 3 • Shelf FI-06 (South Wing)', 'https://covers.openlibrary.org/b/id/6644514-L.jpg', 'active', 3.93, 30, 40.7, 45, now() - interval '162 days'),
  ('A Suitable Boy', array['Vikram Seth'], '0948409126', '9780948409127', 'Harper-collins Publishers', 1993, 1408, 'English', 'Fiction', 'Fiction', '''You too will marry a boy I choose,'' said Mrs Rupa Mehra firmly to her younger daughter. A Suitable Boy by Vikram Seth (Harper-collins Publishers, 1993, 1408 pages) is a celebrated work of Fiction exploring themes of suitable, boy, fiction, india. Widely read for its memorable storytelling and craft, this edition is curated for university readers and literature courses at ShelfHelp Library.', '1. Foundations of Fiction
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['suitable', 'boy', 'fiction', 'india', 'history'], 'premium', 225000, 'Floor 3 • Shelf FI-07 (South Wing)', 'https://covers.openlibrary.org/b/id/911254-L.jpg', 'active', 4.43, 136, 67.3, 24, now() - interval '164 days'),
  ('Les Misérables', array['Victor Hugo'], '1561799696', '9781561799695', 'Thomas Y. Crowell & Co.', 2016, 520, 'English', 'Fiction', 'Poverty', 'In 1815 Monsieur Charles-Francois-Bienvenu Myriel was Bishop of Digne. Les Misérables by Victor Hugo (Thomas Y. Crowell & Co., 2016, 520 pages) is a celebrated work of Poverty exploring themes of les, misérables, poverty, fiction. Widely read for its memorable storytelling and craft, this edition is curated for university readers and literature courses at ShelfHelp Library.', '1. Foundations of Poverty
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['les', 'misérables', 'poverty', 'fiction', 'readers'], 'standard', 215000, 'Floor 3 • Shelf FI-08 (South Wing)', 'https://covers.openlibrary.org/b/id/12721865-L.jpg', 'active', 4.70, 24, 46.0, 67, now() - interval '166 days'),
  ('Thương nhớ Trà Long', array['Nguyễn Nhật Ánh'], '6041056901', '9786041056909', 'Nhà xuất bản Trẻ', 2014, 214, 'Vietnamese', 'Fiction', 'Văn học & Tiểu thuyết', 'Tác phẩm "Thương nhớ Trà Long" của Nguyễn Nhật Ánh (Nhà xuất bản Trẻ, 2014, 214 trang) mang đến câu chuyện giàu cảm xúc và chiều sâu nhân văn. Cuốn sách khắc họa tinh tế đời sống, ký ức và nội tâm nhân vật qua những chủ đề nổi bật như thường, nhé, trà, long, phù hợp cho bạn đọc yêu thích văn học tại Thư viện ShelfHelp.', '1. Tổng quan về Văn học & Tiểu thuyết
2. Nền tảng lý thuyết và phương pháp luận
3. Phân tích tình huống thực tế
4. Bài tập ứng dụng và tài liệu tham khảo', array['thường', 'nhé', 'trà', 'long', 'tiểu thuyết'], 'standard', 160000, 'Floor 3 • Shelf FI-09 (South Wing)', 'https://covers.openlibrary.org/b/id/15611186-L.jpg', 'active', 4.01, 36, 74.1, 33, now() - interval '168 days'),
  ('Mắt biếc', array['Nhật Ánh Nguyễn'], '6041005142', '9786041005143', 'Nhà xuất bản Trẻ', 2013, 234, 'Vietnamese', 'Fiction', 'Văn học & Tiểu thuyết', 'Tác phẩm "Mắt biếc" của Nhật Ánh Nguyễn (Nhà xuất bản Trẻ, 2013, 234 trang) mang đến câu chuyện giàu cảm xúc và chiều sâu nhân văn. Cuốn sách khắc họa tinh tế đời sống, ký ức và nội tâm nhân vật qua những chủ đề nổi bật như mắt, biếc, tiểu thuyết, văn học, phù hợp cho bạn đọc yêu thích văn học tại Thư viện ShelfHelp.', '1. Tổng quan về Văn học & Tiểu thuyết
2. Nền tảng lý thuyết và phương pháp luận
3. Phân tích tình huống thực tế
4. Bài tập ứng dụng và tài liệu tham khảo', array['mắt', 'biếc', 'tiểu thuyết', 'văn học', 'truyện ngắn'], 'standard', 230000, 'Floor 3 • Shelf FI-10 (South Wing)', 'https://covers.openlibrary.org/b/id/13258074-L.jpg', 'active', 4.50, 113, 73.7, 69, now() - interval '170 days'),
  ('Có hai con mèo ngồi bên cửa sổ', array['Nhật Ánh Nguyễn'], '6041015741', '9786041015746', 'Nhà xuất bản Trẻ', 2012, 208, 'Vietnamese', 'Fiction', 'Văn học & Tiểu thuyết', 'Tác phẩm "Có hai con mèo ngồi bên cửa sổ" của Nhật Ánh Nguyễn (Nhà xuất bản Trẻ, 2012, 208 trang) mang đến câu chuyện giàu cảm xúc và chiều sâu nhân văn. Cuốn sách khắc họa tinh tế đời sống, ký ức và nội tâm nhân vật qua những chủ đề nổi bật như hai, con, mèo, ngồi, phù hợp cho bạn đọc yêu thích văn học tại Thư viện ShelfHelp.', '1. Tổng quan về Văn học & Tiểu thuyết
2. Nền tảng lý thuyết và phương pháp luận
3. Phân tích tình huống thực tế
4. Bài tập ứng dụng và tài liệu tham khảo', array['hai', 'con', 'mèo', 'ngồi', 'bên'], 'standard', 115000, 'Floor 3 • Shelf FI-11 (South Wing)', 'https://covers.openlibrary.org/b/id/13436349-L.jpg', 'active', 4.86, 100, 81.5, 27, now() - interval '172 days'),
  ('Ngồi khóc trên cây', array['Nhật Ánh Nguyễn'], '6041021970', '9786041021976', 'Nhà xuất bản Trẻ', 2013, 341, 'Vietnamese', 'Fiction', 'Văn học & Tiểu thuyết', 'Tác phẩm "Ngồi khóc trên cây" của Nhật Ánh Nguyễn (Nhà xuất bản Trẻ, 2013, 341 trang) mang đến câu chuyện giàu cảm xúc và chiều sâu nhân văn. Cuốn sách khắc họa tinh tế đời sống, ký ức và nội tâm nhân vật qua những chủ đề nổi bật như ngồi, khóc, trên, cây, phù hợp cho bạn đọc yêu thích văn học tại Thư viện ShelfHelp.', '1. Tổng quan về Văn học & Tiểu thuyết
2. Nền tảng lý thuyết và phương pháp luận
3. Phân tích tình huống thực tế
4. Bài tập ứng dụng và tài liệu tham khảo', array['ngồi', 'khóc', 'trên', 'cây', 'man'], 'standard', 170000, 'Floor 3 • Shelf FI-12 (South Wing)', 'https://covers.openlibrary.org/b/id/12485840-L.jpg', 'active', 4.36, 19, 48.0, 20, now() - interval '174 days'),
  ('Phòng trọ ba người', array['Nhật Ánh Nguyễn'], '6041005282', '9786041005280', 'Nhà xuất bản Trẻ', 2012, 236, 'Vietnamese', 'Fiction', 'Văn học & Tiểu thuyết', 'Tác phẩm "Phòng trọ ba người" của Nhật Ánh Nguyễn (Nhà xuất bản Trẻ, 2012, 236 trang) mang đến câu chuyện giàu cảm xúc và chiều sâu nhân văn. Cuốn sách khắc họa tinh tế đời sống, ký ức và nội tâm nhân vật qua những chủ đề nổi bật như phòng, trọ, người, tiểu thuyết, phù hợp cho bạn đọc yêu thích văn học tại Thư viện ShelfHelp.', '1. Tổng quan về Văn học & Tiểu thuyết
2. Nền tảng lý thuyết và phương pháp luận
3. Phân tích tình huống thực tế
4. Bài tập ứng dụng và tài liệu tham khảo', array['phòng', 'trọ', 'người', 'tiểu thuyết', 'văn học'], 'standard', 75000, 'Floor 3 • Shelf FI-01 (South Wing)', 'https://covers.openlibrary.org/b/id/12758058-L.jpg', 'active', 3.87, 120, 58.7, 5, now() - interval '175 days'),
  ('Thiên thần nhỏ của tôi', array['Nhật Ánh Nguyễn'], '6041005398', '9786041005396', 'Nhà xuất bản Trẻ', 2013, 131, 'Vietnamese', 'Fiction', 'Văn học & Tiểu thuyết', 'Tác phẩm "Thiên thần nhỏ của tôi" của Nhật Ánh Nguyễn (Nhà xuất bản Trẻ, 2013, 131 trang) mang đến câu chuyện giàu cảm xúc và chiều sâu nhân văn. Cuốn sách khắc họa tinh tế đời sống, ký ức và nội tâm nhân vật qua những chủ đề nổi bật như thiên, thần, nhỏ, tôi, phù hợp cho bạn đọc yêu thích văn học tại Thư viện ShelfHelp.', '1. Tổng quan về Văn học & Tiểu thuyết
2. Nền tảng lý thuyết và phương pháp luận
3. Phân tích tình huống thực tế
4. Bài tập ứng dụng và tài liệu tham khảo', array['thiên', 'thần', 'nhỏ', 'tôi', 'vietnamese'], 'standard', 140000, 'Floor 3 • Shelf FI-02 (South Wing)', 'https://covers.openlibrary.org/b/id/14373117-L.jpg', 'draft', 4.39, 0, 0.0, 0, now() - interval '177 days'),
  ('Chúc một ngày tốt lành', array['Nhật Ánh Nguyễn'], '6041045896', '9786041045897', 'Nhà xuất bản Trẻ', 2014, 282, 'Vietnamese', 'Fiction', 'Văn học & Tiểu thuyết', 'Tác phẩm "Chúc một ngày tốt lành" của Nhật Ánh Nguyễn (Nhà xuất bản Trẻ, 2014, 282 trang) mang đến câu chuyện giàu cảm xúc và chiều sâu nhân văn. Cuốn sách khắc họa tinh tế đời sống, ký ức và nội tâm nhân vật qua những chủ đề nổi bật như chúc, ngày, tốt, lành, phù hợp cho bạn đọc yêu thích văn học tại Thư viện ShelfHelp.', '1. Tổng quan về Văn học & Tiểu thuyết
2. Nền tảng lý thuyết và phương pháp luận
3. Phân tích tình huống thực tế
4. Bài tập ứng dụng và tài liệu tham khảo', array['chúc', 'ngày', 'tốt', 'lành', 'young'], 'standard', 190000, 'Floor 3 • Shelf FI-03 (South Wing)', 'https://covers.openlibrary.org/b/id/15611170-L.jpg', 'active', 4.14, 79, 85.3, 77, now() - interval '179 days'),
  ('Những thiên đường mù', array['Dương, Thu Hương.', 'Thu Huong Duong'], '0140236201', '9780140236200', 'Morrow', 1988, 272, 'Vietnamese', 'Fiction', 'Văn học & Tiểu thuyết', 'Tác phẩm "Những thiên đường mù" của Dương, Thu Hương., Thu Huong Duong (Morrow, 1988, 272 trang) mang đến câu chuyện giàu cảm xúc và chiều sâu nhân văn. Cuốn sách khắc họa tinh tế đời sống, ký ức và nội tâm nhân vật qua những chủ đề nổi bật như thiên, đường, sino, vietnamese, phù hợp cho bạn đọc yêu thích văn học tại Thư viện ShelfHelp.', '1. Tổng quan về Văn học & Tiểu thuyết
2. Nền tảng lý thuyết và phương pháp luận
3. Phân tích tình huống thực tế
4. Bài tập ứng dụng và tài liệu tham khảo', array['thiên', 'đường', 'sino', 'vietnamese', 'conflict'], 'premium', 165000, 'Floor 3 • Shelf FI-04 (South Wing)', 'https://covers.openlibrary.org/b/id/8260736-L.jpg', 'active', 4.13, 85, 73.2, 49, now() - interval '181 days'),
  ('Truyện ngắn song ngữ', array['Đông Yên'], '1565914791', '9781565914797', 'KONG & PARK, Incorporated', 2011, 384, 'Vietnamese', 'Fiction', 'Văn học & Tiểu thuyết', 'Tác phẩm "Truyện ngắn song ngữ" của Đông Yên (KONG & PARK, Incorporated, 2011, 384 trang) mang đến câu chuyện giàu cảm xúc và chiều sâu nhân văn. Cuốn sách khắc họa tinh tế đời sống, ký ức và nội tâm nhân vật qua những chủ đề nổi bật như truyện, ngắn, song, ngữ, phù hợp cho bạn đọc yêu thích văn học tại Thư viện ShelfHelp.', '1. Tổng quan về Văn học & Tiểu thuyết
2. Nền tảng lý thuyết và phương pháp luận
3. Phân tích tình huống thực tế
4. Bài tập ứng dụng và tài liệu tham khảo', array['truyện', 'ngắn', 'song', 'ngữ', 'korea'], 'standard', 90000, 'Floor 3 • Shelf FI-05 (South Wing)', 'https://covers.openlibrary.org/b/id/12449031-L.jpg', 'active', 3.91, 119, 63.9, 46, now() - interval '183 days'),
  ('Trảng đất trống', array['Robert Dugoni'], '6046491703', '9786046491705', 'Thanh Niên', 2016, 431, 'Vietnamese', 'Fiction', 'Văn học & Tiểu thuyết', 'Tác phẩm "Trảng đất trống" của Robert Dugoni (Thanh Niên, 2016, 431 trang) mang đến câu chuyện giàu cảm xúc và chiều sâu nhân văn. Cuốn sách khắc họa tinh tế đời sống, ký ức và nội tâm nhân vật qua những chủ đề nổi bật như trảng, đất, cold, cases, phù hợp cho bạn đọc yêu thích văn học tại Thư viện ShelfHelp.', '1. Tổng quan về Văn học & Tiểu thuyết
2. Nền tảng lý thuyết và phương pháp luận
3. Phân tích tình huống thực tế
4. Bài tập ứng dụng và tài liệu tham khảo', array['trảng', 'đất', 'cold', 'cases', 'criminal'], 'standard', 225000, 'Floor 3 • Shelf FI-06 (South Wing)', 'https://covers.openlibrary.org/b/id/12569972-L.jpg', 'active', 3.89, 56, 48.1, 11, now() - interval '185 days'),
  ('Biology', array['Sylvia S. Mader'], '0697218325', '9780697218322', 'Wm. C. Brown Pub.', 1985, 809, 'English', 'Natural Sciences', 'Biology', 'From bacteria to bats, toadstools to trees, whippoorwills to whales-the diversity of the living world boggles the mind. Biology by Sylvia S. Mader (Wm. C. Brown Pub., 1985, 809 pages) provides a structured, practical exploration of Biology covering biology, study, teaching, higher. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Biology
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['biology', 'study', 'teaching', 'higher', 'textbooks'], 'premium', 295000, 'Floor 2 • Shelf NS-01 (East Wing)', 'https://covers.openlibrary.org/b/id/14616484-L.jpg', 'active', 4.90, 110, 45.0, 48, now() - interval '187 days'),
  ('Introductory Plant Biology', array['Kingsley R. Stern'], '0697137953', '9780697137951', 'McGraw-Hill Companies', 1979, 620, 'English', 'Natural Sciences', 'Botany', 'While in high school in southern Africa, I was once invited to a friend''s farm during the spring break. Introductory Plant Biology by Kingsley R. Stern (McGraw-Hill Companies, 1979, 620 pages) provides a structured, practical exploration of Botany covering introductory, plant, biology, botany. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Botany
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['introductory', 'plant', 'biology', 'botany', 'botanique'], 'standard', 195000, 'Floor 2 • Shelf NS-02 (East Wing)', 'https://covers.openlibrary.org/b/id/3862240-L.jpg', 'active', 4.78, 167, 70.6, 39, now() - interval '188 days'),
  ('Why Evolution Is True', array['Jerry A. Coyne'], '1440685851', '9781440685859', 'Prószyński i S-ka', 2009, 320, 'English', 'Natural Sciences', 'Science', 'If anything is true about nature, it is that plants and animals seem intricately and almost perfectly designed for living their lives. Why Evolution Is True by Jerry A. Coyne (Prószyński i S-ka, 2009, 320 pages) provides a structured, practical exploration of Science covering why, evolution, true, science. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Science
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['why', 'evolution', 'true', 'science', 'biology'], 'standard', 215000, 'Floor 2 • Shelf NS-03 (East Wing)', 'https://covers.openlibrary.org/b/id/5549166-L.jpg', 'active', 4.37, 79, 64.7, 78, now() - interval '190 days'),
  ('The Singularity Is Near', array['Ray Kurzweil'], '0143037889', '9780143037880', 'Penguin (Non-Classics)', 2005, 652, 'English', 'Natural Sciences', 'Brain', 'I am not sure when I first became aware of the Singularity. The Singularity Is Near by Ray Kurzweil (Penguin (Non-Classics), 2005, 652 pages) provides a structured, practical exploration of Brain covering singularity, near, brain, evolution. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Brain
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['singularity', 'near', 'brain', 'evolution', 'genetics'], 'standard', 240000, 'Floor 2 • Shelf NS-04 (East Wing)', 'https://covers.openlibrary.org/b/id/400518-L.jpg', 'active', 3.79, 109, 41.3, 59, now() - interval '192 days'),
  ('The Blind Watchmaker', array['Richard Dawkins'], '0140291229', '9780140291223', 'Contact', 1986, 368, 'English', 'Natural Sciences', 'Natural selection', 'We animals are the most complicated things in the known universe. The Blind Watchmaker by Richard Dawkins (Contact, 1986, 368 pages) provides a structured, practical exploration of Natural selection covering blind, watchmaker, natural, selection. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Natural selection
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['blind', 'watchmaker', 'natural', 'selection', 'evolution'], 'premium', 155000, 'Floor 2 • Shelf NS-05 (East Wing)', 'https://covers.openlibrary.org/b/id/95763-L.jpg', 'active', 3.75, 112, 60.7, 24, now() - interval '194 days'),
  ('Biology for Dummies', array['Donna Rae Siegfried', 'Jan Hendrik Schneider'], '3527703861', '9783527703869', 'wiley', 2001, 366, 'English', 'Natural Sciences', 'Biology', 'Like all chapters in this book, it really doesn''t matter when you read through this one. Biology for Dummies by Donna Rae Siegfried, Jan Hendrik Schneider (wiley, 2001, 366 pages) provides a structured, practical exploration of Biology covering biology, dummies, ecology, chemistry. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Biology
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['biology', 'dummies', 'ecology', 'chemistry', 'nature'], 'standard', 230000, 'Floor 2 • Shelf NS-06 (East Wing)', 'https://covers.openlibrary.org/b/id/521829-L.jpg', 'active', 4.35, 113, 84.0, 42, now() - interval '196 days'),
  ('Darwin''s Dangerous Idea', array['Daniel C. Dennett'], '014016734X', '9780140167344', 'Penguin Books, Limited', 1995, 592, 'English', 'Natural Sciences', 'Philosophy', 'We used to sing a lot when I was a child, around the campfire at summer camp, at school and Sunday school, or gathered around the piano at home. Darwin''s Dangerous Idea by Daniel C. Dennett (Penguin Books, Limited, 1995, 592 pages) provides a structured, practical exploration of Philosophy covering darwin, dangerous, idea, philosophy. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Philosophy
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['darwin', 'dangerous', 'idea', 'philosophy', 'evolution'], 'premium', 175000, 'Floor 2 • Shelf NS-07 (East Wing)', 'https://covers.openlibrary.org/b/id/3889800-L.jpg', 'active', 4.58, 36, 42.5, 29, now() - interval '198 days'),
  ('Metapopulation Biology', array['Ilkka Hanski', 'Michael E. Gilpin'], '012323445X', '9780123234452', 'Academic Press', 1996, 512, 'English', 'Natural Sciences', 'Population biology', 'At no period in the history of ecology has the spatial structure of populations and communities been entirely ignored, but the role that space plays in forming ecological patterns and in molding processes has been viewed very differently in different times (McIntosh, 1991). Metapopulation Biology by Ilkka Hanski, Michael E. Gilpin (Academic Press, 1996, 512 pages) provides a structured, practical exploration of Population biology covering metapopulation, biology, population, ecology. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Population biology
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['metapopulation', 'biology', 'population', 'ecology', 'chemistry'], 'premium', 210000, 'Floor 2 • Shelf NS-08 (East Wing)', 'https://covers.openlibrary.org/b/id/4954345-L.jpg', 'active', 4.69, 140, 29.9, 58, now() - interval '199 days'),
  ('Darwin''s Radio', array['Greg Bear'], '0002259583', '9780002259583', 'Sterling Publishing Co., Inc.', 1999, 440, 'English', 'Natural Sciences', 'Fiction', 'The flat afternoon sky spread over the black and gray mountains like a stage backdrop, the color of a dog''s pale crazy eye. Darwin''s Radio by Greg Bear (Sterling Publishing Co., Inc., 1999, 440 pages) provides a structured, practical exploration of Fiction covering darwin, radio, fiction, women. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Fiction
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['darwin', 'radio', 'fiction', 'women', 'molecular'], 'premium', 300000, 'Floor 2 • Shelf NS-09 (East Wing)', 'https://covers.openlibrary.org/b/id/210914-L.jpg', 'active', 3.93, 11, 69.1, 15, now() - interval '201 days'),
  ('Evolution in Four Dimensions', array['Eva Jablonka', 'Marion J. Lamb'], '1306550459', '9781306550451', 'MIT Press', 2005, 576, 'English', 'Natural Sciences', 'Evolution', 'The content and format of this book are a little unusual, so we want to begin by explaining what it is about and how it is organized. Evolution in Four Dimensions by Eva Jablonka, Marion J. Lamb (MIT Press, 2005, 576 pages) provides a structured, practical exploration of Evolution covering evolution, four, dimensions, molecular. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Evolution
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['evolution', 'four', 'dimensions', 'molecular', 'biology'], 'standard', 340000, 'Floor 2 • Shelf NS-10 (East Wing)', 'https://covers.openlibrary.org/b/id/151824-L.jpg', 'active', 4.41, 143, 80.3, 39, now() - interval '203 days'),
  ('Evolution''s Rainbow', array['Joan Roughgarden'], '0520944038', '9780520944039', 'University of California Press', 2004, 474, 'English', 'Natural Sciences', 'Seksualiteit', 'All species have genetic diversity-their biological rainbow. Evolution''s Rainbow by Joan Roughgarden (University of California Press, 2004, 474 pages) provides a structured, practical exploration of Seksualiteit covering evolution, rainbow, seksualiteit, biodiversity. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Seksualiteit
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['evolution', 'rainbow', 'seksualiteit', 'biodiversity', 'social'], 'premium', 185000, 'Floor 2 • Shelf NS-11 (East Wing)', 'https://covers.openlibrary.org/b/id/327890-L.jpg', 'active', 4.17, 43, 70.4, 74, now() - interval '205 days'),
  ('From DNA to Diversity', array['Sean B. Carroll', 'Jennifer K. Grenier', 'Scott D. Weatherbee'], '1444309218', '9781444309218', 'Tandem Library', 2001, 272, 'English', 'Natural Sciences', 'Biodiversity', 'The central focus of this books is to identify the genetic mechanisms underlying the evolution of animal design. From DNA to Diversity by Sean B. Carroll, Jennifer K. Grenier, Scott D. Weatherbee (Tandem Library, 2001, 272 pages) provides a structured, practical exploration of Biodiversity covering dna, diversity, biodiversity, evolutionary. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Biodiversity
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['dna', 'diversity', 'biodiversity', 'evolutionary', 'genetics'], 'standard', 140000, 'Floor 2 • Shelf NS-12 (East Wing)', 'https://covers.openlibrary.org/b/id/8120717-L.jpg', 'active', 4.72, 131, 41.1, 56, now() - interval '207 days'),
  ('Population Genetics, Molecular Evolution, and the Neutral Theory', array['Motoo Kimura'], '0226435636', '9780226435633', 'University of Chicago Press', 1994, 704, 'English', 'Natural Sciences', 'Population genetics', 'In the early days when Kimura started to work at the National Institute of Genetics, he presented his preliminary results in the annual report of the Institute. Population Genetics, Molecular Evolution, and the Neutral Theory by Motoo Kimura (University of Chicago Press, 1994, 704 pages) provides a structured, practical exploration of Population genetics covering population, genetics, molecular, evolution. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Population genetics
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['population', 'genetics', 'molecular', 'evolution', 'neutral'], 'standard', 245000, 'Floor 2 • Shelf NS-01 (East Wing)', 'https://covers.openlibrary.org/b/id/4996478-L.jpg', 'active', 4.78, 170, 30.3, 35, now() - interval '209 days'),
  ('Genesis', array['Jan Sapp'], '0198035500', '9780198035503', 'Oxford University Press', 2002, 384, 'English', 'Natural Sciences', 'Biology', 'THERE ARE FEW GENERALIZATIONS in biology and few universal theories. Genesis by Jan Sapp (Oxford University Press, 2002, 384 pages) provides a structured, practical exploration of Biology covering genesis, biology, genetics, evolution. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Biology
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['genesis', 'biology', 'genetics', 'evolution', 'history'], 'standard', 145000, 'Floor 2 • Shelf NS-02 (East Wing)', 'https://covers.openlibrary.org/b/id/126005-L.jpg', 'active', 3.97, 54, 46.1, 65, now() - interval '211 days'),
  ('The Symbiotic Planet', array['Lynn Margulis'], '0465072720', '9780465072729', 'Basic Books', 1996, 147, 'English', 'Natural Sciences', 'Symbiogenesis', 'Symbiosis, the system in which members of different species live in physical contact, strikes us as an arcane concept and a specialized biological term. The Symbiotic Planet by Lynn Margulis (Basic Books, 1996, 147 pages) provides a structured, practical exploration of Symbiogenesis covering symbiotic, planet, symbiogenesis, evolution. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Symbiogenesis
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['symbiotic', 'planet', 'symbiogenesis', 'evolution', 'biology'], 'standard', 265000, 'Floor 2 • Shelf NS-03 (East Wing)', 'https://covers.openlibrary.org/b/id/299096-L.jpg', 'active', 4.50, 44, 52.9, 26, now() - interval '212 days'),
  ('Our Green and Living World', array['Edward S. Ayensu', 'Vernon H. Heywood', 'Grenville L. Lucas'], '0895990164', '9780895990167', 'Smithsonian Institution', 1984, 255, 'English', 'Natural Sciences', 'Ecology', 'ONLY ABOUT FIFTEEN SPECIES-THE STAPLE crops-stand between mankind and starvation. Our Green and Living World by Edward S. Ayensu, Vernon H. Heywood, Grenville L. Lucas (Smithsonian Institution, 1984, 255 pages) provides a structured, practical exploration of Ecology covering our, green, living, world. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Ecology
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['our', 'green', 'living', 'world', 'ecology'], 'standard', 210000, 'Floor 2 • Shelf NS-04 (East Wing)', 'https://covers.openlibrary.org/b/id/4767400-L.jpg', 'active', 4.89, 56, 63.7, 70, now() - interval '214 days'),
  ('Campbell Biology', array['Lisa A. Urry', 'Michael L. Cain', 'Steven A. Wasserman'], '0135188741', '9780135188743', 'Pearson Education, Limited', 2015, 1488, 'English', 'Natural Sciences', 'Biology', 'Campbell Biology by Lisa A. Urry, Michael L. Cain, Steven A. Wasserman (Pearson Education, Limited, 2015, 1488 pages) provides a structured, practical exploration of Biology covering campbell, biology, biologie, ecology. Complete with worked examples, conceptual frameworks, and study material, it is curated for university students and researchers at ShelfHelp Library.', '1. Foundations of Biology
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['campbell', 'biology', 'biologie', 'ecology', 'chemistry'], 'standard', 195000, 'Floor 2 • Shelf NS-05 (East Wing)', 'https://covers.openlibrary.org/b/id/14421251-L.jpg', 'active', 3.78, 125, 80.2, 57, now() - interval '216 days'),
  ('Thinking with Type', array['Ellen Lupton'], '1616890223', '9781616890223', 'King Publishing, Laurence', 2004, 200, 'English', 'Arts', 'Type and type-founding', 'THIS IS NOT A BOOK ABOUT FONTS. Thinking with Type by Ellen Lupton (King Publishing, Laurence, 2004, 200 pages) examines visual principles, craft, and historical context in Type and type-founding. Covering thinking, type, founding, graphic, it serves as an essential reference for design, architecture, and fine arts students at ShelfHelp Library.', '1. Foundations of Type and type-founding
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['thinking', 'type', 'founding', 'graphic', 'design'], 'standard', 300000, 'Floor 3 • Shelf AR-01 (West Wing)', 'https://covers.openlibrary.org/b/id/812786-L.jpg', 'active', 4.18, 166, 74.1, 22, now() - interval '218 days'),
  ('Letters from the Avant-Garde', array['Ellen Lupton', 'Elaine Lustig Cohen'], '1568980841', '9781568980843', 'Princeton Architectural Press', 1996, 96, 'English', 'Arts', '20th century', 'The diagram at right indicates scene of the links connecting avant-garde movements in the early twentieth century. Letters from the Avant-Garde by Ellen Lupton, Elaine Lustig Cohen (Princeton Architectural Press, 1996, 96 pages) examines visual principles, craft, and historical context in 20th century. Covering letters, avant, garde, 20th, it serves as an essential reference for design, architecture, and fine arts students at ShelfHelp Library.', '1. Foundations of 20th century
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['letters', 'avant', 'garde', '20th', 'century'], 'standard', 135000, 'Floor 3 • Shelf AR-02 (West Wing)', 'https://covers.openlibrary.org/b/id/812514-L.jpg', 'active', 4.70, 34, 29.2, 42, now() - interval '220 days'),
  ('AIGA Professional Practices in Graphic Design', array['Tad Crawford', 'AIGA'], '1880559897', '9781880559895', 'Co-published with the American Institute of Graphic Arts', 1998, 316, 'English', 'Arts', 'Graphic design (Typography)', 'For nearly ten years, I have been trying to identify and isolate the secret ingredients in successful designer-client relationships. AIGA Professional Practices in Graphic Design by Tad Crawford, AIGA (Co-published with the American Institute of Graphic Arts, 1998, 316 pages) examines visual principles, craft, and historical context in Graphic design (Typography). Covering aiga, professional, practices, graphic, it serves as an essential reference for design, architecture, and fine arts students at ShelfHelp Library.', '1. Foundations of Graphic design (Typography)
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['aiga', 'professional', 'practices', 'graphic', 'design'], 'premium', 280000, 'Floor 3 • Shelf AR-03 (West Wing)', 'https://covers.openlibrary.org/b/id/926811-L.jpg', 'draft', 3.96, 0, 0.0, 0, now() - interval '222 days'),
  ('Typotecture', array['Andres Janser', 'Felix Studinka'], '3907078896', '9783907078891', 'Lars Müller Publishers', 2002, 64, 'English', 'Arts', 'Graphic design (Typography)', 'Pour une véritable opposition Pour le progrès social Pour la défense des travailleurs Typotecture by Andres Janser, Felix Studinka (Lars Müller Publishers, 2002, 64 pages) examines visual principles, craft, and historical context in Graphic design (Typography). Covering typotecture, graphic, design, typography, it serves as an essential reference for design, architecture, and fine arts students at ShelfHelp Library.', '1. Foundations of Graphic design (Typography)
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['typotecture', 'graphic', 'design', 'typography', 'architecture'], 'premium', 135000, 'Floor 3 • Shelf AR-04 (West Wing)', 'https://covers.openlibrary.org/b/id/2256663-L.jpg', 'active', 4.63, 34, 56.0, 54, now() - interval '224 days'),
  ('Modern Typography', array['Robin Kinross'], '0907259057', '9780907259053', 'Hyphen', 1994, 208, 'English', 'Arts', 'Graphic design (Typography)', 'Modern typography? If the printing process was one of the main facilitators in the development of the modern world, then the phrase ''modern typography'' may be unnecessary duplication of sense. Modern Typography by Robin Kinross (Hyphen, 1994, 208 pages) examines visual principles, craft, and historical context in Graphic design (Typography). Covering typography, graphic, design, history, it serves as an essential reference for design, architecture, and fine arts students at ShelfHelp Library.', '1. Foundations of Graphic design (Typography)
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['typography', 'graphic', 'design', 'history', 'printing'], 'standard', 285000, 'Floor 3 • Shelf AR-05 (West Wing)', 'https://covers.openlibrary.org/b/id/701901-L.jpg', 'active', 4.43, 120, 85.8, 76, now() - interval '225 days'),
  ('Grid Systems', array['Kimberly Elam'], '1568984650', '9781568984650', 'Princeton Architectural Press', 2004, 116, 'English', 'Arts', 'Type and type-founding', 'A three-column by three-row structure is the format for exploring texture and composition. Grid Systems by Kimberly Elam (Princeton Architectural Press, 2004, 116 pages) examines visual principles, craft, and historical context in Type and type-founding. Covering grid, systems, type, founding, it serves as an essential reference for design, architecture, and fine arts students at ShelfHelp Library.', '1. Foundations of Type and type-founding
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['grid', 'systems', 'type', 'founding', 'graphic'], 'premium', 275000, 'Floor 3 • Shelf AR-06 (West Wing)', 'https://covers.openlibrary.org/b/id/812798-L.jpg', 'active', 4.15, 22, 63.3, 78, now() - interval '227 days'),
  ('LA''s Early Moderns', array['Victoria Dailey', 'Natalie Shivers', 'Michael Dawson'], '1890449164', '9781890449162', 'Balcony Press', 2003, 325, 'English', 'Arts', 'Architecture', 'I have been involved with and thinking about the art of Southern California created World War II for some twenty years, and it has often been a lonely pursuit. LA''s Early Moderns by Victoria Dailey, Natalie Shivers, Michael Dawson (Balcony Press, 2003, 325 pages) examines visual principles, craft, and historical context in Architecture. Covering early, moderns, architecture, art, it serves as an essential reference for design, architecture, and fine arts students at ShelfHelp Library.', '1. Foundations of Architecture
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['early', 'moderns', 'architecture', 'art', 'photography'], 'standard', 120000, 'Floor 3 • Shelf AR-07 (West Wing)', 'https://covers.openlibrary.org/b/id/938654-L.jpg', 'active', 4.12, 142, 84.6, 37, now() - interval '229 days'),
  ('Robert Motherwell', array['Motherwell, Robert.', 'Dore Ashton', 'Robert Buck'], '0810923955', '9780810923959', 'Museo Dolores Olmedo', 1962, 304, 'English', 'Arts', 'Exhibitions', 'The work of Robert Motherwell contains, first of all, in spite of its clear connections with European culture, something very American. Robert Motherwell by Motherwell, Robert., Dore Ashton, Robert Buck (Museo Dolores Olmedo, 1962, 304 pages) examines visual principles, craft, and historical context in Exhibitions. Covering robert, motherwell, exhibitions, painters, it serves as an essential reference for design, architecture, and fine arts students at ShelfHelp Library.', '1. Foundations of Exhibitions
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['robert', 'motherwell', 'exhibitions', 'painters', 'catalogs'], 'standard', 160000, 'Floor 3 • Shelf AR-08 (West Wing)', 'https://covers.openlibrary.org/b/id/1656261-L.jpg', 'active', 4.15, 62, 34.9, 13, now() - interval '231 days'),
  ('The Elements of Graphic Design', array['Alex W. White', 'Alex White'], '1581157800', '9781581157802', 'Echo Point Books & Media, LLC.', 2002, 224, 'English', 'Arts', 'Type and type-founding', 'The Elements of Graphic Design by Alex W. White, Alex White (Echo Point Books & Media, LLC., 2002, 224 pages) examines visual principles, craft, and historical context in Type and type-founding. Covering elements, graphic, design, type, it serves as an essential reference for design, architecture, and fine arts students at ShelfHelp Library.', '1. Foundations of Type and type-founding
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['elements', 'graphic', 'design', 'type', 'founding'], 'standard', 175000, 'Floor 3 • Shelf AR-09 (West Wing)', 'https://covers.openlibrary.org/b/id/7134332-L.jpg', 'active', 4.03, 81, 56.0, 56, now() - interval '233 days'),
  ('Graphic Design Rules', array['Sean Adams', 'Peter Dawson', 'John Foster'], '1616899239', '9781616899233', 'Princeton Architectural Press', 2012, 384, 'English', 'Arts', 'Graphic arts', 'Graphic Design Rules by Sean Adams, Peter Dawson, John Foster (Princeton Architectural Press, 2012, 384 pages) examines visual principles, craft, and historical context in Graphic arts. Covering graphic, design, rules, arts, it serves as an essential reference for design, architecture, and fine arts students at ShelfHelp Library.', '1. Foundations of Graphic arts
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['graphic', 'design', 'rules', 'arts', 'services'], 'premium', 305000, 'Floor 3 • Shelf AR-10 (West Wing)', 'https://covers.openlibrary.org/b/id/13840854-L.jpg', 'active', 4.90, 94, 58.2, 37, now() - interval '235 days'),
  ('Graphic Designer''s Production Handbook', array['Sanders, Norman', 'Norman Sanders', 'William Bevington'], '0803858965', '9780803858961', 'Hastings House Pub', 1982, 195, 'English', 'Arts', 'Handbooks, manuals', 'Graphic Designer''s Production Handbook by Sanders, Norman, Norman Sanders, William Bevington (Hastings House Pub, 1982, 195 pages) examines visual principles, craft, and historical context in Handbooks, manuals. Covering graphic, designer, production, handbooks, it serves as an essential reference for design, architecture, and fine arts students at ShelfHelp Library.', '1. Foundations of Handbooks, manuals
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['graphic', 'designer', 'production', 'handbooks', 'manuals'], 'standard', 280000, 'Floor 3 • Shelf AR-11 (West Wing)', 'https://covers.openlibrary.org/b/id/4689191-L.jpg', 'active', 3.84, 148, 44.9, 31, now() - interval '236 days'),
  ('Graphic Design 20th Century', array['Alston W. Purvis'], '9063690517', '9789063690519', 'Princeton Architectural Press', 2003, 478, 'English', 'Arts', 'History', 'Graphic Design 20th Century by Alston W. Purvis (Princeton Architectural Press, 2003, 478 pages) examines visual principles, craft, and historical context in History. Covering graphic, design, 20th, century, it serves as an essential reference for design, architecture, and fine arts students at ShelfHelp Library.', '1. Foundations of History
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['graphic', 'design', '20th', 'century', 'history'], 'premium', 205000, 'Floor 3 • Shelf AR-12 (West Wing)', 'https://covers.openlibrary.org/b/id/812765-L.jpg', 'active', 4.64, 39, 74.8, 63, now() - interval '238 days'),
  ('Typography Sketchbooks', array['Steven Heller'], '1616890428', '9781616890421', 'Princeton Architectural Press', 2011, 304, 'English', 'Arts', 'Type and type-founding', 'Typography Sketchbooks by Steven Heller (Princeton Architectural Press, 2011, 304 pages) examines visual principles, craft, and historical context in Type and type-founding. Covering typography, sketchbooks, type, founding, it serves as an essential reference for design, architecture, and fine arts students at ShelfHelp Library.', '1. Foundations of Type and type-founding
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['typography', 'sketchbooks', 'type', 'founding', 'graphic'], 'standard', 195000, 'Floor 3 • Shelf AR-01 (West Wing)', 'https://covers.openlibrary.org/b/id/6941035-L.jpg', 'active', 4.65, 145, 43.2, 38, now() - interval '240 days'),
  ('Web Typography', array['Viviana Cordova'], '1475259883', '9781475259889', 'CreateSpace Independent Publishing Platform', 2011, 219, 'English', 'Arts', 'Graphic design (Typography)', 'Web Typography by Viviana Cordova (CreateSpace Independent Publishing Platform, 2011, 219 pages) examines visual principles, craft, and historical context in Graphic design (Typography). Covering web, typography, graphic, design, it serves as an essential reference for design, architecture, and fine arts students at ShelfHelp Library.', '1. Foundations of Graphic design (Typography)
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['web', 'typography', 'graphic', 'design', 'arts'], 'standard', 255000, 'Floor 3 • Shelf AR-02 (West Wing)', 'https://covers.openlibrary.org/b/id/15695963-L.jpg', 'active', 4.08, 19, 33.0, 72, now() - interval '242 days'),
  ('Typeface', array['Tamye Riggs'], '1568988109', '9781568988108', 'Princeton Architectural Press', 2009, 304, 'English', 'Arts', 'Type and type-founding', 'Typeface by Tamye Riggs (Princeton Architectural Press, 2009, 304 pages) examines visual principles, craft, and historical context in Type and type-founding. Covering typeface, type, founding, specimens, it serves as an essential reference for design, architecture, and fine arts students at ShelfHelp Library.', '1. Foundations of Type and type-founding
2. Core Principles and Frameworks
3. Applied Case Studies
4. Practice Problems and Further Reading', array['typeface', 'type', 'founding', 'specimens', 'architecture'], 'standard', 305000, 'Floor 3 • Shelf AR-03 (West Wing)', 'https://covers.openlibrary.org/b/id/6377812-L.jpg', 'active', 3.87, 50, 73.1, 66, now() - interval '244 days'),
  ('Hiểu về trái tim', array['Minh Niệm'], '6045855280', '9786045855287', 'First News - Tri Viet', 2010, 479, 'Vietnamese', 'Arts', 'Kiến trúc & Nghệ thuật', '"Hiểu về trái tim" do Minh Niệm biên soạn (First News - Tri Viet, 2010, 479 trang) giới thiệu hệ thống tư liệu, hình khối và giá trị thẩm mỹ trong lĩnh vực Kiến trúc & Nghệ thuật. Nội dung tập trung phân tích các chủ đề cốt lõi như hiểu, trái, tim, conduct, hữu ích cho sinh viên thiết kế, kiến trúc và bạn đọc yêu nghệ thuật.', '1. Tổng quan về Kiến trúc & Nghệ thuật
2. Nền tảng lý thuyết và phương pháp luận
3. Phân tích tình huống thực tế
4. Bài tập ứng dụng và tài liệu tham khảo', array['hiểu', 'trái', 'tim', 'conduct', 'life'], 'standard', 150000, 'Floor 3 • Shelf AR-04 (West Wing)', 'https://covers.openlibrary.org/b/id/14237928-L.jpg', 'active', 4.15, 58, 66.0, 30, now() - interval '246 days'),
  ('Hành trình chữ nghĩa', array['Nhật Tiến'], '0985258519', '9780985258511', 'Huyền Trân', 2012, 249, 'Vietnamese', 'Arts', 'Kiến trúc & Nghệ thuật', '"Hành trình chữ nghĩa" do Nhật Tiến biên soạn (Huyền Trân, 2012, 249 trang) giới thiệu hệ thống tư liệu, hình khối và giá trị thẩm mỹ trong lĩnh vực Kiến trúc & Nghệ thuật. Nội dung tập trung phân tích các chủ đề cốt lõi như hành, chữ, nghĩa, interviews, hữu ích cho sinh viên thiết kế, kiến trúc và bạn đọc yêu nghệ thuật.', '1. Tổng quan về Kiến trúc & Nghệ thuật
2. Nền tảng lý thuyết và phương pháp luận
3. Phân tích tình huống thực tế
4. Bài tập ứng dụng và tài liệu tham khảo', array['hành', 'chữ', 'nghĩa', 'interviews', 'history'], 'standard', 105000, 'Floor 3 • Shelf AR-05 (West Wing)', 'https://covers.openlibrary.org/b/id/13093199-L.jpg', 'active', 4.48, 40, 57.7, 44, now() - interval '248 days')
on conflict (isbn13) where isbn13 is not null do nothing;

-- Real Open Library covers for the 6 English fixture books (metadata untouched)
update public.books set cover_path = 'https://covers.openlibrary.org/b/isbn/9780132350884-L.jpg' where isbn13 = '9780132350884' and cover_path is null;
update public.books set cover_path = 'https://covers.openlibrary.org/b/isbn/9780465050659-L.jpg' where isbn13 = '9780465050659' and cover_path is null;
update public.books set cover_path = 'https://covers.openlibrary.org/b/isbn/9780735211292-L.jpg' where isbn13 = '9780735211292' and cover_path is null;
update public.books set cover_path = 'https://covers.openlibrary.org/b/isbn/9780441172719-L.jpg' where isbn13 = '9780441172719' and cover_path is null;
update public.books set cover_path = 'https://covers.openlibrary.org/b/isbn/9780553380163-L.jpg' where isbn13 = '9780553380163' and cover_path is null;
update public.books set cover_path = 'https://covers.openlibrary.org/b/isbn/9780262046305-L.jpg' where isbn13 = '9780262046305' and cover_path is null;

-- Physical copies (batch receipts -> Admin History: Batch receipts)
do $$
begin
  perform set_config('app.inventory_actor', '22222222-2222-2222-2222-222222222222', true);
  perform set_config('app.inventory_type', 'batch_receipt', true);
  perform set_config('app.inventory_reason', 'Initial catalog batch receipt (SCRUM-81)', true);
  insert into public.copies (book_id, barcode, status, shelf_location, condition, source_type, held_for_type, held_until)
  select b.id, v.barcode, v.status, v.shelf_location, v.condition, v.source_type, v.held_for_type,
         case when v.held_hours is not null then now() + make_interval(hours => v.held_hours) else null end
  from (values
    ('9780071127790', 'BK-20001', 'available', 'Floor 2 • Shelf CS-01 (West Wing)', 'fair', 'batch', null::text, null::int),
    ('9780071127790', 'BK-20002', 'available', 'Floor 2 • Shelf CS-01 (West Wing)', 'fair', 'batch', null::text, null::int),
    ('9780071127790', 'BK-20003', 'available', 'Floor 2 • Shelf CS-01 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9787115156174', 'BK-20005', 'available', 'Floor 2 • Shelf CS-02 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9787115156174', 'BK-20007', 'available', 'Floor 2 • Shelf CS-02 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9780120121403', 'BK-20008', 'available', 'Floor 2 • Shelf CS-03 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9780120121403', 'BK-20009', 'available', 'Floor 2 • Shelf CS-03 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9780070664371', 'BK-20010', 'available', 'Floor 2 • Shelf CS-04 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9780070664371', 'BK-20011', 'available', 'Floor 2 • Shelf CS-04 (West Wing)', 'fair', 'batch', null::text, null::int),
    ('9780070664371', 'BK-20013', 'available', 'Floor 2 • Shelf CS-04 (West Wing)', 'fair', 'batch', null::text, null::int),
    ('9781482283198', 'BK-20016', 'available', 'Floor 2 • Shelf CS-06 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9781482283198', 'BK-20017', 'available', 'Floor 2 • Shelf CS-06 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9781482283198', 'BK-20018', 'available', 'Floor 2 • Shelf CS-06 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9780136290490', 'BK-20019', 'available', 'Floor 2 • Shelf CS-07 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9780125184069', 'BK-20022', 'available', 'Floor 2 • Shelf CS-08 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9789810207762', 'BK-20024', 'available', 'Floor 2 • Shelf CS-09 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9789810207762', 'BK-20025', 'available', 'Floor 2 • Shelf CS-09 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9780470843185', 'BK-20027', 'available', 'Floor 2 • Shelf CS-10 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9780470843185', 'BK-20028', 'available', 'Floor 2 • Shelf CS-10 (West Wing)', 'fair', 'batch', null::text, null::int),
    ('9780470843185', 'BK-20030', 'borrowed', 'Floor 2 • Shelf CS-10 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9780429122750', 'BK-20034', 'borrowed', 'Floor 2 • Shelf CS-12 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9780534949747', 'BK-20036', 'available', 'Floor 2 • Shelf CS-01 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9780534949747', 'BK-20037', 'available', 'Floor 2 • Shelf CS-01 (West Wing)', 'fair', 'batch', null::text, null::int),
    ('9780534949747', 'BK-20039', 'held', 'Floor 2 • Shelf CS-01 (West Wing)', 'good', 'batch', 'reservation', 36::int),
    ('9780471644521', 'BK-20040', 'borrowed', 'Floor 2 • Shelf CS-02 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9781118051078', 'BK-20047', 'available', 'Floor 2 • Shelf CS-04 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9780132404167', 'BK-20048', 'available', 'Floor 2 • Shelf CS-05 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9780132404167', 'BK-20049', 'available', 'Floor 2 • Shelf CS-05 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9780132404167', 'BK-20051', 'available', 'Floor 2 • Shelf CS-05 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9780805309003', 'BK-20055', 'borrowed', 'Floor 2 • Shelf CS-07 (West Wing)', 'fair', 'batch', null::text, null::int),
    ('9780805309003', 'BK-20056', 'available', 'Floor 2 • Shelf CS-07 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9780805309003', 'BK-20057', 'available', 'Floor 2 • Shelf CS-07 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9789401795890', 'BK-20058', 'available', 'Floor 2 • Shelf CS-08 (West Wing)', 'fair', 'batch', null::text, null::int),
    ('9789401795890', 'BK-20059', 'available', 'Floor 2 • Shelf CS-08 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9780201544350', 'BK-20060', 'available', 'Floor 2 • Shelf CS-09 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9780201544350', 'BK-20061', 'available', 'Floor 2 • Shelf CS-09 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9781305075771', 'BK-20063', 'available', 'Floor 2 • Shelf CS-10 (West Wing)', 'fair', 'batch', null::text, null::int),
    ('9781305075771', 'BK-20064', 'available', 'Floor 2 • Shelf CS-10 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9781305075771', 'BK-20065', 'available', 'Floor 2 • Shelf CS-10 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9789971502935', 'BK-20068', 'borrowed', 'Floor 2 • Shelf SC-01 (East Wing)', 'fair', 'batch', null::text, null::int),
    ('9780671422271', 'BK-20069', 'available', 'Floor 2 • Shelf SC-02 (East Wing)', 'fair', 'batch', null::text, null::int),
    ('9780671422271', 'BK-20070', 'available', 'Floor 2 • Shelf SC-02 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9780671422271', 'BK-20071', 'held', 'Floor 2 • Shelf SC-02 (East Wing)', 'good', 'batch', 'reservation', 36::int),
    ('9783540252634', 'BK-20072', 'available', 'Floor 2 • Shelf SC-03 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9783540252634', 'BK-20073', 'held', 'Floor 2 • Shelf SC-03 (East Wing)', 'good', 'batch', 'reservation', 36::int),
    ('9780511241253', 'BK-20074', 'available', 'Floor 2 • Shelf SC-04 (East Wing)', 'fair', 'batch', null::text, null::int),
    ('9780511241253', 'BK-20076', 'borrowed', 'Floor 2 • Shelf SC-04 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9780792359463', 'BK-20077', 'available', 'Floor 2 • Shelf SC-05 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9780792359463', 'BK-20078', 'borrowed', 'Floor 2 • Shelf SC-05 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9783540608417', 'BK-20079', 'available', 'Floor 2 • Shelf SC-06 (East Wing)', 'fair', 'batch', null::text, null::int),
    ('9783540227120', 'BK-20082', 'available', 'Floor 2 • Shelf SC-07 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9780123820105', 'BK-20086', 'available', 'Floor 2 • Shelf SC-09 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9780123820105', 'BK-20087', 'available', 'Floor 2 • Shelf SC-09 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9783034881524', 'BK-20088', 'borrowed', 'Floor 2 • Shelf SC-10 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9783034881524', 'BK-20089', 'borrowed', 'Floor 2 • Shelf SC-10 (East Wing)', 'fair', 'batch', null::text, null::int),
    ('9780136740520', 'BK-20090', 'available', 'Floor 2 • Shelf SC-11 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9780136740520', 'BK-20091', 'available', 'Floor 2 • Shelf SC-11 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9780136740520', 'BK-20092', 'available', 'Floor 2 • Shelf SC-11 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9780387558363', 'BK-20093', 'available', 'Floor 2 • Shelf SC-12 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9781322063669', 'BK-20096', 'available', 'Floor 2 • Shelf SC-01 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9781139210539', 'BK-20097', 'available', 'Floor 2 • Shelf SC-02 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9788378864592', 'BK-20100', 'available', 'Floor 2 • Shelf SC-03 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9788378864592', 'BK-20101', 'available', 'Floor 2 • Shelf SC-03 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9788378864592', 'BK-20103', 'available', 'Floor 2 • Shelf SC-03 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9783319122373', 'BK-20104', 'available', 'Floor 2 • Shelf SC-04 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9781402045219', 'BK-20107', 'available', 'Floor 2 • Shelf SC-05 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9781402045219', 'BK-20108', 'available', 'Floor 2 • Shelf SC-05 (East Wing)', 'fair', 'batch', null::text, null::int),
    ('9781402045219', 'BK-20109', 'available', 'Floor 2 • Shelf SC-05 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9781402045219', 'BK-20110', 'available', 'Floor 2 • Shelf SC-05 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9783642643279', 'BK-20111', 'available', 'Floor 2 • Shelf SC-06 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9783642643279', 'BK-20112', 'available', 'Floor 2 • Shelf SC-06 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9783642643279', 'BK-20113', 'borrowed', 'Floor 2 • Shelf SC-06 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9783642643279', 'BK-20114', 'borrowed', 'Floor 2 • Shelf SC-06 (East Wing)', 'fair', 'batch', null::text, null::int),
    ('9783642330360', 'BK-20115', 'borrowed', 'Floor 2 • Shelf SC-07 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9783642330360', 'BK-20116', 'borrowed', 'Floor 2 • Shelf SC-07 (East Wing)', 'fair', 'batch', null::text, null::int),
    ('9789400701649', 'BK-20118', 'held', 'Floor 2 • Shelf SC-08 (East Wing)', 'good', 'batch', 'reservation', 36::int),
    ('9789400701649', 'BK-20119', 'available', 'Floor 2 • Shelf SC-08 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9783642743931', 'BK-20121', 'available', 'Floor 2 • Shelf SC-09 (East Wing)', 'fair', 'batch', null::text, null::int),
    ('9783642743931', 'BK-20122', 'available', 'Floor 2 • Shelf SC-09 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9780465072996', 'BK-20125', 'available', 'Floor 1 • Shelf NF-01 (North Wing)', 'fair', 'batch', null::text, null::int),
    ('9780465072996', 'BK-20126', 'available', 'Floor 1 • Shelf NF-01 (North Wing)', 'fair', 'batch', null::text, null::int),
    ('9780465072996', 'BK-20127', 'available', 'Floor 1 • Shelf NF-01 (North Wing)', 'good', 'batch', null::text, null::int),
    ('9781322283234', 'BK-20128', 'available', 'Floor 1 • Shelf NF-02 (North Wing)', 'good', 'batch', null::text, null::int),
    ('9781322283234', 'BK-20129', 'available', 'Floor 1 • Shelf NF-02 (North Wing)', 'good', 'batch', null::text, null::int),
    ('9780684859385', 'BK-20131', 'available', 'Floor 1 • Shelf NF-04 (North Wing)', 'good', 'batch', null::text, null::int),
    ('9781402072277', 'BK-20134', 'available', 'Floor 1 • Shelf NF-05 (North Wing)', 'good', 'batch', null::text, null::int),
    ('9798640575125', 'BK-20135', 'available', 'Floor 1 • Shelf NF-06 (North Wing)', 'fair', 'batch', null::text, null::int),
    ('9798640575125', 'BK-20136', 'available', 'Floor 1 • Shelf NF-06 (North Wing)', 'good', 'batch', null::text, null::int),
    ('9798747013209', 'BK-20138', 'available', 'Floor 1 • Shelf NF-07 (North Wing)', 'good', 'batch', null::text, null::int),
    ('9798747013209', 'BK-20139', 'available', 'Floor 1 • Shelf NF-07 (North Wing)', 'good', 'batch', null::text, null::int),
    ('9780393352795', 'BK-20140', 'borrowed', 'Floor 1 • Shelf NF-08 (North Wing)', 'good', 'batch', null::text, null::int),
    ('9780393352795', 'BK-20141', 'held', 'Floor 1 • Shelf NF-08 (North Wing)', 'good', 'batch', 'reservation', 24::int),
    ('9780735216372', 'BK-20142', 'available', 'Floor 1 • Shelf NF-09 (North Wing)', 'good', 'batch', null::text, null::int),
    ('9780735216372', 'BK-20143', 'available', 'Floor 1 • Shelf NF-09 (North Wing)', 'good', 'batch', null::text, null::int),
    ('9780141976105', 'BK-20145', 'available', 'Floor 1 • Shelf NF-10 (North Wing)', 'good', 'batch', null::text, null::int),
    ('9780141976105', 'BK-20147', 'borrowed', 'Floor 1 • Shelf NF-10 (North Wing)', 'good', 'batch', null::text, null::int),
    ('9780061353239', 'BK-20148', 'available', 'Floor 1 • Shelf NF-11 (North Wing)', 'good', 'batch', null::text, null::int),
    ('9780061353239', 'BK-20149', 'borrowed', 'Floor 1 • Shelf NF-11 (North Wing)', 'fair', 'batch', null::text, null::int),
    ('9781137512925', 'BK-20152', 'available', 'Floor 1 • Shelf NF-12 (North Wing)', 'good', 'batch', null::text, null::int),
    ('9781137512925', 'BK-20153', 'available', 'Floor 1 • Shelf NF-12 (North Wing)', 'good', 'batch', null::text, null::int),
    ('9781137512925', 'BK-20155', 'available', 'Floor 1 • Shelf NF-12 (North Wing)', 'good', 'batch', null::text, null::int),
    ('9780892327010', 'BK-20156', 'available', 'Floor 1 • Shelf NF-01 (North Wing)', 'fair', 'batch', null::text, null::int),
    ('9780892327010', 'BK-20157', 'available', 'Floor 1 • Shelf NF-01 (North Wing)', 'good', 'batch', null::text, null::int),
    ('9780892327010', 'BK-20158', 'available', 'Floor 1 • Shelf NF-01 (North Wing)', 'fair', 'batch', null::text, null::int),
    ('9780892327010', 'BK-20159', 'available', 'Floor 1 • Shelf NF-01 (North Wing)', 'good', 'batch', null::text, null::int),
    ('9781315436074', 'BK-20160', 'available', 'Floor 1 • Shelf NF-02 (North Wing)', 'good', 'batch', null::text, null::int),
    ('9781315436074', 'BK-20162', 'available', 'Floor 1 • Shelf NF-02 (North Wing)', 'good', 'batch', null::text, null::int),
    ('9781440828157', 'BK-20164', 'available', 'Floor 1 • Shelf NF-03 (North Wing)', 'good', 'batch', null::text, null::int),
    ('9781440828157', 'BK-20165', 'available', 'Floor 1 • Shelf NF-03 (North Wing)', 'good', 'batch', null::text, null::int),
    ('9780123741769', 'BK-20167', 'available', 'Floor 1 • Shelf NF-04 (North Wing)', 'good', 'batch', null::text, null::int),
    ('9780123741769', 'BK-20168', 'available', 'Floor 1 • Shelf NF-04 (North Wing)', 'good', 'batch', null::text, null::int),
    ('9781118011508', 'BK-20169', 'borrowed', 'Floor 1 • Shelf NF-05 (North Wing)', 'good', 'batch', null::text, null::int),
    ('9781118011508', 'BK-20170', 'held', 'Floor 1 • Shelf NF-05 (North Wing)', 'good', 'batch', 'reservation', 24::int),
    ('9789813203372', 'BK-20172', 'available', 'Floor 1 • Shelf NF-06 (North Wing)', 'good', 'batch', null::text, null::int),
    ('9781317779285', 'BK-20173', 'available', 'Floor 1 • Shelf NF-07 (North Wing)', 'good', 'batch', null::text, null::int),
    ('9781317779285', 'BK-20175', 'borrowed', 'Floor 1 • Shelf NF-07 (North Wing)', 'good', 'batch', null::text, null::int),
    ('9781317300786', 'BK-20176', 'available', 'Floor 1 • Shelf NF-08 (North Wing)', 'good', 'batch', null::text, null::int),
    ('9780996111317', 'BK-20179', 'available', 'Floor 1 • Shelf NF-09 (North Wing)', 'good', 'batch', null::text, null::int),
    ('9780991093724', 'BK-20181', 'available', 'Floor 1 • Shelf NF-10 (North Wing)', 'good', 'batch', null::text, null::int),
    ('9780991093724', 'BK-20182', 'available', 'Floor 1 • Shelf NF-10 (North Wing)', 'good', 'batch', null::text, null::int),
    ('9780966854244', 'BK-20185', 'available', 'Floor 1 • Shelf NF-11 (North Wing)', 'good', 'batch', null::text, null::int),
    ('9780966854244', 'BK-20186', 'available', 'Floor 1 • Shelf NF-11 (North Wing)', 'fair', 'batch', null::text, null::int),
    ('9786041003514', 'BK-20187', 'available', 'Floor 1 • Shelf NF-12 (North Wing)', 'good', 'batch', null::text, null::int),
    ('9786046517085', 'BK-20189', 'available', 'Floor 1 • Shelf NF-01 (North Wing)', 'good', 'batch', null::text, null::int),
    ('9782264038470', 'BK-20191', 'borrowed', 'Floor 3 • Shelf FI-01 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9782264038470', 'BK-20192', 'held', 'Floor 3 • Shelf FI-01 (South Wing)', 'good', 'batch', 'reservation', 24::int),
    ('9781533654984', 'BK-20193', 'available', 'Floor 3 • Shelf FI-02 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9798540664516', 'BK-20194', 'available', 'Floor 3 • Shelf FI-03 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9798540664516', 'BK-20195', 'available', 'Floor 3 • Shelf FI-03 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9780754055471', 'BK-20198', 'available', 'Floor 3 • Shelf FI-04 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9780754055471', 'BK-20199', 'borrowed', 'Floor 3 • Shelf FI-04 (South Wing)', 'fair', 'batch', null::text, null::int),
    ('9781074566227', 'BK-20202', 'borrowed', 'Floor 3 • Shelf FI-05 (South Wing)', 'fair', 'batch', null::text, null::int),
    ('9788401461644', 'BK-20204', 'available', 'Floor 3 • Shelf FI-06 (South Wing)', 'fair', 'batch', null::text, null::int),
    ('9788401461644', 'BK-20205', 'available', 'Floor 3 • Shelf FI-06 (South Wing)', 'fair', 'batch', null::text, null::int),
    ('9788401461644', 'BK-20206', 'available', 'Floor 3 • Shelf FI-06 (South Wing)', 'fair', 'batch', null::text, null::int),
    ('9788401461644', 'BK-20207', 'available', 'Floor 3 • Shelf FI-06 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9780786172931', 'BK-20208', 'available', 'Floor 3 • Shelf FI-07 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9780786172931', 'BK-20209', 'available', 'Floor 3 • Shelf FI-07 (South Wing)', 'fair', 'batch', null::text, null::int),
    ('9798500433633', 'BK-20211', 'available', 'Floor 3 • Shelf FI-08 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9798500433633', 'BK-20212', 'available', 'Floor 3 • Shelf FI-08 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9780571368136', 'BK-20213', 'available', 'Floor 3 • Shelf FI-09 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9780571368136', 'BK-20214', 'available', 'Floor 3 • Shelf FI-09 (South Wing)', 'fair', 'batch', null::text, null::int),
    ('9789579093675', 'BK-20215', 'available', 'Floor 3 • Shelf FI-10 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9789579093675', 'BK-20216', 'available', 'Floor 3 • Shelf FI-10 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9780385334587', 'BK-20217', 'borrowed', 'Floor 3 • Shelf FI-11 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9781402570728', 'BK-20219', 'available', 'Floor 3 • Shelf FI-12 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9781402570728', 'BK-20221', 'available', 'Floor 3 • Shelf FI-12 (South Wing)', 'fair', 'batch', null::text, null::int),
    ('9781402570728', 'BK-20222', 'available', 'Floor 3 • Shelf FI-12 (South Wing)', 'fair', 'batch', null::text, null::int),
    ('9781593081171', 'BK-20227', 'available', 'Floor 3 • Shelf FI-02 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9781593081171', 'BK-20228', 'available', 'Floor 3 • Shelf FI-02 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9781105982071', 'BK-20230', 'available', 'Floor 3 • Shelf FI-03 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9781105982071', 'BK-20231', 'available', 'Floor 3 • Shelf FI-03 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9781514679883', 'BK-20232', 'available', 'Floor 3 • Shelf FI-04 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9781514679883', 'BK-20233', 'available', 'Floor 3 • Shelf FI-04 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9781514679883', 'BK-20235', 'available', 'Floor 3 • Shelf FI-04 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9781974195381', 'BK-20236', 'available', 'Floor 3 • Shelf FI-05 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9781974195381', 'BK-20238', 'available', 'Floor 3 • Shelf FI-05 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9781974195381', 'BK-20239', 'available', 'Floor 3 • Shelf FI-05 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9781976377792', 'BK-20240', 'available', 'Floor 3 • Shelf FI-06 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9781976377792', 'BK-20241', 'available', 'Floor 3 • Shelf FI-06 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9781976377792', 'BK-20242', 'available', 'Floor 3 • Shelf FI-06 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9781976377792', 'BK-20243', 'available', 'Floor 3 • Shelf FI-06 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9780948409127', 'BK-20244', 'available', 'Floor 3 • Shelf FI-07 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9780948409127', 'BK-20245', 'held', 'Floor 3 • Shelf FI-07 (South Wing)', 'good', 'batch', 'reservation', 36::int),
    ('9781561799695', 'BK-20246', 'borrowed', 'Floor 3 • Shelf FI-08 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9786041056909', 'BK-20249', 'available', 'Floor 3 • Shelf FI-09 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9786041056909', 'BK-20250', 'available', 'Floor 3 • Shelf FI-09 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9786041005143', 'BK-20251', 'available', 'Floor 3 • Shelf FI-10 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9786041005143', 'BK-20253', 'available', 'Floor 3 • Shelf FI-10 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9786041005143', 'BK-20254', 'available', 'Floor 3 • Shelf FI-10 (South Wing)', 'fair', 'batch', null::text, null::int),
    ('9786041015746', 'BK-20255', 'available', 'Floor 3 • Shelf FI-11 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9786041015746', 'BK-20258', 'available', 'Floor 3 • Shelf FI-11 (South Wing)', 'fair', 'batch', null::text, null::int),
    ('9786041021976', 'BK-20261', 'available', 'Floor 3 • Shelf FI-12 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9786041005280', 'BK-20263', 'borrowed', 'Floor 3 • Shelf FI-01 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9786041005280', 'BK-20264', 'available', 'Floor 3 • Shelf FI-01 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9786041005396', 'BK-20265', 'available', 'Floor 3 • Shelf FI-02 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9786041045897', 'BK-20266', 'available', 'Floor 3 • Shelf FI-03 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9786041045897', 'BK-20267', 'available', 'Floor 3 • Shelf FI-03 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9780140236200', 'BK-20268', 'available', 'Floor 3 • Shelf FI-04 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9780140236200', 'BK-20269', 'borrowed', 'Floor 3 • Shelf FI-04 (South Wing)', 'fair', 'batch', null::text, null::int),
    ('9780140236200', 'BK-20270', 'borrowed', 'Floor 3 • Shelf FI-04 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9780140236200', 'BK-20271', 'available', 'Floor 3 • Shelf FI-04 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9781565914797', 'BK-20272', 'available', 'Floor 3 • Shelf FI-05 (South Wing)', 'good', 'batch', null::text, null::int),
    ('9786046491705', 'BK-20275', 'borrowed', 'Floor 3 • Shelf FI-06 (South Wing)', 'fair', 'batch', null::text, null::int),
    ('9780697218322', 'BK-20276', 'available', 'Floor 2 • Shelf NS-01 (East Wing)', 'fair', 'batch', null::text, null::int),
    ('9780697137951', 'BK-20280', 'available', 'Floor 2 • Shelf NS-02 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9781440685859', 'BK-20281', 'available', 'Floor 2 • Shelf NS-03 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9781440685859', 'BK-20282', 'available', 'Floor 2 • Shelf NS-03 (East Wing)', 'fair', 'batch', null::text, null::int),
    ('9781440685859', 'BK-20284', 'available', 'Floor 2 • Shelf NS-03 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9780143037880', 'BK-20285', 'available', 'Floor 2 • Shelf NS-04 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9780143037880', 'BK-20287', 'available', 'Floor 2 • Shelf NS-04 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9780143037880', 'BK-20288', 'available', 'Floor 2 • Shelf NS-04 (East Wing)', 'fair', 'batch', null::text, null::int),
    ('9780140291223', 'BK-20289', 'available', 'Floor 2 • Shelf NS-05 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9780140291223', 'BK-20290', 'available', 'Floor 2 • Shelf NS-05 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9783527703869', 'BK-20291', 'available', 'Floor 2 • Shelf NS-06 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9783527703869', 'BK-20294', 'available', 'Floor 2 • Shelf NS-06 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9780140167344', 'BK-20295', 'available', 'Floor 2 • Shelf NS-07 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9780140167344', 'BK-20296', 'available', 'Floor 2 • Shelf NS-07 (East Wing)', 'fair', 'batch', null::text, null::int),
    ('9780140167344', 'BK-20297', 'available', 'Floor 2 • Shelf NS-07 (East Wing)', 'fair', 'batch', null::text, null::int),
    ('9780123234452', 'BK-20300', 'available', 'Floor 2 • Shelf NS-08 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9780002259583', 'BK-20302', 'borrowed', 'Floor 2 • Shelf NS-09 (East Wing)', 'fair', 'batch', null::text, null::int),
    ('9781306550451', 'BK-20303', 'available', 'Floor 2 • Shelf NS-10 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9781306550451', 'BK-20304', 'available', 'Floor 2 • Shelf NS-10 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9780520944039', 'BK-20305', 'available', 'Floor 2 • Shelf NS-11 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9780520944039', 'BK-20306', 'available', 'Floor 2 • Shelf NS-11 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9781444309218', 'BK-20309', 'available', 'Floor 2 • Shelf NS-12 (East Wing)', 'fair', 'batch', null::text, null::int),
    ('9781444309218', 'BK-20310', 'available', 'Floor 2 • Shelf NS-12 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9781444309218', 'BK-20311', 'available', 'Floor 2 • Shelf NS-12 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9780226435633', 'BK-20312', 'available', 'Floor 2 • Shelf NS-01 (East Wing)', 'fair', 'batch', null::text, null::int),
    ('9780226435633', 'BK-20313', 'available', 'Floor 2 • Shelf NS-01 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9780226435633', 'BK-20314', 'available', 'Floor 2 • Shelf NS-01 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9780198035503', 'BK-20315', 'available', 'Floor 2 • Shelf NS-02 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9780465072729', 'BK-20317', 'available', 'Floor 2 • Shelf NS-03 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9780465072729', 'BK-20319', 'available', 'Floor 2 • Shelf NS-03 (East Wing)', 'fair', 'batch', null::text, null::int),
    ('9780465072729', 'BK-20320', 'available', 'Floor 2 • Shelf NS-03 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9780895990167', 'BK-20321', 'available', 'Floor 2 • Shelf NS-04 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9780895990167', 'BK-20322', 'available', 'Floor 2 • Shelf NS-04 (East Wing)', 'fair', 'batch', null::text, null::int),
    ('9780895990167', 'BK-20323', 'available', 'Floor 2 • Shelf NS-04 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9780135188743', 'BK-20324', 'available', 'Floor 2 • Shelf NS-05 (East Wing)', 'good', 'batch', null::text, null::int),
    ('9780135188743', 'BK-20325', 'available', 'Floor 2 • Shelf NS-05 (East Wing)', 'fair', 'batch', null::text, null::int),
    ('9781616890223', 'BK-20328', 'borrowed', 'Floor 3 • Shelf AR-01 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9781616890223', 'BK-20329', 'borrowed', 'Floor 3 • Shelf AR-01 (West Wing)', 'fair', 'batch', null::text, null::int),
    ('9781568980843', 'BK-20331', 'available', 'Floor 3 • Shelf AR-02 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9781568980843', 'BK-20332', 'available', 'Floor 3 • Shelf AR-02 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9781568980843', 'BK-20333', 'borrowed', 'Floor 3 • Shelf AR-02 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9781880559895', 'BK-20334', 'available', 'Floor 3 • Shelf AR-03 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9783907078891', 'BK-20336', 'available', 'Floor 3 • Shelf AR-04 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9780907259053', 'BK-20338', 'available', 'Floor 3 • Shelf AR-05 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9780907259053', 'BK-20339', 'available', 'Floor 3 • Shelf AR-05 (West Wing)', 'fair', 'batch', null::text, null::int),
    ('9780907259053', 'BK-20340', 'available', 'Floor 3 • Shelf AR-05 (West Wing)', 'fair', 'batch', null::text, null::int),
    ('9781890449162', 'BK-20343', 'available', 'Floor 3 • Shelf AR-07 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9781890449162', 'BK-20344', 'borrowed', 'Floor 3 • Shelf AR-07 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9781581157802', 'BK-20348', 'available', 'Floor 3 • Shelf AR-09 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9781581157802', 'BK-20349', 'available', 'Floor 3 • Shelf AR-09 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9781616899233', 'BK-20351', 'available', 'Floor 3 • Shelf AR-10 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9781616899233', 'BK-20352', 'available', 'Floor 3 • Shelf AR-10 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9780803858961', 'BK-20353', 'borrowed', 'Floor 3 • Shelf AR-11 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9780803858961', 'BK-20354', 'held', 'Floor 3 • Shelf AR-11 (West Wing)', 'good', 'batch', 'reservation', 24::int),
    ('9789063690519', 'BK-20356', 'available', 'Floor 3 • Shelf AR-12 (West Wing)', 'fair', 'batch', null::text, null::int),
    ('9781616890421', 'BK-20359', 'available', 'Floor 3 • Shelf AR-01 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9781616890421', 'BK-20360', 'available', 'Floor 3 • Shelf AR-01 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9781475259889', 'BK-20362', 'borrowed', 'Floor 3 • Shelf AR-02 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9781475259889', 'BK-20363', 'available', 'Floor 3 • Shelf AR-02 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9781568988108', 'BK-20364', 'available', 'Floor 3 • Shelf AR-03 (West Wing)', 'fair', 'batch', null::text, null::int),
    ('9781568988108', 'BK-20366', 'borrowed', 'Floor 3 • Shelf AR-03 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9786045855287', 'BK-20368', 'available', 'Floor 3 • Shelf AR-04 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9786045855287', 'BK-20369', 'available', 'Floor 3 • Shelf AR-04 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9786045855287', 'BK-20370', 'available', 'Floor 3 • Shelf AR-04 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9786045855287', 'BK-20371', 'available', 'Floor 3 • Shelf AR-04 (West Wing)', 'good', 'batch', null::text, null::int),
    ('9780985258511', 'BK-20373', 'available', 'Floor 3 • Shelf AR-05 (West Wing)', 'fair', 'batch', null::text, null::int),
    ('9780985258511', 'BK-20375', 'available', 'Floor 3 • Shelf AR-05 (West Wing)', 'good', 'batch', null::text, null::int)
  ) as v(isbn13, barcode, status, shelf_location, condition, source_type, held_for_type, held_hours)
  join public.books b on b.isbn13 = v.isbn13
  on conflict (barcode) do nothing;
end $$;

-- Physical copies (manual acquisitions & donations -> Admin History: Manual additions)
do $$
begin
  perform set_config('app.inventory_actor', '22222222-2222-2222-2222-222222222222', true);
  perform set_config('app.inventory_type', 'manual_addition', true);
  perform set_config('app.inventory_reason', 'Catalog acquisition outside batch (SCRUM-81)', true);
  insert into public.copies (book_id, barcode, status, shelf_location, condition, source_type, held_for_type, held_until)
  select b.id, v.barcode, v.status, v.shelf_location, v.condition, v.source_type, v.held_for_type,
         case when v.held_hours is not null then now() + make_interval(hours => v.held_hours) else null end
  from (values
    ('9787115156174', 'BK-20004', 'available', 'Floor 2 • Shelf CS-02 (West Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9780070664371', 'BK-20012', 'available', 'Floor 2 • Shelf CS-04 (West Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9780071147637', 'BK-20014', 'borrowed', 'Floor 2 • Shelf CS-05 (West Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9780136290490', 'BK-20020', 'available', 'Floor 2 • Shelf CS-07 (West Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9780136290490', 'BK-20021', 'available', 'Floor 2 • Shelf CS-07 (West Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9780125184069', 'BK-20023', 'available', 'Floor 2 • Shelf CS-08 (West Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9789810207762', 'BK-20026', 'available', 'Floor 2 • Shelf CS-09 (West Wing)', 'fair', 'purchase_outside_batch', null::text, null::int),
    ('9780470843185', 'BK-20029', 'held', 'Floor 2 • Shelf CS-10 (West Wing)', 'good', 'purchase_outside_batch', 'reservation', 36::int),
    ('9780262661157', 'BK-20031', 'available', 'Floor 2 • Shelf CS-11 (West Wing)', 'good', 'donation', null::text, null::int),
    ('9780429122750', 'BK-20033', 'available', 'Floor 2 • Shelf CS-12 (West Wing)', 'good', 'donation', null::text, null::int),
    ('9780429122750', 'BK-20035', 'available', 'Floor 2 • Shelf CS-12 (West Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9780534949747', 'BK-20038', 'available', 'Floor 2 • Shelf CS-01 (West Wing)', 'fair', 'donation', null::text, null::int),
    ('9780201314526', 'BK-20042', 'available', 'Floor 2 • Shelf CS-03 (West Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9780201314526', 'BK-20043', 'available', 'Floor 2 • Shelf CS-03 (West Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9780201314526', 'BK-20044', 'borrowed', 'Floor 2 • Shelf CS-03 (West Wing)', 'good', 'donation', null::text, null::int),
    ('9781118051078', 'BK-20045', 'available', 'Floor 2 • Shelf CS-04 (West Wing)', 'fair', 'purchase_outside_batch', null::text, null::int),
    ('9780262344111', 'BK-20052', 'available', 'Floor 2 • Shelf CS-06 (West Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9780262344111', 'BK-20053', 'available', 'Floor 2 • Shelf CS-06 (West Wing)', 'good', 'donation', null::text, null::int),
    ('9780805309003', 'BK-20054', 'available', 'Floor 2 • Shelf CS-07 (West Wing)', 'good', 'donation', null::text, null::int),
    ('9780201544350', 'BK-20062', 'available', 'Floor 2 • Shelf CS-09 (West Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9781883620158', 'BK-20066', 'available', 'Floor 2 • Shelf CS-11 (West Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9789971502935', 'BK-20067', 'borrowed', 'Floor 2 • Shelf SC-01 (East Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9783540608417', 'BK-20081', 'borrowed', 'Floor 2 • Shelf SC-06 (East Wing)', 'fair', 'donation', null::text, null::int),
    ('9780080478876', 'BK-20084', 'available', 'Floor 2 • Shelf SC-08 (East Wing)', 'fair', 'purchase_outside_batch', null::text, null::int),
    ('9781322063669', 'BK-20095', 'available', 'Floor 2 • Shelf SC-01 (East Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9781139210539', 'BK-20098', 'held', 'Floor 2 • Shelf SC-02 (East Wing)', 'good', 'donation', 'reservation', 36::int),
    ('9781139210539', 'BK-20099', 'available', 'Floor 2 • Shelf SC-02 (East Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9788378864592', 'BK-20102', 'available', 'Floor 2 • Shelf SC-03 (East Wing)', 'good', 'donation', null::text, null::int),
    ('9783319122373', 'BK-20106', 'available', 'Floor 2 • Shelf SC-04 (East Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9789400701649', 'BK-20117', 'available', 'Floor 2 • Shelf SC-08 (East Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9789400701649', 'BK-20120', 'borrowed', 'Floor 2 • Shelf SC-08 (East Wing)', 'fair', 'purchase_outside_batch', null::text, null::int),
    ('9783642743931', 'BK-20123', 'available', 'Floor 2 • Shelf SC-09 (East Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9783642743931', 'BK-20124', 'available', 'Floor 2 • Shelf SC-09 (East Wing)', 'good', 'donation', null::text, null::int),
    ('9780262539401', 'BK-20130', 'available', 'Floor 1 • Shelf NF-03 (North Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9780684859385', 'BK-20132', 'available', 'Floor 1 • Shelf NF-04 (North Wing)', 'good', 'donation', null::text, null::int),
    ('9781402072277', 'BK-20133', 'available', 'Floor 1 • Shelf NF-05 (North Wing)', 'good', 'donation', null::text, null::int),
    ('9798640575125', 'BK-20137', 'borrowed', 'Floor 1 • Shelf NF-06 (North Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9780735216372', 'BK-20144', 'available', 'Floor 1 • Shelf NF-09 (North Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9780141976105', 'BK-20146', 'available', 'Floor 1 • Shelf NF-10 (North Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9780061353239', 'BK-20150', 'available', 'Floor 1 • Shelf NF-11 (North Wing)', 'good', 'donation', null::text, null::int),
    ('9780061353239', 'BK-20151', 'available', 'Floor 1 • Shelf NF-11 (North Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9781315436074', 'BK-20161', 'available', 'Floor 1 • Shelf NF-02 (North Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9789813203372', 'BK-20171', 'available', 'Floor 1 • Shelf NF-06 (North Wing)', 'good', 'donation', null::text, null::int),
    ('9781317779285', 'BK-20174', 'available', 'Floor 1 • Shelf NF-07 (North Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9781317300786', 'BK-20178', 'available', 'Floor 1 • Shelf NF-08 (North Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9780996111317', 'BK-20180', 'available', 'Floor 1 • Shelf NF-09 (North Wing)', 'good', 'donation', null::text, null::int),
    ('9780991093724', 'BK-20184', 'available', 'Floor 1 • Shelf NF-10 (North Wing)', 'good', 'donation', null::text, null::int),
    ('9786046517085', 'BK-20190', 'borrowed', 'Floor 1 • Shelf NF-01 (North Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9798540664516', 'BK-20196', 'available', 'Floor 3 • Shelf FI-03 (South Wing)', 'fair', 'donation', null::text, null::int),
    ('9798540664516', 'BK-20197', 'available', 'Floor 3 • Shelf FI-03 (South Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9781074566227', 'BK-20201', 'available', 'Floor 3 • Shelf FI-05 (South Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9781074566227', 'BK-20203', 'borrowed', 'Floor 3 • Shelf FI-05 (South Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9798500433633', 'BK-20210', 'available', 'Floor 3 • Shelf FI-08 (South Wing)', 'good', 'donation', null::text, null::int),
    ('9781402570728', 'BK-20220', 'available', 'Floor 3 • Shelf FI-12 (South Wing)', 'good', 'donation', null::text, null::int),
    ('9780671481193', 'BK-20223', 'available', 'Floor 3 • Shelf FI-01 (South Wing)', 'good', 'donation', null::text, null::int),
    ('9780671481193', 'BK-20224', 'available', 'Floor 3 • Shelf FI-01 (South Wing)', 'fair', 'purchase_outside_batch', null::text, null::int),
    ('9780671481193', 'BK-20225', 'available', 'Floor 3 • Shelf FI-01 (South Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9781593081171', 'BK-20226', 'available', 'Floor 3 • Shelf FI-02 (South Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9781593081171', 'BK-20229', 'available', 'Floor 3 • Shelf FI-02 (South Wing)', 'good', 'donation', null::text, null::int),
    ('9781974195381', 'BK-20237', 'available', 'Floor 3 • Shelf FI-05 (South Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9786041056909', 'BK-20248', 'available', 'Floor 3 • Shelf FI-09 (South Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9786041005143', 'BK-20252', 'held', 'Floor 3 • Shelf FI-10 (South Wing)', 'good', 'donation', 'reservation', 36::int),
    ('9786041015746', 'BK-20256', 'available', 'Floor 3 • Shelf FI-11 (South Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9786041015746', 'BK-20257', 'available', 'Floor 3 • Shelf FI-11 (South Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9786041021976', 'BK-20259', 'available', 'Floor 3 • Shelf FI-12 (South Wing)', 'good', 'donation', null::text, null::int),
    ('9786041021976', 'BK-20260', 'held', 'Floor 3 • Shelf FI-12 (South Wing)', 'good', 'donation', 'reservation', 36::int),
    ('9786041005280', 'BK-20262', 'available', 'Floor 3 • Shelf FI-01 (South Wing)', 'good', 'donation', null::text, null::int),
    ('9781565914797', 'BK-20273', 'borrowed', 'Floor 3 • Shelf FI-05 (South Wing)', 'fair', 'purchase_outside_batch', null::text, null::int),
    ('9786046491705', 'BK-20274', 'borrowed', 'Floor 3 • Shelf FI-06 (South Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9780697218322', 'BK-20277', 'available', 'Floor 2 • Shelf NS-01 (East Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9780697137951', 'BK-20279', 'available', 'Floor 2 • Shelf NS-02 (East Wing)', 'fair', 'purchase_outside_batch', null::text, null::int),
    ('9783527703869', 'BK-20292', 'available', 'Floor 2 • Shelf NS-06 (East Wing)', 'fair', 'purchase_outside_batch', null::text, null::int),
    ('9783527703869', 'BK-20293', 'available', 'Floor 2 • Shelf NS-06 (East Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9780140167344', 'BK-20298', 'available', 'Floor 2 • Shelf NS-07 (East Wing)', 'fair', 'donation', null::text, null::int),
    ('9780123234452', 'BK-20299', 'available', 'Floor 2 • Shelf NS-08 (East Wing)', 'good', 'donation', null::text, null::int),
    ('9780002259583', 'BK-20301', 'borrowed', 'Floor 2 • Shelf NS-09 (East Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9780520944039', 'BK-20307', 'available', 'Floor 2 • Shelf NS-11 (East Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9780520944039', 'BK-20308', 'available', 'Floor 2 • Shelf NS-11 (East Wing)', 'good', 'donation', null::text, null::int),
    ('9780465072729', 'BK-20318', 'borrowed', 'Floor 2 • Shelf NS-03 (East Wing)', 'fair', 'donation', null::text, null::int),
    ('9780135188743', 'BK-20326', 'available', 'Floor 2 • Shelf NS-05 (East Wing)', 'good', 'donation', null::text, null::int),
    ('9781568980843', 'BK-20330', 'available', 'Floor 3 • Shelf AR-02 (West Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9783907078891', 'BK-20335', 'available', 'Floor 3 • Shelf AR-04 (West Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9781568984650', 'BK-20341', 'available', 'Floor 3 • Shelf AR-06 (West Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9781890449162', 'BK-20345', 'available', 'Floor 3 • Shelf AR-07 (West Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9780810923959', 'BK-20346', 'available', 'Floor 3 • Shelf AR-08 (West Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9781581157802', 'BK-20350', 'available', 'Floor 3 • Shelf AR-09 (West Wing)', 'good', 'donation', null::text, null::int),
    ('9789063690519', 'BK-20355', 'available', 'Floor 3 • Shelf AR-12 (West Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9789063690519', 'BK-20357', 'available', 'Floor 3 • Shelf AR-12 (West Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9789063690519', 'BK-20358', 'available', 'Floor 3 • Shelf AR-12 (West Wing)', 'fair', 'donation', null::text, null::int),
    ('9781475259889', 'BK-20361', 'available', 'Floor 3 • Shelf AR-02 (West Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9781568988108', 'BK-20367', 'available', 'Floor 3 • Shelf AR-03 (West Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9780985258511', 'BK-20372', 'available', 'Floor 3 • Shelf AR-05 (West Wing)', 'good', 'purchase_outside_batch', null::text, null::int),
    ('9780985258511', 'BK-20374', 'borrowed', 'Floor 3 • Shelf AR-05 (West Wing)', 'good', 'donation', null::text, null::int)
  ) as v(isbn13, barcode, status, shelf_location, condition, source_type, held_for_type, held_hours)
  join public.books b on b.isbn13 = v.isbn13
  on conflict (barcode) do nothing;
end $$;

-- Physical copies with lifecycle transitions (Admin History: Status changes & Stock reductions)
do $$
begin
  perform set_config('app.inventory_actor', '22222222-2222-2222-2222-222222222222', true);
  perform set_config('app.inventory_type', 'batch_receipt', true);
  perform set_config('app.inventory_reason', 'Initial catalog batch receipt (SCRUM-81)', true);
  insert into public.copies (book_id, barcode, status, shelf_location, condition, source_type)
  select b.id, v.barcode, 'available', v.shelf_location, 'good', v.source_type
  from (values
    ('9787115156174', 'BK-20006', 'Floor 2 • Shelf CS-02 (West Wing)', 'batch'),
    ('9780071147637', 'BK-20015', 'Floor 2 • Shelf CS-05 (West Wing)', 'batch'),
    ('9780262661157', 'BK-20032', 'Floor 2 • Shelf CS-11 (West Wing)', 'donation'),
    ('9780471644521', 'BK-20041', 'Floor 2 • Shelf CS-02 (West Wing)', 'donation'),
    ('9781118051078', 'BK-20046', 'Floor 2 • Shelf CS-04 (West Wing)', 'batch'),
    ('9780132404167', 'BK-20050', 'Floor 2 • Shelf CS-05 (West Wing)', 'batch'),
    ('9780511241253', 'BK-20075', 'Floor 2 • Shelf SC-04 (East Wing)', 'batch'),
    ('9783540608417', 'BK-20080', 'Floor 2 • Shelf SC-06 (East Wing)', 'batch'),
    ('9783540227120', 'BK-20083', 'Floor 2 • Shelf SC-07 (East Wing)', 'batch'),
    ('9780080478876', 'BK-20085', 'Floor 2 • Shelf SC-08 (East Wing)', 'batch'),
    ('9780387558363', 'BK-20094', 'Floor 2 • Shelf SC-12 (East Wing)', 'batch'),
    ('9783319122373', 'BK-20105', 'Floor 2 • Shelf SC-04 (East Wing)', 'batch'),
    ('9781137512925', 'BK-20154', 'Floor 1 • Shelf NF-12 (North Wing)', 'batch'),
    ('9781315436074', 'BK-20163', 'Floor 1 • Shelf NF-02 (North Wing)', 'batch'),
    ('9781440828157', 'BK-20166', 'Floor 1 • Shelf NF-03 (North Wing)', 'batch'),
    ('9781317300786', 'BK-20177', 'Floor 1 • Shelf NF-08 (North Wing)', 'batch'),
    ('9780991093724', 'BK-20183', 'Floor 1 • Shelf NF-10 (North Wing)', 'purchase_outside_batch'),
    ('9786041003514', 'BK-20188', 'Floor 1 • Shelf NF-12 (North Wing)', 'batch'),
    ('9780754055471', 'BK-20200', 'Floor 3 • Shelf FI-04 (South Wing)', 'batch'),
    ('9780385334587', 'BK-20218', 'Floor 3 • Shelf FI-11 (South Wing)', 'donation'),
    ('9781514679883', 'BK-20234', 'Floor 3 • Shelf FI-04 (South Wing)', 'donation'),
    ('9781561799695', 'BK-20247', 'Floor 3 • Shelf FI-08 (South Wing)', 'purchase_outside_batch'),
    ('9780697218322', 'BK-20278', 'Floor 2 • Shelf NS-01 (East Wing)', 'batch'),
    ('9781440685859', 'BK-20283', 'Floor 2 • Shelf NS-03 (East Wing)', 'purchase_outside_batch'),
    ('9780143037880', 'BK-20286', 'Floor 2 • Shelf NS-04 (East Wing)', 'batch'),
    ('9780198035503', 'BK-20316', 'Floor 2 • Shelf NS-02 (East Wing)', 'batch'),
    ('9780135188743', 'BK-20327', 'Floor 2 • Shelf NS-05 (East Wing)', 'batch'),
    ('9783907078891', 'BK-20337', 'Floor 3 • Shelf AR-04 (West Wing)', 'batch'),
    ('9781568984650', 'BK-20342', 'Floor 3 • Shelf AR-06 (West Wing)', 'batch'),
    ('9780810923959', 'BK-20347', 'Floor 3 • Shelf AR-08 (West Wing)', 'batch'),
    ('9781568988108', 'BK-20365', 'Floor 3 • Shelf AR-03 (West Wing)', 'batch')
  ) as v(isbn13, barcode, shelf_location, source_type)
  join public.books b on b.isbn13 = v.isbn13
  on conflict (barcode) do nothing;

  perform set_config('app.inventory_type', 'status_change', true);
  perform set_config('app.inventory_reason', 'Shelf audit: cover or binding damaged', true);
  update public.copies
  set status = 'damaged', condition = 'damaged'
  where barcode in ('BK-20006', 'BK-20032', 'BK-20085', 'BK-20163', 'BK-20166', 'BK-20177', 'BK-20286', 'BK-20337', 'BK-20365') and status = 'available';

  perform set_config('app.inventory_type', 'status_change', true);
  perform set_config('app.inventory_reason', 'Routed to conservation bench for rebinding', true);
  update public.copies
  set status = 'under_repair', condition = 'poor'
  where barcode in ('BK-20015', 'BK-20041', 'BK-20046', 'BK-20080', 'BK-20094', 'BK-20105', 'BK-20154', 'BK-20183', 'BK-20188', 'BK-20218', 'BK-20234', 'BK-20247', 'BK-20278', 'BK-20283', 'BK-20316', 'BK-20327', 'BK-20342', 'BK-20347') and status = 'available';

  perform set_config('app.inventory_type', 'lost', true);
  perform set_config('app.inventory_reason', 'Confirmed missing during semester inventory audit', true);
  update public.copies
  set status = 'lost', condition = 'poor'
  where barcode in ('BK-20050', 'BK-20083') and status = 'available';

  perform set_config('app.inventory_type', 'write_off', true);
  perform set_config('app.inventory_reason', 'Retired due to wear beyond repair', true);
  update public.copies
  set status = 'retired', condition = 'damaged'
  where barcode in ('BK-20075', 'BK-20200') and status = 'available';

end $$;
-- =============================================================================
-- END GENERATED BOOK SEED (SCRUM-81)
-- =============================================================================
