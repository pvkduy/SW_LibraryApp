-- Event-driven account and fine notifications (UC-28 / FR-NOTIF-05).

create or replace function public.notify_profile_updated()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event_key text;
begin
  if auth.uid() is null then
    return new;
  end if;
  if (new.full_name, new.phone, new.faculty, new.avatar_path)
       is not distinct from (old.full_name, old.phone, old.faculty, old.avatar_path) then
    return new;
  end if;

  v_event_key := 'profile-updated:' || old.id::text || ':' || extract(epoch from new.updated_at)::bigint::text;
  insert into public.notifications (uid, type, title, body, dedupe_key, created_by)
  values (
    new.id,
    'general',
    'Profile updated',
    'Your personal profile information was updated successfully.',
    v_event_key,
    new.id
  )
  on conflict (uid, dedupe_key) where dedupe_key is not null do nothing;
  return new;
end;
$$;

drop trigger if exists trg_profiles_notify_updated on public.profiles;
create trigger trg_profiles_notify_updated
  after update on public.profiles
  for each row execute function public.notify_profile_updated();

create or replace function public.rpc_pay_reader_charges(
  p_charge_ids uuid[],
  p_method text default 'online'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_total_amount integer := 0;
  v_charge record;
  v_receipt_number text;
  v_remaining_debt integer;
  v_reader record;
  v_event_key text;
  v_paid_count integer := 0;
begin
  if v_uid is null then
    return jsonb_build_object('success', false, 'error', 'UNAUTHORIZED');
  end if;
  if p_charge_ids is null or array_length(p_charge_ids, 1) = 0 then
    return jsonb_build_object('success', false, 'error', 'NO_CHARGES_SELECTED', 'message', 'Select at least one charge to pay.');
  end if;

  for v_charge in
    select * from public.charges
    where id = any(p_charge_ids) and uid = v_uid and status = 'unpaid'
    order by id
    for update
  loop
    v_total_amount := v_total_amount + v_charge.amount;
    v_paid_count := v_paid_count + 1;

    update public.charges
    set status = 'paid', paid_at = app_now(), updated_at = app_now()
    where id = v_charge.id;

    v_receipt_number := 'RCP-' || to_char(app_now(), 'YYYYMMDD') || '-' || upper(substring(gen_random_uuid()::text, 1, 6));
    insert into public.receipts (
      number, uid, amount, method, type, ref_type, ref_id, charge_id, notes
    ) values (
      v_receipt_number, v_uid, v_charge.amount, p_method, v_charge.type,
      'charge', v_charge.id, v_charge.id, 'Online library fine payment'
    );
  end loop;

  if v_total_amount = 0 then
    return jsonb_build_object('success', false, 'error', 'NO_PAYABLE_CHARGES', 'message', 'No selected charges are currently payable.');
  end if;

  select coalesce(sum(amount), 0)::integer into v_remaining_debt
  from public.charges where uid = v_uid and status = 'unpaid';

  update public.profiles
  set debt_outstanding = v_remaining_debt,
      status = case when v_remaining_debt = 0 and status = 'restricted' then 'active' else status end,
      updated_at = app_now()
  where id = v_uid
  returning * into v_reader;

  v_event_key := 'fine-payment:' || v_uid::text || ':' || extract(epoch from app_now())::bigint::text || ':' || v_total_amount::text;

  insert into public.notifications (uid, type, title, body, dedupe_key, created_by)
  values (
    v_uid,
    'general',
    'Fine payment completed',
    format('Your payment of %s VND was successful. %s unpaid charge(s) remain.', v_total_amount, (select count(*) from public.charges where uid = v_uid and status = 'unpaid')),
    v_event_key,
    v_uid
  )
  on conflict (uid, dedupe_key) where dedupe_key is not null do nothing;

  insert into public.notifications (uid, type, title, body, dedupe_key, created_by)
  select
    admin_profile.id,
    'general',
    v_reader.full_name || ' paid library fines',
    format('%s paid %s VND for %s charge(s). Remaining debt: %s VND.', v_reader.full_name, v_total_amount, v_paid_count, v_remaining_debt),
    v_event_key || ':admin',
    v_uid
  from public.profiles admin_profile
  where admin_profile.role = 'admin' and admin_profile.status = 'active'
  on conflict (uid, dedupe_key) where dedupe_key is not null do nothing;

  return jsonb_build_object(
    'success', true,
    'total_paid', v_total_amount,
    'remaining_debt', v_remaining_debt,
    'message', 'Fine payment completed successfully.'
  );
end;
$$;

revoke execute on function public.rpc_pay_reader_charges(uuid[], text) from public, anon, authenticated;
grant execute on function public.rpc_pay_reader_charges(uuid[], text) to service_role;

notify pgrst, 'reload schema';
