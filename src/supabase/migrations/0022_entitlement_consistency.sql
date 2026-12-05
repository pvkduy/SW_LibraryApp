create or replace function public.rpc_renew_loan(
  p_loan_item_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_item record;
  v_waiting_count integer;
  v_entitlements jsonb;
  v_max_renewals integer;
  v_current_renewals integer;
  v_renewal_days integer;
  v_new_due_date timestamptz;
begin
  if v_uid is null then
    return jsonb_build_object('success', false, 'error', 'UNAUTHORIZED', 'message', 'Please sign in.');
  end if;

  select li.*, b.id as book_id, b.title as book_title
  into v_item
  from public.loan_items li
  join public.copies c on c.id = li.copy_id
  join public.books b on b.id = c.book_id
  where li.id = p_loan_item_id;

  if not found then
    return jsonb_build_object('success', false, 'error', 'LOAN_NOT_FOUND', 'message', 'Loan not found.');
  end if;
  if v_item.uid <> v_uid then
    return jsonb_build_object('success', false, 'error', 'FORBIDDEN', 'message', 'You cannot renew this loan.');
  end if;
  if v_item.status <> 'borrowed' then
    return jsonb_build_object('success', false, 'error', 'INVALID_STATUS', 'message', 'Only an active borrowed item can be renewed.');
  end if;

  v_entitlements := public.resolve_entitlements(v_uid);
  v_max_renewals := coalesce((v_entitlements ->> 'renewals_per_loan')::integer, 1);
  v_current_renewals := greatest(coalesce(v_item.renew_count, 0), coalesce(v_item.renewals_used, 0));
  if v_current_renewals >= v_max_renewals then
    return jsonb_build_object(
      'success', false,
      'error', 'RENEWAL_LIMIT_REACHED',
      'message', format('You have reached the renewal limit (%s/%s).', v_current_renewals, v_max_renewals)
    );
  end if;

  select count(*) into v_waiting_count
  from public.reservations
  where book_id = v_item.book_id
    and status = 'waiting'
    and uid <> v_uid;
  if v_waiting_count > 0 then
    return jsonb_build_object('success', false, 'error', 'RESERVATION_HOLD', 'message', 'This book cannot be renewed while another reader is waiting.');
  end if;

  if v_item.due_date is null and v_item.due_at is null then
    return jsonb_build_object('success', false, 'error', 'MISSING_DUE_DATE', 'message', 'The loan due date is unavailable.');
  end if;

  select coalesce(max(value::integer), 7)
  into v_renewal_days
  from jsonb_array_elements_text(v_entitlements -> 'loan_days_options') value;
  v_new_due_date := greatest(v_item.due_date, v_item.due_at) + make_interval(days => v_renewal_days);

  update public.loan_items
  set due_date = v_new_due_date,
      due_at = v_new_due_date,
      renew_count = v_current_renewals + 1,
      renewals_used = v_current_renewals + 1,
      updated_at = app_now()
  where id = p_loan_item_id;

  insert into public.notifications (uid, type, title, body, dedupe_key, created_by)
  values (
    v_uid,
    'general',
    'Loan renewed',
    format('%s was renewed for %s days. New due date: %s.', v_item.book_title, v_renewal_days, to_char(v_new_due_date, 'DD Mon YYYY')),
    'loan-renewed:' || p_loan_item_id::text || ':' || (v_current_renewals + 1)::text,
    v_uid
  )
  on conflict (uid, dedupe_key) where dedupe_key is not null do nothing;

  return jsonb_build_object(
    'success', true,
    'loan_item_id', p_loan_item_id,
    'new_due_date', v_new_due_date,
    'renew_count', v_current_renewals + 1,
    'renewal_limit', v_max_renewals,
    'message', format('Renewed successfully for %s days.', v_renewal_days)
  );
end;
$$;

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
  v_queue_count integer;
  v_res_id uuid;
  v_entitlements jsonb;
begin
  if v_uid is null then
    return jsonb_build_object('success', false, 'reason', 'UNAUTHENTICATED', 'message', 'Please sign in first.');
  end if;
  select * into v_profile from public.profiles where id = v_uid;
  if not found or v_profile.status <> 'active' then
    return jsonb_build_object('success', false, 'reason', 'ACCOUNT_RESTRICTED', 'message', 'Your account is not active.');
  end if;
  if v_profile.debt_outstanding > 0 then
    return jsonb_build_object('success', false, 'reason', 'DEBT_HOLD', 'message', 'Please settle your outstanding fees first.');
  end if;

  v_entitlements := public.resolve_entitlements(v_uid);
  if not coalesce((v_entitlements ->> 'can_reserve')::boolean, false) then
    return jsonb_build_object(
      'success', false,
      'reason', 'NOT_MEMBER',
      'message', 'Book reservations require Premium membership. You can still save this book to your wishlist.'
    );
  end if;

  select * into v_book from public.books where id = p_book_id and status = 'active';
  if not found then
    return jsonb_build_object('success', false, 'reason', 'NOT_FOUND', 'message', 'Book not found.');
  end if;
  if exists (
    select 1 from public.reservations
    where uid = v_uid and book_id = p_book_id and status in ('waiting', 'ready_for_pickup')
  ) then
    return jsonb_build_object('success', false, 'reason', 'DUPLICATE', 'message', 'You already have an active reservation for this book.');
  end if;

  select count(*) into v_queue_count
  from public.reservations
  where book_id = p_book_id and status = 'waiting';
  if v_queue_count >= 5 then
    return jsonb_build_object('success', false, 'reason', 'QUEUE_FULL', 'message', 'Reservation queue is full (max 5 readers).');
  end if;

  insert into public.reservations (uid, book_id, status, queue_position)
  values (v_uid, p_book_id, 'waiting', v_queue_count + 1)
  returning id into v_res_id;
  update public.books set queue_length = queue_length + 1 where id = p_book_id;

  return jsonb_build_object(
    'success', true,
    'reservation_id', v_res_id,
    'queue_position', v_queue_count + 1,
    'message', format('Added to reservation queue (Position #%s).', v_queue_count + 1)
  );
end;
$$;

notify pgrst, 'reload schema';
