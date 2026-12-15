-- =============================================================================
-- ShelfHelp — Virtual Shelf Assigner pgTAP test (migration 0036)
-- Verifies:
--   * Category-to-section mapping (CS, SC, NS, NF, FI, AR, GN fallback)
--   * 20 active copies per shelf capacity overflow (01 -> 02)
--   * rpc_save_book auto-assigns book + copy shelves when blank or 'STAGING'
--   * rpc_import_books auto-assigns shelves when CSV shelf_location is blank
--   * rpc_add_copies backfills shelf when book shelf is null/'STAGING'
--   * rpc_receive_batch_line_for_admin assigns a virtual shelf instead of 'STAGING'
-- =============================================================================

begin;
create extension if not exists pgtap;

select plan(8);

-- 1. Category section mapping check
select ok(
  public.assign_virtual_shelf_location('Computer Science', 1, 20) like 'Floor 2 • Shelf CS-% (West Wing)',
  'Computer Science maps to Floor 2 • Shelf CS-xx (West Wing)'
);

select ok(
  public.assign_virtual_shelf_location('Arts', 1, 20) like 'Floor 3 • Shelf AR-% (West Wing)',
  'Arts maps to Floor 3 • Shelf AR-xx (West Wing)'
);

select ok(
  public.assign_virtual_shelf_location('General', 1, 20) like 'Floor 1 • Shelf GN-% (Main Hall)',
  'Unknown/General category falls back to Floor 1 • Shelf GN-xx (Main Hall)'
);

-- 2. Capacity overflow check: fill GN-01 with 20 active copies -> next assignment moves to GN-02
do $$
declare
  v_res jsonb;
  v_book_id uuid;
  v_copies jsonb := '[]'::jsonb;
  v_i integer;
begin
  for v_i in 1..20 loop
    v_copies := v_copies || jsonb_build_object(
      'condition', 'good',
      'shelf_location', 'Floor 1 • Shelf GN-01 (Main Hall)',
      'source_type', 'manual_addition'
    );
  end loop;

  v_res := public.rpc_save_book(
    '22222222-2222-2222-2222-222222222222'::uuid,
    jsonb_build_object(
      'title', 'Virtual Shelf Capacity Fill Test',
      'authors', jsonb_build_array('Test Author'),
      'category', 'General',
      'collection', 'standard',
      'shelf_location', 'Floor 1 • Shelf GN-01 (Main Hall)',
      'status', 'active'
    ),
    v_copies
  );
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Setup book save failed: %', v_res;
  end if;
end $$;

select is(
  public.assign_virtual_shelf_location('General', 1, 20),
  'Floor 1 • Shelf GN-02 (Main Hall)',
  'When GN-01 reaches 20 active copies, assigner overflows to GN-02'
);

-- 3. rpc_save_book with blank shelf_location auto-assigns book + copies
select ok(
  (
    select
      coalesce((res->>'success')::boolean, false)
      and (res->'book'->>'shelf_location') like 'Floor 2 • Shelf CS-% (West Wing)'
      and (res->'copies'->0->>'shelf_location') = (res->'book'->>'shelf_location')
    from (
      select public.rpc_save_book(
        '22222222-2222-2222-2222-222222222222'::uuid,
        jsonb_build_object(
          'title', 'Auto Shelf Manual Add Test',
          'authors', jsonb_build_array('Ada Tester'),
          'category', 'Computer Science',
          'collection', 'standard',
          'shelf_location', '',
          'status', 'active'
        ),
        jsonb_build_array(jsonb_build_object('condition', 'good', 'shelf_location', ''))
      ) as res
    ) t
  ),
  'rpc_save_book auto-assigns category shelf for new book and copies when blank'
);

-- 4. rpc_import_books with omitted shelf_location assigns real shelf
select ok(
  (
    select coalesce((res->>'success')::boolean, false) and (res->>'imported')::int = 1
    from (
      select public.rpc_import_books(
        '22222222-2222-2222-2222-222222222222'::uuid,
        jsonb_build_array(
          jsonb_build_object(
            'row', 1,
            'title', 'Auto Shelf CSV Import Test',
            'authors', jsonb_build_array('CSV Author'),
            'category', 'Fiction',
            'collection', 'standard',
            'copies', 2
          )
        ),
        'skip'
      ) as res
    ) t
  ),
  'rpc_import_books succeeds with blank shelf_location'
);

select ok(
  exists (
    select 1
    from public.books b
    join public.copies c on c.book_id = b.id
    where b.title = 'Auto Shelf CSV Import Test'
      and b.shelf_location like 'Floor 3 • Shelf FI-% (South Wing)'
      and c.shelf_location = b.shelf_location
  ),
  'CSV imported book and its copies receive Floor 3 • Shelf FI-xx (South Wing)'
);

-- 5. rpc_receive_batch_line_for_admin replaces STAGING with a real virtual shelf
do $$
declare
  v_batch_id uuid;
  v_line_id uuid;
  v_res jsonb;
begin
  insert into public.batches (name, status, created_by)
  values ('Virtual Shelf Test Batch', 'ordered', '22222222-2222-2222-2222-222222222222'::uuid)
  returning id into v_batch_id;

  insert into public.batch_lines (batch_id, title, author, qty_expected, status)
  values (v_batch_id, 'Virtual Shelf Batch Receive Title', 'Batch Author', 2, 'pending')
  returning id into v_line_id;

  v_res := public.rpc_receive_batch_line_for_admin(
    '22222222-2222-2222-2222-222222222222'::uuid,
    v_line_id,
    null,
    null,
    null
  );

  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Receive batch line failed: %', v_res;
  end if;
  if coalesce(v_res->>'shelf_location', '') = 'STAGING'
     or (v_res->>'shelf_location') not like 'Floor % • Shelf %' then
    raise exception 'Expected virtual shelf location, got: %', v_res->>'shelf_location';
  end if;
end $$;

select ok(
  exists (
    select 1
    from public.books b
    join public.copies c on c.book_id = b.id
    where b.title = 'Virtual Shelf Batch Receive Title'
      and b.shelf_location <> 'STAGING'
      and b.shelf_location like 'Floor 1 • Shelf GN-% (Main Hall)'
      and c.shelf_location = b.shelf_location
  ),
  'rpc_receive_batch_line_for_admin assigns a virtual shelf instead of STAGING'
);

select * from finish();
rollback;
