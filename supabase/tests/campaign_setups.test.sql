begin;
select no_plan();
select ok((select relrowsecurity from pg_class where oid='public.campaign_setups'::regclass),'setups have RLS');
select ok(not has_table_privilege('authenticated','public.campaign_setups','INSERT'),'browser cannot insert around validation');
select ok(not has_table_privilege('authenticated','public.campaign_setups','UPDATE'),'browser cannot fabricate revisions or accepted submissions');
select ok(not has_function_privilege('anon','public.save_campaign_setup(uuid,uuid,uuid,integer,jsonb)','execute'),'anonymous cannot create setups');
select ok(not has_function_privilege('authenticated','public.submit_campaign_setup(uuid,uuid,uuid,integer,jsonb)','execute'),'only trusted application can submit prepared plans');
select ok(has_function_privilege('service_role','public.submit_campaign_setup(uuid,uuid,uuid,integer,jsonb)','execute'),'background application can submit validated plans');
create temporary table setup_fixture(key text primary key,value uuid);
grant all on setup_fixture to authenticated,service_role;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claim.role','authenticated',true);
insert into setup_fixture values('draft',public.save_campaign_setup('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000009001',null,0,'{"mode":"single","title":"Example launch","brief":"Introduce the verified product.","date":"2099-04-01","time":"10:00","channel":"email_text","playbook":null,"intensity":"balanced","productIds":["product-one"],"audience":"Engaged90","offerCode":null,"reference":null,"references":{},"skipped":[]}'));
select is((select state from public.campaign_setups where id=(select value from setup_fixture where key='draft')),'draft','saved choices are not a send confirmation');
select is(public.save_campaign_setup('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000009001',null,0,'{"mode":"single","title":"Example launch","brief":"Introduce the verified product.","date":"2099-04-01","time":"10:00","channel":"email_text","playbook":null,"intensity":"balanced","productIds":["product-one"],"audience":"Engaged90","offerCode":null,"reference":null,"references":{},"skipped":[]}'),(select value from setup_fixture where key='draft'),'lost-response retry returns the same setup');
select throws_ok($$select public.archive_campaign_setup('00000000-0000-4000-8000-000000000101',(select value from setup_fixture where key='draft'),99)$$,'PT409',null,'stale version cannot archive another revision');
-- GROS-ASK-004: room for any email, never without end.
select lives_ok($$select public.save_campaign_setup('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000009021',null,0,jsonb_build_object('mode','single','title','Open day','brief',repeat('a',600),'channel','email_text','productIds','[]'::jsonb,'references','{}'::jsonb,'skipped','[]'::jsonb,'audience','Engaged90'))$$,'a brief of 600 characters is saved');
select throws_ok($$select public.save_campaign_setup('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000009022',null,0,jsonb_build_object('mode','single','title','Open day','brief',repeat('a',601),'channel','email_text','productIds','[]'::jsonb,'references','{}'::jsonb,'skipped','[]'::jsonb,'audience','Engaged90'))$$,'22023',null,'a longer brief is refused');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',true);
select is((select count(*)::integer from public.campaign_setups),0,'staff cannot read private owner setups');
select throws_ok($$select public.archive_campaign_setup('00000000-0000-4000-8000-000000000101',(select value from setup_fixture where key='draft'),1)$$,'42501',null,'staff cannot mutate owner setups');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',true);
select is((select count(*)::integer from public.campaign_setups),0,'another workspace cannot read setups');
select throws_ok($$select public.archive_campaign_setup('00000000-0000-4000-8000-000000000101',(select value from setup_fixture where key='draft'),1)$$,'42501',null,'another owner cannot archive this setup');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
select lives_ok($$select public.archive_campaign_setup('00000000-0000-4000-8000-000000000101',(select value from setup_fixture where key='draft'),1)$$,'owner archives a draft through the revision-checked command');
select is((select state from public.campaign_setups where id=(select value from setup_fixture where key='draft')),'archived','archive is durable');
reset role;
-- A labelled visual upload goes through the same atomic Claude handoff.
update public.brand_profiles set synthetic=false
 where tenant_id='00000000-0000-4000-8000-000000000101';
insert into public.admin_email_catalog (id,source_key,kind,title,source_data,labels,preview_path,created_by)
values ('00000000-0000-4000-8000-000000009005','fixture:uploaded-design','upload','A labelled design',
 '{"name":"design.png"}','{"industry":"skincare","format":"designed"}',
 'previews/00000000-0000-4000-8000-000000009005.jpg','00000000-0000-4000-8000-000000000001');
set local role authenticated;
select set_config('request.jwt.claim.role','authenticated',true);
insert into setup_fixture values('catalog',public.save_campaign_setup(
 '00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000009003',null,0,
 '{"mode":"steal","title":"Example design","brief":"Introduce the verified product.","date":"2099-04-01","time":"10:00","channel":"email_design","playbook":null,"intensity":"balanced","productIds":["product-one"],"audience":"Engaged90","offerCode":null,"reference":"00000000-0000-4000-8000-000000009005","references":{},"skipped":[]}'));
reset role;
set local request.jwt.claim.role='service_role';
create temporary table catalog_setup_payload as
select jsonb_build_object(
 'preview',jsonb_build_object('timezone',t.timezone,'products','[]'::jsonb,'offer',null,
  'audience',jsonb_build_object('id','Engaged90','label','Engaged 90 days'),
  'messages',jsonb_build_array(jsonb_build_object('index',0,'channel','email_design',
    'instant','2099-04-01T10:00:00Z','date','2099-04-01','time','10:00','title','Example design',
    'goal','Introduce the verified product.','skipped',false,
    'reference','00000000-0000-4000-8000-000000009005'))),
 'plan','{"batches":[]}'::jsonb) as payload
from public.tenants t where t.id='00000000-0000-4000-8000-000000000101';
select throws_ok($$
 select public.submit_client_design_setup('00000000-0000-4000-8000-000000000101',
 '00000000-0000-4000-8000-000000000001',(select value from setup_fixture where key='catalog'),1,
 (select jsonb_set(payload,'{preview,messages,0,reference}','"00000000-0000-4000-8000-000000009006"') from catalog_setup_payload))
$$,'PT409','Reference unavailable','a missing catalog reference cannot queue a build');
select lives_ok($$
 select public.submit_client_design_setup('00000000-0000-4000-8000-000000000101',
 '00000000-0000-4000-8000-000000000001',(select value from setup_fixture where key='catalog'),1,
 (select payload from catalog_setup_payload))
$$,'a catalog design creates the regular Claude job');
select is((select j.status from public.client_design_jobs j join public.reference_campaigns r on r.id=j.campaign_id
  where r.reference_id='00000000-0000-4000-8000-000000009005'),'queued','one unsent design job is ready for the existing handoff');
select * from finish();
rollback;
