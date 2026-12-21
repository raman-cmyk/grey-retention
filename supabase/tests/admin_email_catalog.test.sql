begin;
select plan(17);

select ok(not has_table_privilege('authenticated', 'public.admin_email_catalog', 'select'),
  'the catalog table cannot be read by client accounts');
select is((select count(*) from public.search_admin_email_catalog('teaser | drop',
  label_match => '{"emailType":"sale","keywords":["tallow balm"]}')),
  1::bigint,'a label filter keeps an email holding those values, list fields included');
select is((select count(*) from public.search_admin_email_catalog('teaser | drop',
  label_match => '{"season":"halloween"}')),
  0::bigint,'a label filter drops an email without that value');
select is((select count(*) from public.search_admin_email_catalog('teaser | drop',
  min_quality => 4)),
  0::bigint,'a minimum design quality drops an email without a high enough score');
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
select ok(not has_function_privilege('authenticated',
  'public.search_admin_email_catalog(text,text,text,text,integer,jsonb,integer)', 'execute'),
  'ranked search is service only');
select is(public.enqueue_admin_email_catalog(
  '[{"kind":"upload","title":"Duplicate","source_key":"test-catalog-1","source_data":{"name":"fixture.html"}}]'::jsonb,
  '00000000-0000-4000-8000-000000000001'),0,'a labelled source is never requeued');
select is((select count(*) from public.platform_jobs where kind='admin.email_catalog'),
  1::bigint,'retry reuses the existing queue entry');
select * from finish();
rollback;
