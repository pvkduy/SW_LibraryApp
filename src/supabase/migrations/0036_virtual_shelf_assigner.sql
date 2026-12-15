-- =============================================================================
-- ShelfHelp — 0036_virtual_shelf_assigner.sql
--
-- Implements a deterministic category-based Virtual Shelf Assigner matching
-- the library's floor/wing/section taxonomy (20 active copies per shelf,
-- automatically overflowing 01 -> 02 -> 03 ... within the category section).
--
-- Replaces blank/unassigned shelves and the 'STAGING' placeholder across:
--   * public.rpc_save_book (manual book addition / edit)
--   * public.rpc_add_copies (adding copies to existing title)
--   * public.rpc_import_books (CSV bulk import)
--   * public.rpc_receive_batch_line_for_admin (acquisition shipment receiving)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Virtual Shelf Assigner helper
-- -----------------------------------------------------------------------------
create or replace function public.assign_virtual_shelf_location(
  p_category text default null,
  p_copies_needed integer default 1,
  p_capacity integer default 20
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_norm text := lower(btrim(coalesce(p_category, '')));
  v_prefix text;
  v_wing text;
  v_needed integer := greatest(1, coalesce(p_copies_needed, 1));
  v_cap integer := greatest(1, coalesce(p_capacity, 20));
  v_idx integer;
  v_candidate text;
  v_current integer;
begin
  -- Map category & common suggestion/import aliases to physical floor/section/wing
  if v_norm like '%computer%' or v_norm like '%software%' or v_norm like '%programming%'
     or v_norm like '%technology%' or v_norm like '%engineering%' or v_norm = 'cs' then
    v_prefix := 'Floor 2 • Shelf CS';
    v_wing := 'West Wing';
  elsif v_norm like '%natural science%' or v_norm like '%biology%' or v_norm like '%chemistry%'
     or v_norm like '%ecology%' or v_norm like '%environment%' then
    v_prefix := 'Floor 2 • Shelf NS';
    v_wing := 'East Wing';
  elsif v_norm like '%science%' or v_norm like '%math%' or v_norm like '%physics%'
     or v_norm like '%data%' or v_norm like '%statistic%' then
    v_prefix := 'Floor 2 • Shelf SC';
    v_wing := 'East Wing';
  elsif v_norm like '%non-fiction%' or v_norm like '%nonfiction%' or v_norm like '%business%'
     or v_norm like '%econom%' or v_norm like '%social%' or v_norm like '%humanit%'
     or v_norm like '%history%' or v_norm like '%psycholog%' or v_norm like '%self%' then
    v_prefix := 'Floor 1 • Shelf NF';
    v_wing := 'North Wing';
  elsif v_norm like '%fiction%' or v_norm like '%novel%' or v_norm like '%sci-fi%'
     or v_norm like '%fantasy%' then
    v_prefix := 'Floor 3 • Shelf FI';
    v_wing := 'South Wing';
  elsif v_norm like '%art%' or v_norm like '%design%' or v_norm like '%architect%'
     or v_norm like '%literature%' or v_norm like '%music%' or v_norm like '%ux%' then
    v_prefix := 'Floor 3 • Shelf AR';
    v_wing := 'West Wing';
  else
    v_prefix := 'Floor 1 • Shelf GN';
    v_wing := 'Main Hall';
  end if;

  for v_idx in 1..99 loop
    v_candidate := format('%s-%s (%s)', v_prefix, lpad(v_idx::text, 2, '0'), v_wing);

    select count(*)::integer into v_current
    from public.copies
    where shelf_location = v_candidate
      and status <> 'retired';

    -- Prefer a shelf that fits the entire incoming batch; if batch > capacity, pick first shelf with room
    if (v_needed <= v_cap and v_current + v_needed <= v_cap)
       or (v_needed > v_cap and v_current < v_cap) then
      return v_candidate;
    end if;
  end loop;

  return format('%s-99 (%s)', v_prefix, v_wing);
end;
$$;

revoke execute on function public.assign_virtual_shelf_location(text, integer, integer) from public, anon, authenticated;
grant execute on function public.assign_virtual_shelf_location(text, integer, integer) to service_role;

-- -----------------------------------------------------------------------------
-- 2. Update rpc_save_book: auto-assign shelf when blank or 'STAGING'
-- -----------------------------------------------------------------------------
create or replace function public.rpc_save_book(
  p_actor_id uuid,
  p_book jsonb,
  p_copies jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid;
  v_book public.books%rowtype;
  v_id uuid;
  v_existing uuid;
  v_status text;
  v_collection text;
  v_copy jsonb;
  v_barcode text;
  v_condition text;
  v_shelf text;
  v_source text;
  v_copies jsonb;
  v_title text;
  v_authors text[];
  v_keywords text[];
  v_category text;
  v_raw_shelf text;
  v_assigned_shelf text;
  v_incoming_copies integer;
begin
  v_actor := public.inventory_require_admin(p_actor_id);

  v_title := btrim(coalesce(p_book->>'title', ''));
  if v_title = '' then
    return jsonb_build_object('success', false, 'reason', 'VALIDATION_FAILED',
                              'message', 'Title is required');
  end if;

  v_authors := array(
    select jsonb_array_elements_text(coalesce(p_book->'authors', '[]'::jsonb))
  );
  v_keywords := array(
    select jsonb_array_elements_text(coalesce(p_book->'keywords', '[]'::jsonb))
  );

  v_status := coalesce(nullif(p_book->>'status', ''), 'active');
  if v_status not in ('active', 'draft') then
    return jsonb_build_object('success', false, 'reason', 'VALIDATION_FAILED',
                              'message', 'Book status must be active or draft');
  end if;

  v_collection := coalesce(nullif(p_book->>'collection', ''), 'standard');
  if v_collection not in ('standard', 'premium') then
    return jsonb_build_object('success', false, 'reason', 'VALIDATION_FAILED',
                              'message', 'Collection must be standard or premium');
  end if;

  v_id := nullif(p_book->>'id', '')::uuid;
  v_category := nullif(btrim(coalesce(p_book->>'category', '')), '');
  v_raw_shelf := nullif(btrim(coalesce(p_book->>'shelf_location', '')), '');
  if upper(coalesce(v_raw_shelf, '')) = 'STAGING' then
    v_raw_shelf := null;
  end if;

  v_incoming_copies := case
    when jsonb_typeof(coalesce(p_copies, '[]'::jsonb)) = 'array' then greatest(1, jsonb_array_length(p_copies))
    else 1
  end;

  if nullif(p_book->>'isbn13', '') is not null then
    select id into v_existing
    from public.books
    where isbn13 = nullif(p_book->>'isbn13', '')
      and (v_id is null or id <> v_id)
    limit 1;

    if v_existing is not null then
      return jsonb_build_object(
        'success', false,
        'reason', 'DUPLICATE',
        'message', 'This ISBN is already registered in the catalog.',
        'existing_book_id', v_existing
      );
    end if;
  end if;

  if v_id is null then
    v_assigned_shelf := coalesce(
      v_raw_shelf,
      public.assign_virtual_shelf_location(v_category, v_incoming_copies)
    );

    insert into public.books (
      title, authors, isbn10, isbn13, publisher, year, language, category, field,
      description, toc, keywords, collection, replacement_price, shelf_location,
      cover_path, status
    ) values (
      v_title,
      v_authors,
      nullif(p_book->>'isbn10', ''),
      nullif(p_book->>'isbn13', ''),
      nullif(p_book->>'publisher', ''),
      nullif(p_book->>'year', '')::integer,
      nullif(p_book->>'language', ''),
      v_category,
      nullif(p_book->>'field', ''),
      nullif(p_book->>'description', ''),
      nullif(p_book->>'toc', ''),
      v_keywords,
      v_collection,
      nullif(p_book->>'replacement_price', '')::integer,
      v_assigned_shelf,
      nullif(p_book->>'cover_path', ''),
      v_status
    )
    returning * into v_book;
  else
    select * into v_book from public.books where id = v_id for update;
    if not found then
      return jsonb_build_object('success', false, 'reason', 'NOT_FOUND',
                                'message', 'Book not found');
    end if;

    v_assigned_shelf := coalesce(
      v_raw_shelf,
      case when upper(btrim(coalesce(v_book.shelf_location, ''))) in ('', 'STAGING') then null else v_book.shelf_location end,
      public.assign_virtual_shelf_location(coalesce(v_category, v_book.category), v_incoming_copies)
    );

    update public.books
    set title = v_title,
        authors = case when p_book ? 'authors' then v_authors else authors end,
        isbn10 = nullif(p_book->>'isbn10', ''),
        isbn13 = nullif(p_book->>'isbn13', ''),
        publisher = nullif(p_book->>'publisher', ''),
        year = nullif(p_book->>'year', '')::integer,
        language = nullif(p_book->>'language', ''),
        category = v_category,
        field = nullif(p_book->>'field', ''),
        description = nullif(p_book->>'description', ''),
        toc = nullif(p_book->>'toc', ''),
        keywords = case when p_book ? 'keywords' then v_keywords else keywords end,
        collection = v_collection,
        replacement_price = nullif(p_book->>'replacement_price', '')::integer,
        shelf_location = v_assigned_shelf,
        cover_path = case when p_book ? 'cover_path' then nullif(p_book->>'cover_path', '') else cover_path end,
        status = v_status,
        embedding_hash = case
          when v_book.title is distinct from v_title
            or v_book.authors is distinct from case when p_book ? 'authors' then v_authors else v_book.authors end
            or v_book.description is distinct from nullif(p_book->>'description', '')
            or v_book.keywords is distinct from case when p_book ? 'keywords' then v_keywords else v_book.keywords end
            or v_book.category is distinct from v_category
          then null
          else embedding_hash
        end
    where id = v_id
    returning * into v_book;
  end if;

  perform public.inventory_set_context(
    v_actor,
    'manual_addition',
    case when v_id is null then 'Initial catalog registration' else 'Copy added to existing title' end,
    'book', v_book.id
  );

  for v_copy in select * from jsonb_array_elements(coalesce(p_copies, '[]'::jsonb)) loop
    v_condition := coalesce(nullif(v_copy->>'condition', ''), 'good');
    if v_condition not in ('good', 'fair', 'poor', 'damaged') then
      v_condition := 'good';
    end if;
    v_shelf := nullif(btrim(coalesce(v_copy->>'shelf_location', '')), '');
    if upper(coalesce(v_shelf, '')) = 'STAGING' then
      v_shelf := null;
    end if;
    v_shelf := coalesce(v_shelf, v_book.shelf_location);
    v_source := coalesce(nullif(v_copy->>'source_type', ''), 'manual_addition');
    v_barcode := nullif(v_copy->>'barcode', '');
    if v_barcode is null or exists (select 1 from public.copies where barcode = v_barcode) then
      v_barcode := public.next_copy_barcode(v_book.id);
    end if;

    insert into public.copies (book_id, barcode, status, shelf_location, condition, source_type)
    values (v_book.id, v_barcode, 'available', v_shelf, v_condition, v_source);
  end loop;

  select coalesce(jsonb_agg(to_jsonb(c) order by c.created_at), '[]'::jsonb)
  into v_copies
  from public.copies c
  where c.book_id = v_book.id;

  select * into v_book from public.books where id = v_book.id;

  return jsonb_build_object(
    'success', true,
    'book', to_jsonb(v_book),
    'copies', v_copies
  );
end;
$$;

revoke execute on function public.rpc_save_book(uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.rpc_save_book(uuid, jsonb, jsonb) to service_role;

-- -----------------------------------------------------------------------------
-- 3. Update rpc_add_copies: auto-assign shelf if book/copy shelf is empty/STAGING
-- -----------------------------------------------------------------------------
create or replace function public.rpc_add_copies(
  p_actor_id uuid,
  p_book_id uuid,
  p_copies jsonb,
  p_reason text default 'Copies added to existing title'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid;
  v_book public.books%rowtype;
  v_copy jsonb;
  v_barcode text;
  v_condition text;
  v_shelf text;
  v_default_shelf text;
  v_source text;
  v_created jsonb := '[]'::jsonb;
  v_row public.copies%rowtype;
begin
  v_actor := public.inventory_require_admin(p_actor_id);

  select * into v_book from public.books where id = p_book_id for update;
  if not found then
    return jsonb_build_object('success', false, 'reason', 'NOT_FOUND', 'message', 'Book not found');
  end if;

  if jsonb_typeof(coalesce(p_copies, '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p_copies, '[]'::jsonb)) = 0 then
    return jsonb_build_object('success', false, 'reason', 'VALIDATION_FAILED',
                              'message', 'At least one copy is required');
  end if;

  v_default_shelf := nullif(btrim(coalesce(v_book.shelf_location, '')), '');
  if upper(coalesce(v_default_shelf, '')) = 'STAGING' then
    v_default_shelf := null;
  end if;
  if v_default_shelf is null then
    v_default_shelf := public.assign_virtual_shelf_location(v_book.category, jsonb_array_length(p_copies));
    update public.books set shelf_location = v_default_shelf where id = v_book.id;
  end if;

  perform public.inventory_set_context(v_actor, 'manual_addition', p_reason, 'book', v_book.id);

  for v_copy in select * from jsonb_array_elements(p_copies) loop
    v_condition := coalesce(nullif(v_copy->>'condition', ''), 'good');
    if v_condition not in ('good', 'fair', 'poor', 'damaged') then
      v_condition := 'good';
    end if;
    v_shelf := nullif(btrim(coalesce(v_copy->>'shelf_location', '')), '');
    if upper(coalesce(v_shelf, '')) = 'STAGING' then
      v_shelf := null;
    end if;
    v_shelf := coalesce(v_shelf, v_default_shelf);
    v_source := coalesce(nullif(v_copy->>'source_type', ''), 'manual_addition');
    v_barcode := nullif(v_copy->>'barcode', '');
    if v_barcode is null or exists (select 1 from public.copies where barcode = v_barcode) then
      v_barcode := public.next_copy_barcode(v_book.id);
    end if;

    insert into public.copies (book_id, barcode, status, shelf_location, condition, source_type)
    values (v_book.id, v_barcode, 'available', v_shelf, v_condition, v_source)
    returning * into v_row;

    v_created := v_created || to_jsonb(v_row);
  end loop;

  return jsonb_build_object('success', true, 'copies', v_created);
end;
$$;

revoke execute on function public.rpc_add_copies(uuid, uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.rpc_add_copies(uuid, uuid, jsonb, text) to service_role;

-- -----------------------------------------------------------------------------
-- 4. Update rpc_receive_batch_line_for_admin: replace 'STAGING' with virtual shelf
-- -----------------------------------------------------------------------------
create or replace function public.rpc_receive_batch_line_for_admin(
  p_admin_id uuid,
  p_line_id uuid,
  p_staging_location text default null,
  p_discrepancy_note text default null,
  p_book_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin_name text;
  v_line record;
  v_batch record;
  v_book_id uuid;
  v_book_shelf text;
  v_book_category text;
  v_copy_id uuid;
  v_barcode text;
  v_barcodes text[] := '{}';
  v_i integer;
  v_remaining integer := 0;
  v_batch_closed boolean := false;
  v_req record;
  v_waiting_res record;
  v_pickup_code text;
  v_promoted_count integer := 0;
  v_explicit_loc text;
  v_loc text;
begin
  select full_name into v_admin_name
  from public.profiles
  where id = p_admin_id and role = 'admin' and status = 'active';
  if not found then
    raise exception 'FORBIDDEN_ROLE' using errcode = '42501';
  end if;

  select * into v_line from public.batch_lines where id = p_line_id for update;
  if not found then
    return jsonb_build_object('success', false, 'reason', 'NOT_FOUND', 'error', 'Batch line not found.');
  end if;

  if v_line.status = 'received' then
    return jsonb_build_object('success', false, 'reason', 'STATUS_CHANGED', 'error', 'This batch line has already been received.');
  end if;

  select * into v_batch from public.batches where id = v_line.batch_id for update;
  if v_batch.status <> 'ordered' then
    return jsonb_build_object('success', false, 'reason', 'STATUS_CHANGED', 'error', 'Mark the batch as ordered before receiving shipment lines.');
  end if;

  -- Resolve or create catalog Book record
  v_book_id := coalesce(p_book_id, v_line.book_id);
  if v_book_id is null and v_line.isbn13 is not null then
    select id into v_book_id from public.books where isbn13 = v_line.isbn13 limit 1;
  end if;

  if v_book_id is not null then
    select shelf_location, category into v_book_shelf, v_book_category
    from public.books
    where id = v_book_id;
  end if;

  v_book_category := coalesce(
    nullif(btrim(coalesce(v_book_category, '')), ''),
    (select nullif(btrim(coalesce(category, '')), '') from public.suggestion_groups where id = v_line.suggestion_group_id),
    'General'
  );

  v_explicit_loc := nullif(btrim(coalesce(p_staging_location, '')), '');
  if upper(coalesce(v_explicit_loc, '')) = 'STAGING' then
    v_explicit_loc := null;
  end if;

  if upper(btrim(coalesce(v_book_shelf, ''))) in ('', 'STAGING') then
    v_book_shelf := null;
  end if;

  -- Assign shelf: explicit staff input -> existing book shelf -> category virtual shelf assigner
  v_loc := coalesce(
    v_explicit_loc,
    v_book_shelf,
    public.assign_virtual_shelf_location(v_book_category, v_line.qty_expected)
  );

  if v_book_id is null then
    insert into public.books (
      title, authors, isbn13, category, collection, replacement_price, shelf_location, status
    ) values (
      v_line.title,
      array[coalesce(nullif(btrim(coalesce(v_line.author, '')), ''), 'Unknown Author')],
      nullif(btrim(coalesce(v_line.isbn13, '')), ''),
      v_book_category,
      'standard',
      150000,
      v_loc,
      'active'
    )
    returning id into v_book_id;
  elsif v_book_shelf is null then
    update public.books
    set shelf_location = v_loc, updated_at = app_now()
    where id = v_book_id;
  end if;

  -- Create copies via batch_receipt inventory transactions
  perform public.inventory_set_context(
    p_admin_id,
    'batch_receipt',
    'Received in batch "' || v_batch.name || '"' || case when coalesce(btrim(p_discrepancy_note), '') <> '' then ' · Note: ' || btrim(p_discrepancy_note) else '' end,
    'batch',
    v_batch.id
  );

  for v_i in 1..v_line.qty_expected loop
    v_barcode := public.next_copy_barcode(v_book_id);
    insert into public.copies (book_id, barcode, status, shelf_location, condition, source_type, source_ref)
    values (v_book_id, v_barcode, 'available', v_loc, 'good', 'batch_receipt', v_batch.id)
    returning id into v_copy_id;
    v_barcodes := array_append(v_barcodes, v_barcode);

    -- UC-25 §6.1 Extension Point: auto-promote next eligible waiting reservation
    select r.* into v_waiting_res
    from public.reservations r
    join public.profiles p on p.id = r.uid
    where r.book_id = v_book_id
      and r.status = 'waiting'
      and p.status = 'active'
      and p.debt_outstanding = 0
    order by r.created_at asc, r.id asc
    limit 1
    for update of r skip locked;

    if found then
      v_pickup_code := 'RES-' || upper(substring(gen_random_uuid()::text, 1, 6));
      update public.reservations
      set status = 'ready_for_pickup',
          copy_id = v_copy_id,
          hold_until = app_now() + interval '48 hours',
          pickup_code = v_pickup_code,
          queue_position = null,
          updated_at = app_now()
      where id = v_waiting_res.id;

      update public.copies
      set status = 'held',
          held_for_type = 'reservation',
          held_for_id = v_waiting_res.id,
          held_until = app_now() + interval '48 hours',
          updated_at = app_now()
      where id = v_copy_id;

      insert into public.notifications (uid, type, title, body, ref_type, ref_id, created_by, dedupe_key)
      values (
        v_waiting_res.uid,
        'reservation_ready',
        'Reserved book ready for pickup!',
        '"' || v_line.title || '" is now held for you at the Circulation Desk. Pickup code: ' || v_pickup_code || ' (valid 48h).',
        'reservation',
        v_waiting_res.id,
        p_admin_id,
        'res_ready_batch:' || v_waiting_res.id::text
      )
      on conflict (uid, dedupe_key) where dedupe_key is not null do nothing;

      v_promoted_count := v_promoted_count + 1;
    end if;
  end loop;

  perform public.sync_book_queue_state(v_book_id);

  update public.batch_lines
  set status = 'received',
      book_id = v_book_id,
      staging_location = v_loc,
      discrepancy_note = nullif(btrim(coalesce(p_discrepancy_note, '')), ''),
      received_by = p_admin_id,
      received_at = app_now(),
      updated_at = app_now()
  where id = p_line_id;

  if v_line.suggestion_group_id is not null then
    update public.suggestion_groups
    set status = 'received', book_id = v_book_id, updated_at = app_now()
    where id = v_line.suggestion_group_id;

    update public.suggestions
    set status = 'received', updated_at = app_now()
    where group_id = v_line.suggestion_group_id and status in ('pending', 'in_batch');

    for v_req in
      select distinct uid from public.suggestions where group_id = v_line.suggestion_group_id and status = 'received'
    loop
      insert into public.notifications (uid, type, title, body, ref_type, ref_id, created_by, dedupe_key)
      values (
        v_req.uid,
        'suggestion_received',
        'Suggested book is now available!',
        '"' || v_line.title || '" has arrived in the library (' || v_line.qty_expected || ' copy/copies at ' || v_loc || ').',
        'book',
        v_book_id,
        p_admin_id,
        'suggestion_received:' || v_line.suggestion_group_id::text || ':' || v_req.uid::text
      )
      on conflict (uid, dedupe_key) where dedupe_key is not null do nothing;
    end loop;
  end if;

  insert into public.batch_activity (batch_id, batch_line_id, actor_id, actor_label, action, details)
  values (
    v_batch.id, p_line_id, p_admin_id, coalesce(v_admin_name, 'Staff'),
    'line_received',
    'Received "' || v_line.title || '" (' || v_line.qty_expected || ' copy/copies at ' || v_loc || ')'
      || case when v_promoted_count > 0 then ' · Promoted ' || v_promoted_count || ' waiting reservation(s)' else '' end
      || case when coalesce(btrim(p_discrepancy_note), '') <> '' then ' — ' || btrim(p_discrepancy_note) else '' end
  );

  -- Auto-close batch if every row is received (FR-SUGG-08)
  select count(*) into v_remaining
  from public.batch_lines
  where batch_id = v_batch.id and status = 'pending';

  if v_remaining = 0 then
    update public.batches
    set status = 'closed', closed_at = app_now(), updated_at = app_now()
    where id = v_batch.id;
    v_batch_closed := true;

    insert into public.batch_activity (batch_id, actor_id, actor_label, action, details)
    values (v_batch.id, p_admin_id, coalesce(v_admin_name, 'Staff'), 'closed', 'All shipment lines received; batch automatically closed');
  end if;

  return jsonb_build_object(
    'success', true,
    'batch_line_id', p_line_id,
    'book_id', v_book_id,
    'shelf_location', v_loc,
    'copies_created', v_line.qty_expected,
    'barcodes', v_barcodes,
    'promoted_reservations', v_promoted_count,
    'batch_closed', v_batch_closed
  );
end;
$$;

revoke execute on function public.rpc_receive_batch_line_for_admin(uuid, uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function public.rpc_receive_batch_line_for_admin(uuid, uuid, text, text, uuid) to service_role;

notify pgrst, 'reload schema';
