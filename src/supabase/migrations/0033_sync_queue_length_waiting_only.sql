-- =============================================================================
-- Migration 0033: Align books.queue_length with waiting-only FIFO queue
-- =============================================================================
-- `rpc_reserve_book` and `rpc_get_book_queue` (0030_reader_reservation_uc14.sql)
-- define a book's reservation queue depth strictly as `status = 'waiting'`
-- (up to 5 waiting readers). `ready_for_pickup` holds already have an assigned
-- copy waiting at the counter and are no longer in the waiting line.
--
-- `sync_book_queue_state` (0013) previously counted both `waiting` and
-- `ready_for_pickup`, causing books with 1 ready hold + 1 waiting reader to
-- display "You are #1 in queue · 2/5 waiting" while Queue Detail showed 1/5,
-- and books with 1 ready hold + 0 waiting readers to display "1/5 waiting"
-- while Queue Detail showed an empty queue.
-- =============================================================================

create or replace function public.sync_book_queue_state(p_book_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  with ranked as (
    select id, row_number() over (order by created_at asc, id asc) as rn
    from public.reservations
    where book_id = p_book_id
      and status = 'waiting'
  )
  update public.reservations r
  set queue_position = ranked.rn
  from ranked
  where r.id = ranked.id
    and r.queue_position is distinct from ranked.rn;

  update public.reservations
  set queue_position = null
  where book_id = p_book_id
    and status <> 'waiting'
    and queue_position is not null;

  update public.books
  set queue_length = (
    select count(*)
    from public.reservations
    where book_id = p_book_id
      and status = 'waiting'
  )
  where id = p_book_id;
end;
$$;

-- Recompute queue_length across all books so existing data is immediately consistent
update public.books b
set queue_length = coalesce((
  select count(*)::integer
  from public.reservations r
  where r.book_id = b.id
    and r.status = 'waiting'
), 0)
where b.queue_length is distinct from coalesce((
  select count(*)::integer
  from public.reservations r
  where r.book_id = b.id
    and r.status = 'waiting'
), 0);
