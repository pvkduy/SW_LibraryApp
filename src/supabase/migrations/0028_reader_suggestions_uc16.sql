-- =============================================================================
-- ShelfHelp — 0028_reader_suggestions_uc16.sql
-- Completes UC-16 (Reader Book Suggestions: FR-SUGG-01, FR-SUGG-02, FR-SUGG-03):
--   * Optional metadata columns on suggestions (edition, publish_year, category)
--   * ISBN checksum helper (10-digit & 13-digit)
--   * rpc_find_suggestion_matches: live catalog & open-group deduplication
--   * rpc_submit_suggestion_for_user: validated submission, max-5-open quota,
--     ISBN + accent-insensitive >=0.85 similarity grouping
--   * rpc_withdraw_suggestion_for_user: withdraw pending suggestion & restore quota
-- =============================================================================

alter table public.suggestions
  add column if not exists edition text,
  add column if not exists publish_year integer,
  add column if not exists category text;

-- Helper: validate ISBN-10 or ISBN-13 checksum after stripping hyphens/spaces
create or replace function public.is_valid_isbn(p_raw text)
returns boolean
language plpgsql
immutable
as $$
declare
  v_clean text;
  v_sum integer := 0;
  v_i integer;
  v_ch text;
  v_val integer;
begin
  v_clean := upper(regexp_replace(coalesce(p_raw, ''), '[^0-9Xx]', '', 'g'));

  if length(v_clean) = 10 then
    if v_clean !~ '^[0-9]{9}[0-9X]$' then
      return false;
    end if;
    for v_i in 1..10 loop
      v_ch := substr(v_clean, v_i, 1);
      v_val := case when v_ch = 'X' then 10 else v_ch::integer end;
      v_sum := v_sum + (11 - v_i) * v_val;
    end loop;
    return (v_sum % 11) = 0;
  elsif length(v_clean) = 13 then
    if v_clean !~ '^[0-9]{13}$' then
      return false;
    end if;
    for v_i in 1..13 loop
      v_val := substr(v_clean, v_i, 1)::integer;
      v_sum := v_sum + v_val * (case when (v_i % 2) = 1 then 1 else 3 end);
    end loop;
    return (v_sum % 10) = 0;
  end if;

  return false;
end;
$$;

-- Read-only live deduplication RPC for Reader suggestion form (FR-SUGG-01)
create or replace function public.rpc_find_suggestion_matches(
  p_title text default null,
  p_author text default null,
  p_isbn text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_isbn_clean text := nullif(upper(regexp_replace(coalesce(p_isbn, ''), '[^0-9Xx]', '', 'g')), '');
  v_title_norm text := nullif(btrim(lower(public.immutable_unaccent(coalesce(p_title, '')))), '');
  v_author_norm text := nullif(btrim(lower(public.immutable_unaccent(coalesce(p_author, '')))), '');
  v_catalog jsonb := '[]'::jsonb;
  v_groups jsonb := '[]'::jsonb;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  if v_isbn_clean is null and (v_title_norm is null or length(v_title_norm) < 3) then
    return jsonb_build_object('catalog_matches', v_catalog, 'group_matches', v_groups);
  end if;

  select coalesce(jsonb_agg(row_to_json(c)), '[]'::jsonb)
  into v_catalog
  from (
    select
      b.id,
      b.title,
      coalesce(array_to_string(b.authors, ', '), 'Unknown Author') as authors,
      b.isbn13,
      b.isbn10,
      b.cover_path,
      b.available_copies,
      b.total_copies
    from public.books b
    where b.status = 'active'
      and (
        (v_isbn_clean is not null and (b.isbn13 = v_isbn_clean or b.isbn10 = v_isbn_clean))
        or (
          v_title_norm is not null
          and length(v_title_norm) >= 3
          and (
            lower(public.immutable_unaccent(b.title)) like '%' || v_title_norm || '%'
            or similarity(lower(public.immutable_unaccent(b.title)), v_title_norm) >= 0.45
          )
        )
      )
    order by
      case when v_isbn_clean is not null and (b.isbn13 = v_isbn_clean or b.isbn10 = v_isbn_clean) then 0 else 1 end,
      case when v_title_norm is not null then similarity(lower(public.immutable_unaccent(b.title)), v_title_norm) else 0 end desc,
      b.title asc
    limit 3
  ) c;

  select coalesce(jsonb_agg(row_to_json(g)), '[]'::jsonb)
  into v_groups
  from (
    select
      sg.id,
      sg.canonical_title,
      sg.canonical_author,
      sg.isbn_norm,
      sg.demand,
      sg.status,
      exists (
        select 1
        from public.suggestions s
        where s.group_id = sg.id
          and s.uid = v_uid
          and s.status in ('pending', 'in_batch')
      ) as already_voted
    from public.suggestion_groups sg
    where sg.status = 'pending'
      and sg.demand > 0
      and (
        (v_isbn_clean is not null and sg.isbn_norm = v_isbn_clean)
        or (
          v_title_norm is not null
          and length(v_title_norm) >= 3
          and (
            lower(public.immutable_unaccent(sg.canonical_title)) like '%' || v_title_norm || '%'
            or similarity(
              lower(public.immutable_unaccent(sg.canonical_title || ' ' || coalesce(sg.canonical_author, ''))),
              lower(public.immutable_unaccent(coalesce(p_title, '') || ' ' || coalesce(p_author, '')))
            ) >= 0.45
            or similarity(lower(public.immutable_unaccent(sg.canonical_title)), v_title_norm) >= 0.45
          )
        )
      )
    order by
      case when v_isbn_clean is not null and sg.isbn_norm = v_isbn_clean then 0 else 1 end,
      sg.demand desc,
      sg.created_at desc
    limit 3
  ) g;

  return jsonb_build_object(
    'catalog_matches', v_catalog,
    'group_matches', v_groups
  );
end;
$$;

-- Server-authoritative submission RPC (FR-SUGG-01, FR-SUGG-03, POL-12, DEC-31)
create or replace function public.rpc_submit_suggestion_for_user(
  p_user_id uuid,
  p_title text,
  p_author text,
  p_isbn text default null,
  p_link text default null,
  p_reason text default null,
  p_group_id uuid default null,
  p_edition text default null,
  p_publish_year integer default null,
  p_category text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile record;
  v_open_count integer := 0;
  v_title text := btrim(coalesce(p_title, ''));
  v_author text := btrim(coalesce(p_author, ''));
  v_isbn_clean text := nullif(upper(regexp_replace(coalesce(p_isbn, ''), '[^0-9Xx]', '', 'g')), '');
  v_link text := nullif(btrim(coalesce(p_link, '')), '');
  v_reason text := btrim(coalesce(p_reason, ''));
  v_edition text := nullif(btrim(coalesce(p_edition, '')), '');
  v_category text := nullif(btrim(coalesce(p_category, '')), '');
  v_group_id uuid := null;
  v_joined_existing boolean := false;
  v_suggestion record;
  v_group_demand integer := 0;
  v_norm_pair text;
begin
  select id, status, role into v_profile
  from public.profiles
  where id = p_user_id;

  if not found then
    return jsonb_build_object('success', false, 'reason', 'NOT_FOUND', 'error', 'User profile not found.');
  end if;

  if v_profile.status <> 'active' then
    return jsonb_build_object('success', false, 'reason', 'ACCOUNT_RESTRICTED', 'error', 'Restricted or inactive accounts cannot submit book suggestions.');
  end if;

  if length(v_title) < 2 then
    return jsonb_build_object('success', false, 'reason', 'VALIDATION_FAILED', 'error', 'Book title is required (at least 2 characters).');
  end if;

  if length(v_author) < 2 then
    return jsonb_build_object('success', false, 'reason', 'VALIDATION_FAILED', 'error', 'Author is required (at least 2 characters).');
  end if;

  if v_isbn_clean is null and v_link is null then
    return jsonb_build_object('success', false, 'reason', 'VALIDATION_FAILED', 'error', 'Provide either a valid ISBN-10/13 or an http(s) reference link.');
  end if;

  if v_isbn_clean is not null and not public.is_valid_isbn(v_isbn_clean) then
    return jsonb_build_object('success', false, 'reason', 'VALIDATION_FAILED', 'error', 'ISBN checksum is invalid. Enter a valid ISBN-10 or ISBN-13.');
  end if;

  if v_link is not null and v_link !~* '^https?://[^\s]+$' then
    return jsonb_build_object('success', false, 'reason', 'VALIDATION_FAILED', 'error', 'Reference link must start with http:// or https://.');
  end if;

  if length(v_reason) < 10 or length(v_reason) > 500 then
    return jsonb_build_object('success', false, 'reason', 'VALIDATION_FAILED', 'error', 'Academic justification must be between 10 and 500 characters.');
  end if;

  -- POL-12 / DEC-31: Maximum 5 open suggestions per student
  select count(*) into v_open_count
  from public.suggestions
  where uid = p_user_id and status = 'pending';

  if v_open_count >= 5 then
    return jsonb_build_object(
      'success', false,
      'reason', 'QUOTA_EXCEEDED',
      'error', 'You have reached your limit of 5 open suggestions. Withdraw an existing request or wait for review.'
    );
  end if;

  -- 1. Explicit group attach if valid pending group
  if p_group_id is not null then
    select id into v_group_id
    from public.suggestion_groups
    where id = p_group_id and status = 'pending'
    for update;
    if found then
      v_joined_existing := true;
    end if;
  end if;

  -- 2. Automatic grouping by normalized ISBN (FR-SUGG-03)
  if v_group_id is null and v_isbn_clean is not null then
    select id into v_group_id
    from public.suggestion_groups
    where status = 'pending' and isbn_norm = v_isbn_clean
    order by demand desc, created_at asc
    limit 1
    for update;
    if found then
      v_joined_existing := true;
    end if;
  end if;

  -- 3. Automatic grouping by accent-insensitive title+author similarity >= 0.85 (DEC-31)
  if v_group_id is null then
    v_norm_pair := lower(public.immutable_unaccent(v_title || ' ' || v_author));
    select sg.id into v_group_id
    from public.suggestion_groups sg
    where sg.status = 'pending'
      and sg.demand > 0
      and (
        lower(public.immutable_unaccent(sg.canonical_title || ' ' || coalesce(sg.canonical_author, ''))) = v_norm_pair
        or similarity(
          lower(public.immutable_unaccent(sg.canonical_title || ' ' || coalesce(sg.canonical_author, ''))),
          v_norm_pair
        ) >= 0.85
      )
    order by
      similarity(
        lower(public.immutable_unaccent(sg.canonical_title || ' ' || coalesce(sg.canonical_author, ''))),
        v_norm_pair
      ) desc,
      sg.created_at asc
    limit 1
    for update;
    if found then
      v_joined_existing := true;
    end if;
  end if;

  -- Prevent duplicate active vote by same student on the same group
  if v_group_id is not null then
    if exists (
      select 1
      from public.suggestions
      where group_id = v_group_id
        and uid = p_user_id
        and status in ('pending', 'in_batch')
    ) then
      return jsonb_build_object(
        'success', false,
        'reason', 'ALREADY_EXISTS',
        'error', 'You already have an active suggestion for this book.'
      );
    end if;
  else
    insert into public.suggestion_groups (
      canonical_title, canonical_author, isbn_norm, category, demand, status
    ) values (
      v_title, v_author, v_isbn_clean, v_category, 0, 'pending'
    )
    returning id into v_group_id;
  end if;

  insert into public.suggestions (
    uid, group_id, title, author, isbn_norm, link, reason, edition, publish_year, category, status
  ) values (
    p_user_id, v_group_id, v_title, v_author, v_isbn_clean, v_link, v_reason, v_edition, p_publish_year, v_category, 'pending'
  )
  returning * into v_suggestion;

  -- Recalculate distinct-student demand on group
  select count(distinct uid)::integer into v_group_demand
  from public.suggestions
  where group_id = v_group_id and status <> 'withdrawn';

  update public.suggestion_groups
  set demand = v_group_demand,
      isbn_norm = coalesce(isbn_norm, v_isbn_clean),
      category = coalesce(category, v_category),
      updated_at = app_now()
  where id = v_group_id;

  return jsonb_build_object(
    'success', true,
    'suggestion_id', v_suggestion.id,
    'group_id', v_group_id,
    'joined_existing', v_joined_existing,
    'group_demand', v_group_demand,
    'open_count', v_open_count + 1
  );
end;
$$;

-- Server-authoritative withdraw RPC (FR-SUGG-02)
create or replace function public.rpc_withdraw_suggestion_for_user(
  p_user_id uuid,
  p_suggestion_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sug record;
  v_new_demand integer := 0;
begin
  select * into v_sug
  from public.suggestions
  where id = p_suggestion_id and uid = p_user_id
  for update;

  if not found then
    return jsonb_build_object('success', false, 'reason', 'NOT_FOUND', 'error', 'Suggestion not found.');
  end if;

  if v_sug.status <> 'pending' then
    return jsonb_build_object('success', false, 'reason', 'STATUS_CHANGED', 'error', 'Only pending suggestions can be withdrawn.');
  end if;

  update public.suggestions
  set status = 'withdrawn',
      updated_at = app_now()
  where id = p_suggestion_id;

  if v_sug.group_id is not null then
    select count(distinct uid)::integer into v_new_demand
    from public.suggestions
    where group_id = v_sug.group_id and status <> 'withdrawn';

    update public.suggestion_groups
    set demand = v_new_demand,
        updated_at = app_now()
    where id = v_sug.group_id;
  end if;

  return jsonb_build_object(
    'success', true,
    'suggestion_id', p_suggestion_id,
    'status', 'withdrawn',
    'group_demand', v_new_demand
  );
end;
$$;

-- Permissions
revoke execute on function public.rpc_find_suggestion_matches(text, text, text) from public, anon;
grant execute on function public.rpc_find_suggestion_matches(text, text, text) to authenticated, service_role;

revoke execute on function public.rpc_submit_suggestion_for_user(uuid, text, text, text, text, text, uuid, text, integer, text) from public, anon, authenticated;
grant execute on function public.rpc_submit_suggestion_for_user(uuid, text, text, text, text, text, uuid, text, integer, text) to service_role;

revoke execute on function public.rpc_withdraw_suggestion_for_user(uuid, uuid) from public, anon, authenticated;
grant execute on function public.rpc_withdraw_suggestion_for_user(uuid, uuid) to service_role;
