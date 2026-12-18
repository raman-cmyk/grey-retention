begin;
select no_plan();

-- PHOTO-TAG-002: one photo check for popups and emails. Synthetic seed only:
-- workspace 101 (owner ...01, product ...301), workspace 102 (owner ...04,
-- product ...302). Every change rolls back.
create function pg_temp.look(extra jsonb default '{}') returns jsonb language sql as $$
  select '{"hasText":false,"textCoverage":0,"type":"product","hasBadgesOrArrows":false,"hasWatermark":false,"focalX":0.5,"focalY":0.5,"checkedBy":"model","model":"gemini-test"}'::jsonb || extra
$$;
create function pg_temp.details() returns jsonb language sql as $$
  select '{"kind":"packshot","people":false,"plainBackground":true,"cropSafe":true,"about":"A jar on white","width":800,"height":600}'::jsonb
$$;
delete from public.brand_photo_checks;

select ok(not bool_or(has_function_privilege(r,f,'execute')),'browser roles cannot run the new commands')
  from unnest(array['anon','authenticated']) r,
    unnest(array['public.claim_photo_details(integer,uuid[])','public.finish_photo_detail(uuid,text,uuid,jsonb)',
      'public.end_photo_detail(uuid,text,uuid,boolean)','public.queue_gallery_photo_checks(uuid,uuid,jsonb)']) f;
select ok(bool_and(has_function_privilege('service_role',f,'execute')),'the worker can')
  from unnest(array['public.claim_photo_details(integer,uuid[])','public.finish_photo_detail(uuid,text,uuid,jsonb)',
    'public.end_photo_detail(uuid,text,uuid,boolean)','public.queue_gallery_photo_checks(uuid,uuid,jsonb)']) f;
select ok(has_column_privilege('authenticated','public.brand_photo_checks','crop_safe','select')
  and not has_column_privilege('authenticated','public.brand_photo_checks','detail_lease','select'),
  'members read the design details, never the detail lease');
select ok(not bool_or(has_table_privilege(r,'public.product_galleries',p)),'nobody writes gallery reads directly')
  from unnest(array['anon','authenticated','service_role']) r, unnest(array['insert','update','delete','truncate']) p;

create function pg_temp.visual_label() returns jsonb language sql as $$
  select '{"visualLabel":{"view":"front","packaging":"clear","packagingText":["Fixture Balm"],"otherProducts":false},"promotionalWords":[]}'::jsonb
$$;

select ok(has_column_privilege('authenticated','public.brand_photo_checks','catalog_label','select')
  and not has_column_privilege('authenticated','public.brand_photo_checks','catalog_label','update')
  and not has_column_privilege('anon','public.brand_photo_checks','catalog_label','select'),
  'members can read catalog labels through the tenant policy');

-- Gallery photos are queued with their product, once per product.
update public.products set image_url='https://cedar-lane.example/photos/shirt.jpg' where id='00000000-0000-4000-8000-000000000301';
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
select throws_ok($$select public.queue_gallery_photo_checks('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000302','[]')$$,
  '22023','Product not found','only the workspace''s own product');
select is(public.queue_gallery_photo_checks('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000301',
  '[{"url":"https://cedar-lane.example/photos/shirt-back.jpg","position":1},{"url":"https://cedar-lane.example/photos/shirt-side.jpg","position":2}]'),2,
  'two gallery photos are queued');
select is((select string_agg(source || ':' || position || ':' || status, ',' order by position) from public.brand_photo_checks
  where product_id='00000000-0000-4000-8000-000000000301'),'catalog:0:pending,gallery:1:pending,gallery:2:pending',
  'with their product, and the catalog photo learns its product');
select is((select photos from public.product_galleries where product_id='00000000-0000-4000-8000-000000000301'),2,'the gallery read is recorded');

-- A new look stores the design details with the popup answers.
select set_config('test.lease',(select lease_token::text from public.claim_photo_checks(1)),true);
select set_config('test.url',(select url from public.brand_photo_checks where lease_token=current_setting('test.lease')::uuid),true);
select lives_ok($$select public.finish_photo_check('00000000-0000-4000-8000-000000000101',current_setting('test.url'),
  current_setting('test.lease')::uuid,pg_temp.look(pg_temp.details() || pg_temp.visual_label()))$$,'a look with details is stored');
select is((select kind || ':' || crop_safe || ':' || width || ':' || (detail_at is not null) from public.brand_photo_checks
  where url=current_setting('test.url')),'packshot:true:800:true','with its details');
select is((select (catalog_label->>'origin') || ':' || (catalog_label->>'view') || ':' ||
    (catalog_label #>> '{packagingText,0}') from public.brand_photo_checks
    where url=current_setting('test.url')), 'model:front:Fixture Balm',
  'the ordinary worker records a catalog label with its check');

-- An older look (popup answers only) waits for its second look, still usable.
select set_config('test.lease',(select lease_token::text from public.claim_photo_checks(1)),true);
select set_config('test.url',(select url from public.brand_photo_checks where lease_token=current_setting('test.lease')::uuid),true);
select lives_ok($$select public.finish_photo_check('00000000-0000-4000-8000-000000000101',current_setting('test.url'),
  current_setting('test.lease')::uuid,pg_temp.look())$$,'a look without details is stored as before');
select is((select status || ':' || (detail_at is null) from public.brand_photo_checks where url=current_setting('test.url')),
  'done:true','done for popups, details still missing');

select set_config('test.dlease',(select lease_token::text from public.claim_photo_details(5)
  where url=current_setting('test.url')),true);
select is((select count(*)::int from public.claim_photo_details(5)),0,'a photo is in one second look at a time');
select lives_ok($$select public.end_photo_detail('00000000-0000-4000-8000-000000000101',current_setting('test.url'),
  current_setting('test.dlease')::uuid,false)$$,'a budget wait gives the try back');
select is((select detail_attempts from public.brand_photo_checks where url=current_setting('test.url')),0,'without using it');
select set_config('test.dlease',(select lease_token::text from public.claim_photo_details(5)
  where url=current_setting('test.url')),true);
select throws_ok($$select public.finish_photo_detail('00000000-0000-4000-8000-000000000101',current_setting('test.url'),
  current_setting('test.dlease')::uuid,pg_temp.look())$$,'23514',null,'a second look must carry the details');
select throws_ok($$select public.finish_photo_detail('00000000-0000-4000-8000-000000000101',current_setting('test.url'),
  gen_random_uuid(),pg_temp.look(pg_temp.details()))$$,'PT409',null,'under its own lease');
select lives_ok($$select public.finish_photo_detail('00000000-0000-4000-8000-000000000101',current_setting('test.url'),
  current_setting('test.dlease')::uuid,pg_temp.look(pg_temp.details() || pg_temp.visual_label()))$$,'the second look is stored');
select is((select status || ':' || kind || ':' || (detail_at is not null) || ':' || (detail_lease is null)
  from public.brand_photo_checks where url=current_setting('test.url')),'done:packshot:true:true','the photo now has its details');
select is((select catalog_label->>'packaging' from public.brand_photo_checks
    where url=current_setting('test.url')), 'clear', 'the detail worker also records the label');
select is((select count(*)::int from public.claim_photo_details(5)),0,'and is not looked at again');

-- Lease and limit checks.
select throws_ok($$select public.finish_photo_detail('00000000-0000-4000-8000-000000000101',current_setting('test.url'),
  null,pg_temp.look(pg_temp.details()))$$,'PT409',null,'a missing lease is refused');
select throws_ok($$select public.end_photo_detail('00000000-0000-4000-8000-000000000101',current_setting('test.url'),null,false)$$,
  'PT409',null,'also when ending a second look');
select throws_ok($$select public.queue_gallery_photo_checks('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000301',
  (select jsonb_agg(jsonb_build_object('url','https://cedar-lane.example/g'||n||'.jpg')) from generate_series(1,21) n))$$,
  '22023',null,'at most 20 gallery photos a call');
select throws_ok($$select public.queue_gallery_photo_checks('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000301',
  '[{"url":"http://cedar-lane.example/plain.jpg"}]')$$,'22023',null,'https only');
reset role;
update public.brand_photo_checks set detail_at=null, kind=null, people=null, plain_background=null, crop_safe=null, detail_attempts=3
  where url=current_setting('test.url');
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
select is((select count(*)::int from public.claim_photo_details(5)),0,'a photo out of second-look tries is left alone');
select set_config('request.jwt.claims','{}',true);
select throws_ok($$select * from public.claim_photo_details(1)$$,'42501',null,'only the worker claims second looks');
select throws_ok($$select public.queue_gallery_photo_checks('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000301','[]')$$,
  '42501',null,'and queues galleries');

-- A visually reviewed label is kept when a machine check is repeated.
reset role;
update public.brand_photo_checks
  set catalog_label = catalog_label || '{"origin":"review","view":"angled"}', status = 'pending'
  where url=current_setting('test.url');
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
select set_config('test.lease',(select lease_token::text from public.claim_named_photo_checks(
  '00000000-0000-4000-8000-000000000101',array[current_setting('test.url')])),true);
select lives_ok($$select public.finish_photo_check('00000000-0000-4000-8000-000000000101',current_setting('test.url'),
  current_setting('test.lease')::uuid,pg_temp.look(pg_temp.details() || pg_temp.visual_label()))$$,
  'a fresh machine check can finish on a manually labeled photo');
select is((select (catalog_label->>'origin') || ':' || (catalog_label->>'view')
  from public.brand_photo_checks where url=current_setting('test.url')),
  'review:angled', 'a machine refresh preserves the reviewed catalog label');

-- Members read their own details only.
reset role;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000004","role":"authenticated"}',true);
set local role authenticated;
select is((select count(*)::int from public.brand_photo_checks where tenant_id='00000000-0000-4000-8000-000000000101'),0,
  'another workspace sees none of them');
select is((select count(*)::int from public.product_galleries),0,'nor its gallery reads');
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select ok((select count(*) from public.brand_photo_checks where kind='packshot')>=1,'the workspace reads its details');

select * from finish();
rollback;
