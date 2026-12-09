-- =============================================================================
-- 0030_reader_reservation_uc14.sql
-- Complete UC-14 / FR-RES-01 server-side enforcement + reader queue detail RPC
-- Aligned with PA5 Component Architecture (§6.1 service_role mutation boundary)
-- and SRS §12.5 canonical ReasonCode vocabulary.
-- =============================================================================

-- 1. Upgrade rpc_reserve_book to enforce all UC-14 / POL-07 rules:
--    - Active account & no debt hold (POL-02)
--    - No active reservation ban (reservation_ban_until > app_now())
--    - Active membership with can_reserve = true (UC-14 §2.2.1)
--    - Book exists, is circulating (at least one copy not retired/lost, UC-14 §2.2.6),
--      and has 0 available copies on shelf (UC-14 §4.2)
--    - No duplicate active reservation or active loan/request for the same book (UC-14 §2.2.4)
--    - User concurrent active reservations < 3 (UC-14 §2.2.3)
--    - Book waiting queue < 5 (UC-14 §2.2.2)
--    - Clears matching public.wishlists row + decrements wishlist_count on success (UC-14 §2.1 Step 7)
create or replace function public.rpc_reserve_book(p_book_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile record;
  v_book record;
  v_now timestamptz := app_now();
  v_entitlements jsonb;
  v_circulating_count integer := 0;
  v_available_count integer := 0;
  v_user_active_res integer := 0;
  v_queue_count integer := 0;
  v_next_pos integer := 1;
  v_deleted_wishlist integer := 0;
  v_res_id uuid;
begin
  if v_uid is null then
    return jsonb_build_object('success', false, 'reason', 'UNAUTHENTICATED', 'message', 'Please sign in first.');
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found or v_profile.status <> 'active' then
    return jsonb_build_object(
      'success', false,
      'reason', case when v_profile.status = 'restricted' then 'ACCOUNT_RESTRICTED' else 'ACCOUNT_NOT_ACTIVE' end,
      'message', 'Your account is not active.'
    );
  end if;

  if coalesce(v_profile.debt_outstanding, 0) > 0 then
    return jsonb_build_object(
      'success', false,
      'reason', 'DEBT_HOLD',
      'message', 'Reservations are blocked due to an outstanding balance. Please settle your charges first.'
    );
  end if;

  if v_profile.reservation_ban_until is not null and v_profile.reservation_ban_until > v_now then
    return jsonb_build_object(
      'success', false,
      'reason', 'RESERVATION_BAN',
      'ban_until', v_profile.reservation_ban_until,
      'message', format('Reservation privileges are suspended until %s due to 3 uncollected pickup strikes.', to_char(v_profile.reservation_ban_until at time zone 'Asia/Ho_Chi_Minh', 'DD/MM/YYYY'))
    );
  end if;

  v_entitlements := public.resolve_entitlements(v_uid);
  if not coalesce((v_entitlements ->> 'can_reserve')::boolean, false) then
    return jsonb_build_object(
      'success', false,
      'reason', 'NOT_MEMBER',
      'message', 'Reservations are exclusive to library members. Upgrade to Premium or add this book to your wishlist.'
    );
  end if;

  select * into v_book from public.books where id = p_book_id and status = 'active' for update;
  if not found then
    return jsonb_build_object('success', false, 'reason', 'NOT_FOUND', 'message', 'Book not found.');
  end if;

  select
    count(*) filter (where status not in ('retired', 'lost')),
    count(*) filter (where status = 'available')
  into v_circulating_count, v_available_count
  from public.copies
  where book_id = p_book_id;

  if v_circulating_count = 0 then
    return jsonb_build_object(
      'success', false,
      'reason', 'NOT_AVAILABLE',
      'message', 'This title is currently not circulating. You may submit a book suggestion instead.'
    );
  end if;

  if v_available_count > 0 then
    return jsonb_build_object(
      'success', false,
      'reason', 'PRECONDITION_FAILED',
      'message', 'A copy of this book is available on the shelf now. Add it to your borrowing cart instead.'
    );
  end if;

  if exists (
    select 1 from public.reservations
    where uid = v_uid and book_id = p_book_id and status in ('waiting', 'ready_for_pickup')
  ) then
    return jsonb_build_object('success', false, 'reason', 'DUPLICATE', 'message', 'You already have an active reservation for this book.');
  end if;

  if exists (
    select 1 from public.loan_items li
    join public.copies c on c.id = li.copy_id
    where li.uid = v_uid
      and c.book_id = p_book_id
      and li.status in ('awaiting_payment', 'payment_failed', 'ready_for_pickup', 'borrowed', 'overdue')
  ) then
    return jsonb_build_object('success', false, 'reason', 'DUPLICATE_ACTIVE_LOAN', 'message', 'You already have this book borrowed or requested.');
  end if;

  select count(*) into v_user_active_res
  from public.reservations
  where uid = v_uid and status in ('waiting', 'ready_for_pickup');

  if v_user_active_res >= 3 then
    return jsonb_build_object(
      'success', false,
      'reason', 'LIMIT_REACHED',
      'message', 'You have reached your limit of 3 concurrent active reservations.'
    );
  end if;

  select count(*) into v_queue_count
  from public.reservations
  where book_id = p_book_id and status = 'waiting';

  if v_queue_count >= 5 then
    return jsonb_build_object(
      'success', false,
      'reason', 'QUEUE_FULL',
      'message', 'Reservation queue is full (maximum 5 members in line). Please check back later or add to wishlist.'
    );
  end if;

  v_next_pos := v_queue_count + 1;

  insert into public.reservations (uid, book_id, status, queue_position)
  values (v_uid, p_book_id, 'waiting', v_next_pos)
  returning id into v_res_id;

  -- UC-14 §2.1 Step 7: clear wishlist entry to prevent duplicate notifications
  delete from public.wishlists
  where uid = v_uid and book_id = p_book_id;
  get diagnostics v_deleted_wishlist = row_count;

  update public.books
  set queue_length = v_next_pos,
      wishlist_count = greatest(0, coalesce(wishlist_count, 0) - v_deleted_wishlist),
      updated_at = v_now
  where id = p_book_id;

  return jsonb_build_object(
    'success', true,
    'reservation_id', v_res_id,
    'queue_position', v_next_pos,
    'removed_from_wishlist', (v_deleted_wishlist > 0),
    'message', format('Reservation placed! You are #%s in line.', v_next_pos)
  );
end;
$$;

-- Enforce PA5 server-authoritative mutation boundary (service_role via reserve-book Edge Function only)
revoke execute on function public.rpc_reserve_book(uuid) from public, anon, authenticated;
grant execute on function public.rpc_reserve_book(uuid) to service_role;

-- 2. Reader-safe read-only RPC to inspect the ordered FIFO waiting queue for a book (Currently Queueing view)
create or replace function public.rpc_get_book_queue(p_book_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_book record;
  v_entries jsonb := '[]'::jsonb;
begin
  if v_uid is null then
    return jsonb_build_object('success', false, 'message', 'Please sign in first.');
  end if;

  select id, title, authors, cover_path, shelf_location, total_copies, available_copies, queue_length
  into v_book
  from public.books
  where id = p_book_id;

  if not found then
    return jsonb_build_object('success', false, 'message', 'Book not found.');
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', q.id,
        'position', q.pos,
        'status', q.status,
        'is_me', (q.uid = v_uid),
        'full_name', coalesce(nullif(btrim(q.full_name), ''), 'Library Member'),
        'student_id', coalesce(nullif(btrim(q.student_id), ''), 'MEMBER'),
        'avatar_path', q.avatar_path,
        'created_at', q.created_at
      )
      order by q.pos asc
    ),
    '[]'::jsonb
  )
  into v_entries
  from (
    select
      r.id,
      r.uid,
      r.status,
      r.created_at,
      row_number() over (order by r.created_at asc, r.id asc) as pos,
      p.full_name,
      p.student_id,
      p.avatar_path
    from public.reservations r
    join public.profiles p on p.id = r.uid
    where r.book_id = p_book_id
      and r.status = 'waiting'
  ) q;

  return jsonb_build_object(
    'success', true,
    'book', jsonb_build_object(
      'id', v_book.id,
      'title', v_book.title,
      'authors', v_book.authors,
      'cover_path', v_book.cover_path,
      'shelf_location', v_book.shelf_location,
      'total_copies', v_book.total_copies,
      'available_copies', v_book.available_copies,
      'queue_length', jsonb_array_length(v_entries)
    ),
    'entries', v_entries
  );
end;
$$;

revoke execute on function public.rpc_get_book_queue(uuid) from public, anon;
grant execute on function public.rpc_get_book_queue(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
