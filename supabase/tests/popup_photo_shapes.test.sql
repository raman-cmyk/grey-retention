begin;
select plan(15);

-- POP-IMG-102: real photo or icon, measured without AI. Workspace 101:
-- owner ...01, staff ...05. Workspace 102: owner ...04.
create function pg_temp.as_user(sub text) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',sub,'role','authenticated')::text,true)
$$;
create function pg_temp.as_worker() returns void language sql as $$
  select set_config('request.jwt.claims','{"role":"service_role"}',true)
$$;
create function pg_temp.shape(url text) returns text language sql as $$
  select coalesce(shape, 'unknown')||' '||measured_by from public.popup_photo_shapes
  where tenant_id = '00000000-0000-4000-8000-000000000101' and popup_photo_shapes.url = shape.url
$$;

-- The workspace's library photos (each has a check row).
insert into public.brand_photo_checks (tenant_id, url) values
  ('00000000-0000-4000-8000-000000000101','https://cdn.example.com/box.png'),
  ('00000000-0000-4000-8000-000000000101','https://cdn.example.com/shirt.jpg');

select ok(not bool_or(has_table_privilege(r,'public.popup_photo_shapes',p)),'nobody writes shapes directly')
  from unnest(array['anon','authenticated','service_role']) r, unnest(array['insert','update','delete']) p;
select ok(not has_function_privilege('authenticated','public.record_photo_shapes(uuid,jsonb)','execute'),
  'members cannot record as the server');

set local role service_role;
select set_config('request.jwt.claims','{}',true);
select throws_ok($$select public.record_photo_shapes('00000000-0000-4000-8000-000000000101','[]')$$,'42501',null,
  'the server''s own role records');
select pg_temp.as_worker();
select is(public.record_photo_shapes('00000000-0000-4000-8000-000000000101',
  '[{"url":"https://cdn.example.com/box.png","shape":"icon","reason":"few_colours","width":800,"height":800},
    {"url":"https://cdn.example.com/shirt.jpg","shape":null,"reason":"unsure"}]'),2,'the server records what it measured');
select throws_ok($$select public.record_photo_shapes('00000000-0000-4000-8000-000000000101',
  '[{"url":"http://insecure.example.com/a.png","shape":"icon"}]')$$,'22023',null,'only https pictures');
select is(public.record_photo_shapes('00000000-0000-4000-8000-000000000101',
  '[{"url":"https://cdn.example.com/elsewhere.png","shape":"icon"}]'),0,'only the workspace''s own library photos');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select is(public.report_photo_shapes('00000000-0000-4000-8000-000000000101',
  '[{"url":"https://cdn.example.com/shirt.jpg","shape":"photo","reason":"photo","width":1200,"height":1500}]'),1,
  'the owner''s browser reports what the server could not tell');
select is(pg_temp.shape('https://cdn.example.com/shirt.jpg'),'photo browser','and its answer is kept');
select is(public.report_photo_shapes('00000000-0000-4000-8000-000000000101',
  '[{"url":"https://cdn.example.com/box.png","shape":"photo","reason":"photo"}]'),0,
  'the browser never replaces the server''s answer');
select throws_ok($$select public.report_photo_shapes('00000000-0000-4000-8000-000000000101',
  '[{"url":"https://cdn.example.com/box.png","shape":null}]')$$,'22023',null,'the browser must give an answer');

set local role service_role;
select pg_temp.as_worker();
select null from (select public.record_photo_shapes('00000000-0000-4000-8000-000000000101',
  '[{"url":"https://cdn.example.com/shirt.jpg","shape":"icon","reason":"flat_compression"}]')) x;
reset role;
select is(pg_temp.shape('https://cdn.example.com/shirt.jpg')||' / '||pg_temp.shape('https://cdn.example.com/box.png'),
  'photo browser / icon server','the server never overwrites the browser, nor the browser the server');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
select throws_ok($$select public.report_photo_shapes('00000000-0000-4000-8000-000000000101',
  '[{"url":"https://cdn.example.com/a.jpg","shape":"photo"}]')$$,'42501',null,'staff cannot report');
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select throws_ok($$select public.report_photo_shapes('00000000-0000-4000-8000-000000000101',
  '[{"url":"https://cdn.example.com/a.jpg","shape":"photo"}]')$$,'42501',null,'another workspace cannot report');
select is((select count(*)::integer from public.popup_photo_shapes where tenant_id='00000000-0000-4000-8000-000000000101'),0,
  'nor read this workspace''s shapes');

reset role;
delete from public.brand_photo_checks where tenant_id='00000000-0000-4000-8000-000000000101'
  and url='https://cdn.example.com/shirt.jpg';
select is((select count(*)::integer from public.popup_photo_shapes where tenant_id='00000000-0000-4000-8000-000000000101'),1,
  'a photo leaving the library takes its shape with it');

select * from finish();
rollback;
