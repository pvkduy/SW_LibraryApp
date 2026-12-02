-- =============================================================================
-- ShelfHelp — 0019_ai_assistant.sql
-- UC-17 / Spec 012-assistant (FR-AI-01..07, POL-15, POL-16)
--
-- Adds:
--   1. public.chats          (persistent threads, 30-day TTL, own-row rename/delete)
--   2. public.chat_messages  (conversation turns + grounded book_ids + metadata)
--   3. public.chat_usage_log (service-role only: tamper-proof rate limits + token/latency logs)
--   4. HNSW cosine index on public.books(embedding)
--   5. Service-role-only RPCs:
--        - rpc_match_books
--        - rpc_check_chat_rate_limit
--        - rpc_update_book_embedding
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. public.chats
-- -----------------------------------------------------------------------------
create table if not exists public.chats (
  id          uuid primary key default gen_random_uuid(),
  uid         uuid not null references public.profiles(id) on delete cascade,
  title       text not null check (char_length(btrim(title)) between 1 and 80),
  created_at  timestamptz not null default app_now(),
  updated_at  timestamptz not null default app_now(),
  expires_at  timestamptz not null default (app_now() + interval '30 days')
);

create index if not exists chats_uid_updated_idx
  on public.chats (uid, updated_at desc);

create index if not exists chats_expires_at_idx
  on public.chats (expires_at);

drop trigger if exists trg_chats_updated_at on public.chats;
create trigger trg_chats_updated_at
  before update on public.chats
  for each row execute function set_updated_at();

alter table public.chats enable row level security;

-- Column-level privilege hardening: authenticated clients may only UPDATE title
-- (never uid, created_at, or expires_at). INSERT is service_role only (chat-send).
revoke insert, update, delete on public.chats from anon, authenticated;
grant select, delete on public.chats to authenticated;
grant update (title) on public.chats to authenticated;

drop policy if exists chats_select_own on public.chats;
create policy chats_select_own on public.chats
  for select to authenticated
  using (uid = (select auth.uid()));

drop policy if exists chats_update_own_title on public.chats;
create policy chats_update_own_title on public.chats
  for update to authenticated
  using (uid = (select auth.uid()))
  with check (uid = (select auth.uid()));

drop policy if exists chats_delete_own on public.chats;
create policy chats_delete_own on public.chats
  for delete to authenticated
  using (uid = (select auth.uid()));

-- -----------------------------------------------------------------------------
-- 2. public.chat_messages
-- -----------------------------------------------------------------------------
create table if not exists public.chat_messages (
  id          uuid primary key default gen_random_uuid(),
  chat_id     uuid not null references public.chats(id) on delete cascade,
  uid         uuid not null references public.profiles(id) on delete cascade,
  role        text not null check (role in ('user', 'assistant')),
  text        text not null,
  book_ids    uuid[] not null default '{}',
  metadata    jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default app_now()
);

create index if not exists chat_messages_chat_created_idx
  on public.chat_messages (chat_id, created_at asc);

create index if not exists chat_messages_uid_created_idx
  on public.chat_messages (uid, created_at desc);

alter table public.chat_messages enable row level security;

revoke insert, update, delete on public.chat_messages from anon, authenticated;
grant select on public.chat_messages to authenticated;

drop policy if exists chat_messages_select_own on public.chat_messages;
create policy chat_messages_select_own on public.chat_messages
  for select to authenticated
  using (uid = (select auth.uid()));

-- -----------------------------------------------------------------------------
-- 3. public.chat_usage_log (service-role only — FR-AI-06 & tamper-proof POL-15)
-- Stores token counts, latency, and outcome status without storing message text.
-- -----------------------------------------------------------------------------
create table if not exists public.chat_usage_log (
  id                 uuid primary key default gen_random_uuid(),
  uid                uuid not null references public.profiles(id) on delete cascade,
  status             text not null check (status in ('ok', 'study_nudge', 'off_topic', 'prompt_injection', 'llm_fallback', 'keyword_fallback', 'no_match', 'error')),
  prompt_tokens      integer,
  completion_tokens  integer,
  latency_ms         integer,
  created_at         timestamptz not null default app_now()
);

create index if not exists chat_usage_log_uid_created_idx
  on public.chat_usage_log (uid, created_at desc);

alter table public.chat_usage_log enable row level security;
revoke all on public.chat_usage_log from anon, authenticated;

-- -----------------------------------------------------------------------------
-- 4. pgvector HNSW cosine similarity index on public.books(embedding)
-- -----------------------------------------------------------------------------
create index if not exists books_embedding_hnsw_idx
  on public.books
  using hnsw (embedding vector_cosine_ops)
  where embedding is not null;

-- -----------------------------------------------------------------------------
-- 5. Server-only RPC: rpc_match_books (FR-AI-03)
-- -----------------------------------------------------------------------------
create or replace function public.rpc_match_books(
  p_query_embedding  vector(1536),
  p_limit            integer default 12,
  p_min_similarity   double precision default 0.55,
  p_available_only   boolean default false,
  p_category         text default null,
  p_language         text default null
)
returns table (
  id                uuid,
  title             text,
  authors           text[],
  description       text,
  toc               text,
  category          text,
  field             text,
  language          text,
  keywords          text[],
  collection        text,
  shelf_location    text,
  cover_path        text,
  total_copies      integer,
  available_copies  integer,
  rating_avg        numeric,
  rating_count      integer,
  similarity        double precision
)
language sql
stable
security definer
set search_path = public, extensions
as $$
  select
    b.id,
    b.title,
    b.authors,
    b.description,
    b.toc,
    b.category,
    b.field,
    b.language,
    b.keywords,
    b.collection,
    b.shelf_location,
    b.cover_path,
    b.total_copies,
    b.available_copies,
    b.rating_avg,
    b.rating_count,
    (1.0 - (b.embedding <=> p_query_embedding))::double precision as similarity
  from public.books b
  where b.status = 'active'
    and b.embedding is not null
    and (not coalesce(p_available_only, false) or b.available_copies > 0)
    and (
      p_category is null
      or btrim(p_category) = ''
      or lower(coalesce(b.category, '')) = lower(btrim(p_category))
      or lower(coalesce(b.field, '')) = lower(btrim(p_category))
    )
    and (
      p_language is null
      or btrim(p_language) = ''
      or lower(coalesce(b.language, '')) = lower(btrim(p_language))
    )
    and (1.0 - (b.embedding <=> p_query_embedding)) >= coalesce(p_min_similarity, 0.55)
  order by b.embedding <=> p_query_embedding asc
  limit least(greatest(coalesce(p_limit, 12), 1), 25);
$$;

revoke all on function public.rpc_match_books(vector(1536), integer, double precision, boolean, text, text) from public, anon, authenticated;
grant execute on function public.rpc_match_books(vector(1536), integer, double precision, boolean, text, text) to service_role;

-- -----------------------------------------------------------------------------
-- 6. Server-only RPC: rpc_check_chat_rate_limit (POL-15, FR-AI-06)
-- Global rolling 60-minute and 24-hour quota per student across all chats.
-- -----------------------------------------------------------------------------
create or replace function public.rpc_check_chat_rate_limit(
  p_uid         uuid,
  p_hour_limit  integer default 20,
  p_day_limit   integer default 100
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_now           timestamptz := app_now();
  v_hour_cutoff   timestamptz := v_now - interval '1 hour';
  v_day_cutoff    timestamptz := v_now - interval '24 hours';
  v_hour_used     integer;
  v_day_used      integer;
  v_oldest_hour   timestamptz;
  v_oldest_day    timestamptz;
  v_allowed       boolean;
  v_reset_at      timestamptz;
begin
  select count(*)::integer, min(created_at)
    into v_hour_used, v_oldest_hour
  from public.chat_usage_log
  where uid = p_uid
    and created_at >= v_hour_cutoff
    and status not in ('llm_fallback', 'keyword_fallback', 'error');

  select count(*)::integer, min(created_at)
    into v_day_used, v_oldest_day
  from public.chat_usage_log
  where uid = p_uid
    and created_at >= v_day_cutoff
    and status not in ('llm_fallback', 'keyword_fallback', 'error');

  if v_hour_used >= p_hour_limit then
    v_allowed := false;
    v_reset_at := coalesce(v_oldest_hour, v_now) + interval '1 hour';
  elsif v_day_used >= p_day_limit then
    v_allowed := false;
    v_reset_at := coalesce(v_oldest_day, v_now) + interval '24 hours';
  else
    v_allowed := true;
    v_reset_at := null;
  end if;

  return jsonb_build_object(
    'allowed', v_allowed,
    'hour_used', v_hour_used,
    'hour_limit', p_hour_limit,
    'day_used', v_day_used,
    'day_limit', p_day_limit,
    'reset_at', v_reset_at
  );
end;
$$;

revoke all on function public.rpc_check_chat_rate_limit(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.rpc_check_chat_rate_limit(uuid, integer, integer) to service_role;

-- -----------------------------------------------------------------------------
-- 7. Server-only RPC: rpc_update_book_embedding (FR-AI-02)
-- -----------------------------------------------------------------------------
create or replace function public.rpc_update_book_embedding(
  p_book_id          uuid,
  p_embedding        vector(1536),
  p_embedding_hash   text,
  p_embedding_model  text
)
returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  update public.books
  set embedding = p_embedding,
      embedding_hash = p_embedding_hash,
      embedding_model = p_embedding_model
  where id = p_book_id;

  return found;
end;
$$;

revoke all on function public.rpc_update_book_embedding(uuid, vector(1536), text, text) from public, anon, authenticated;
grant execute on function public.rpc_update_book_embedding(uuid, vector(1536), text, text) to service_role;
