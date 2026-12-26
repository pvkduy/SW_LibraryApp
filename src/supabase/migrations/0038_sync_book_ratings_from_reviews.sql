-- =============================================================================
-- Migration 0038: Sync denormalized books.rating_count / books.rating_avg
-- strictly from public.book_reviews (removes seeded placeholder rating totals).
-- =============================================================================

-- 1. Backfill every book's rating_count and rating_avg from actual book_reviews.
with review_stats as (
  select
    b.id,
    count(r.id)::integer as actual_count,
    round(avg(r.rating)::numeric, 2) as actual_avg
  from public.books b
  left join public.book_reviews r on r.book_id = b.id
  group by b.id
)
update public.books b
set rating_count = rs.actual_count,
    rating_avg = rs.actual_avg
from review_stats rs
where b.id = rs.id
  and (
    b.rating_count is distinct from rs.actual_count
    or b.rating_avg is distinct from rs.actual_avg
  );

-- 2. Extend public.job_reconcile() so periodic reconciliation and demo seeding
--    always keep books.rating_count / books.rating_avg consistent with book_reviews.
create or replace function public.job_reconcile()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_books_fixed    integer := 0;
  v_profiles_fixed integer := 0;
begin
  with copy_counts as (
    select
      book_id,
      count(*) filter (where status <> 'retired')::integer as actual_total,
      count(*) filter (where status = 'available')::integer as actual_avail
    from public.copies
    group by book_id
  ),
  review_stats as (
    select
      book_id,
      count(*)::integer as actual_rating_count,
      round(avg(rating)::numeric, 2) as actual_rating_avg
    from public.book_reviews
    group by book_id
  ),
  expected as (
    select
      b.id,
      coalesce(cc.actual_total, 0)::integer as actual_total,
      coalesce(cc.actual_avail, 0)::integer as actual_avail,
      coalesce(rs.actual_rating_count, 0)::integer as actual_rating_count,
      rs.actual_rating_avg as actual_rating_avg
    from public.books b
    left join copy_counts cc on cc.book_id = b.id
    left join review_stats rs on rs.book_id = b.id
  )
  update public.books b
  set total_copies = expected.actual_total,
      available_copies = expected.actual_avail,
      rating_count = expected.actual_rating_count,
      rating_avg = expected.actual_rating_avg
  from expected
  where b.id = expected.id
    and (
      b.total_copies is distinct from expected.actual_total
      or b.available_copies is distinct from expected.actual_avail
      or b.rating_count is distinct from expected.actual_rating_count
      or b.rating_avg is distinct from expected.actual_rating_avg
    );
  get diagnostics v_books_fixed = row_count;

  with debts as (
    select
      p.id,
      coalesce(sum(ch.amount) filter (where ch.status = 'unpaid'), 0)::integer as actual_debt
    from public.profiles p
    left join public.charges ch on ch.uid = p.id
    group by p.id
  )
  update public.profiles p
  set debt_outstanding = debts.actual_debt
  from debts
  where p.id = debts.id
    and p.debt_outstanding is distinct from debts.actual_debt;
  get diagnostics v_profiles_fixed = row_count;

  return jsonb_build_object(
    'success', true,
    'books_reconciled', v_books_fixed,
    'profiles_reconciled', v_profiles_fixed
  );
end;
$$;

revoke execute on function public.job_reconcile() from public, anon, authenticated;
grant execute on function public.job_reconcile() to service_role;
