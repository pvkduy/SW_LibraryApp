-- UC-28 notification center: owner isolation, realtime, retention, and dedupe.

alter table public.notifications
  add column if not exists expires_at timestamptz;

update public.notifications
set expires_at = created_at + interval '90 days'
where expires_at is null;

alter table public.notifications
  alter column expires_at set default (app_now() + interval '90 days'),
  alter column expires_at set not null;

drop policy if exists notifications_select_own_or_admin on public.notifications;
create policy notifications_select_own on public.notifications
  for select to authenticated
  using (uid = auth.uid());

drop policy if exists notifications_update_own_read on public.notifications;
create policy notifications_update_own_read on public.notifications
  for update to authenticated
  using (uid = auth.uid())
  with check (uid = auth.uid());

drop index if exists public.notifications_dedupe_key_idx;
create unique index if not exists notifications_uid_dedupe_key_idx
  on public.notifications (uid, dedupe_key)
  where dedupe_key is not null;

create index if not exists notifications_expires_at_idx
  on public.notifications (expires_at)
  where expires_at is not null;

do $do$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'notifications'
  ) then
    alter publication supabase_realtime add table public.notifications;
  end if;
end;
$do$;

-- Pure-SQL retention job is idempotent and follows the 90-day POL-11 policy.
do $do$
begin
  if not exists (select 1 from cron.job where jobname = 'ttl-notifications') then
    perform cron.schedule(
      'ttl-notifications',
      '10 19 * * *',
      $job$delete from public.notifications where expires_at <= public.app_now()$job$
    );
  end if;
end;
$do$;

notify pgrst, 'reload schema';
