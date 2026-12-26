begin;
select plan(26);

select ok(not has_table_privilege('authenticated', 'public.admin_email_catalog', 'select'),
  'the catalog table cannot be read by client accounts');
select ok(not has_function_privilege('authenticated', 'public.enqueue_admin_email_catalog(jsonb,uuid)', 'execute'),
  'the enqueue command is service only');
select is((select public from storage.buckets where id='admin-email-library'),false,'the source bucket is private');

set local request.jwt.claim.role = 'service_role';
select is(public.enqueue_admin_email_catalog(
  '[{"kind":"upload","title":"Fixture email","source_key":"test-catalog-1","source_data":{"name":"fixture.html"}}]'::jsonb,
  '00000000-0000-4000-8000-000000000001'),1,'a new email is queued atomically');
select is(public.enqueue_admin_email_catalog(
  '[{"kind":"upload","title":"Duplicate","source_key":"test-catalog-1","source_data":{"name":"fixture.html"}}]'::jsonb,
  '00000000-0000-4000-8000-000000000001'),0,'resubmitting a queued upload does not duplicate it');

create temporary table test_catalog_claim as
select * from public.claim_platform_job(array['admin.email_catalog'],
  (select id::text from public.admin_email_catalog where source_key='test-catalog-1'));
select is((select count(*) from test_catalog_claim),1::bigint,'the platform worker leases the item');
select throws_ok(
  $$select public.finish_admin_email_catalog((select id from test_catalog_claim),
    '00000000-0000-4000-8000-000000000001')$$, 'PT409', 'Stale platform job lease',
  'another worker cannot apply labels');

select public.finish_admin_email_catalog((select id from test_catalog_claim),
  (select lease_token from test_catalog_claim),null,null,'{"review":"classifier_unavailable"}');
select is(public.enqueue_admin_email_catalog(
  '[{"kind":"upload","title":"Fixture email","source_key":"test-catalog-1","source_data":{"name":"fixture.html"}}]'::jsonb,
  '00000000-0000-4000-8000-000000000001'),1,'an unlabelled item is recoverable after preparation succeeds');

truncate test_catalog_claim;
insert into test_catalog_claim select * from public.claim_platform_job(array['admin.email_catalog'],
  (select id::text from public.admin_email_catalog where source_key='test-catalog-1'));
select public.finish_admin_email_catalog((select id from test_catalog_claim),
  (select lease_token from test_catalog_claim), '{"niche":"Skincare","emailType":"sale","keywords":["tallow balm"],"nicheTags":["skincare","tallow skincare"],"sequenceRole":"teaser","useWhen":["a skincare brand teasing a product drop"]}');
select is((select count(*) from public.admin_email_catalog where search_words @@ websearch_to_tsquery('simple','tallow')),
  1::bigint,'saved labels are searchable');
select is((select count(*) from public.admin_email_catalog
  where search_words @@ to_tsquery('simple','teaser & drop')),
  1::bigint,'the profile stage and use-when words are searchable');
select is((select count(*) from public.search_admin_email_catalog('teaser | drop | camera')),
  1::bigint,'ranked search finds an email sharing any word');
select is((select count(*) from public.search_admin_email_catalog('teaser | drop',
  label_match => '{"emailType":"sale","keywords":["tallow balm"]}')),
  1::bigint,'a label filter keeps an email holding those values, list fields included');
select is((select count(*) from public.search_admin_email_catalog('teaser | drop',
  label_match => '{"season":"halloween"}')),
  0::bigint,'a label filter drops an email without that value');
select is((select count(*) from public.search_admin_email_catalog('teaser | drop',
  min_quality => 4)),
  0::bigint,'a minimum design quality drops an email without a high enough score');
select ok(not has_function_privilege('authenticated',
  'public.search_admin_email_catalog(text,text,text,text,integer,jsonb,integer,text)', 'execute'),
  'ranked search is service only');
select is(public.enqueue_admin_email_catalog(
  '[{"kind":"upload","title":"Duplicate","source_key":"test-catalog-1","source_data":{"name":"fixture.html"}}]'::jsonb,
  '00000000-0000-4000-8000-000000000001'),0,'a labelled source is never requeued');
select is((select count(*) from public.platform_jobs where kind='admin.email_catalog'),
  1::bigint,'retry reuses the existing queue entry');
insert into public.admin_email_catalog (source_key,kind,title,source_data,created_by,labels)
select 'test-brand-'||n,'upload','Brand '||n,'{}'::jsonb,'00000000-0000-4000-8000-000000000001',
  jsonb_build_object('brand', case when n=3 then 'Meadow Balm' else 'MeadowBalm' end,
    'niche', case when n=3 then 'balm deodorant' else 'Balm skincare' end,
    'nicheTags', case when n=3 then '["skincare","balm deodorant"]'::jsonb else '["skincare","balm skincare"]'::jsonb end,
    'emailType','sale','summary','x','confidence',0.9,
    'isCopyBrief', n=4)
from generate_series(1,4) n;
select is(public.align_admin_email_catalog_niche('meadow balm'),3,
  'the brand is matched without case or spaces and its niche settles on the most common one');
select is((select count(distinct labels->>'niche') from public.admin_email_catalog
  where source_key in ('test-brand-1','test-brand-2','test-brand-3')),1::bigint,
  'every finished email of the brand now has one niche');
select is((select labels->'nicheTags'->>-1 from public.admin_email_catalog where source_key='test-brand-3'),
  'balm skincare','the most specific niche tag follows the niche');
select is((select labels->>'emailType' from public.admin_email_catalog where source_key='test-brand-3'),
  'sale','other label fields are kept');
select is((select labels->>'niche' from public.admin_email_catalog where source_key='test-brand-4'),
  'Balm skincare','a copy brief is neither counted nor changed');
insert into public.admin_email_catalog (source_key,kind,title,source_data,created_by,labels)
select 'test-small-'||n,'upload','Small '||n,'{}'::jsonb,'00000000-0000-4000-8000-000000000001',
  jsonb_build_object('brand','Tiny Shop','niche','niche '||n,'summary','x','confidence',0.9)
from generate_series(1,3) n;
select is(public.align_admin_email_catalog_niche('Tiny Shop'),0,
  'three different niches give no majority, so nothing changes');
select is(public.align_admin_email_catalog_niche('!'),0,'a brand without letters is skipped');
reset request.jwt.claim.role;
select throws_ok($$select public.align_admin_email_catalog_niche('meadow balm')$$,'42501',null,
  'niche alignment refuses callers other than the service');
select ok(not has_function_privilege('authenticated',
  'public.align_admin_email_catalog_niche(text)', 'execute'),
  'niche alignment is service only');
select * from finish();
rollback;
