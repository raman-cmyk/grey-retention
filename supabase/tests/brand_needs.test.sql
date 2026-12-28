begin;
select plan(47);

-- ONB-201/202: what GROS needs, told once per break, and photo tries given
-- back once per reader version. Workspace 101: owner ...01. 102: owner ...04.
create function pg_temp.as_user(sub text) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',sub,'role','authenticated')::text,true)
$$;
create function pg_temp.as_worker() returns void language sql as $$
  select set_config('request.jwt.claims','{"role":"service_role"}',true)
$$;
create function pg_temp.check_need(state text, need text default 'klaviyo') returns text[] language sql as $$
  select public.record_needs('00000000-0000-4000-8000-000000000101',
    jsonb_build_array(jsonb_build_object('need',need,'state',state,'words','Your key stopped working')),
    (select checked_at from public.brand_need_checks where tenant_id='00000000-0000-4000-8000-000000000101'))
$$;

select ok(not bool_or(has_table_privilege(r,t,p)),'nobody writes '||t||' directly')
  from unnest(array['public.brand_needs','public.brand_need_checks']) t,
    unnest(array['anon','authenticated','service_role']) r, unnest(array['insert','update','delete','truncate']) p group by t;
select ok(bool_and(relrowsecurity),'row level security is on') from pg_class
  where oid in ('public.brand_needs'::regclass,'public.brand_need_checks'::regclass);
select ok(not has_table_privilege('anon','public.brand_needs','select'),'visitors read nothing');
select ok(not has_function_privilege(r,f,'execute'),r||' cannot call '||f)
  from unnest(array['anon','authenticated']) r, unnest(array['public.record_needs(uuid,jsonb,timestamptz)',
    'public.claim_need_checks(integer)','public.need_popup_facts(uuid,timestamptz)','public.refuse_klaviyo_mcp(uuid,integer)','public.revive_photo_checks(integer,text[],integer)']) f;

set local role service_role;
select set_config('request.jwt.claims','{}',true);
select throws_ok($$select pg_temp.check_need('ready')$$,'42501',null,'saving needs the server role in the token');
select pg_temp.as_worker();

-- Never ready: no break, no notice.
select is(pg_temp.check_need('needs_you'),'{}'::text[],'a need that was never ready is not a break');
select is(pg_temp.check_need('ready'),'{}'::text[],'ready tells nothing');
select is(pg_temp.check_need('checking'),'{}'::text[],'still checking is not a break');
select is(pg_temp.check_need('needs_you'),array['klaviyo'],'a break is told at once');
select is(pg_temp.check_need('needs_you'),'{}'::text[],'and only once');
reset role;
select is((select count(*)::int from public.notifications where kind='need_stopped'
  and tenant_id='00000000-0000-4000-8000-000000000102'),0,'another store hears nothing');
select cmp_ok((select count(*)::int from public.notifications where kind='need_stopped' and read_at is null
  and tenant_id='00000000-0000-4000-8000-000000000101' and href='/brand/needs'),'>=',1,'the store gets a notice');
select is((select count(distinct event_key)::int from public.notifications where kind='need_stopped'),1,'one break, one notice');
set local role service_role;
select is(pg_temp.check_need('ready'),'{}'::text[],'fixed');
reset role;
select is((select count(*)::int from public.notifications where kind='need_stopped' and read_at is null),0,
  'the notice is closed when it works again');
set local role service_role;
select is(pg_temp.check_need('needs_you'),array['klaviyo'],'a new break is told again');

-- A stand-in is told only when a later check still finds it.
select is(pg_temp.check_need('ready','stock'),'{}'::text[],'stock is ready');
select is(pg_temp.check_need('stand_in','stock'),'{}'::text[],'a stand-in is not told at once');
reset role;
update public.brand_needs set broken_at=now()-interval '13 hours' where need='stock';
set local role service_role;
select is(pg_temp.check_need('stand_in','stock'),array['stock'],'a stand-in that stays is told');
select is(pg_temp.check_need('stand_in','stock'),'{}'::text[],'and only once');

-- A stand-in that gets worse is told again, and a stand-in after a fix closes the old notice.
select is(pg_temp.check_need('needs_you','stock'),array['stock'],'a stand-in that gets worse is told');
select is(pg_temp.check_need('stand_in','stock'),'{}'::text[],'back on a stand-in is not told at once');
reset role;
select is((select count(*)::int from public.notifications n join public.brand_needs b on n.event_key='need_stopped:'||b.break_id
  where b.need='stock'),0,'the notice of what stopped is over');
set local role service_role;
select is(pg_temp.check_need('needs_you','stock'),array['stock'],'and stopping again is told again');
-- An older check never overwrites a newer one.
select is(public.record_needs('00000000-0000-4000-8000-000000000101','[{"need":"stock","state":"ready","words":"a"}]',
  now()-interval '1 day'),null,'a check older than the last one saves nothing');
select is((select state from public.brand_needs where need='stock'),'needs_you','and changes nothing');
-- The server reads what it needs of the popups only through its command.
select is(public.need_popup_facts('00000000-0000-4000-8000-000000000101',now())->'keyRefused','false'::jsonb,'popup facts are readable by the server');
select ok(bool_and(has_table_privilege('service_role',x,'select')),'the server can read every table the check uses')
  from unnest(array['public.workspace_connections','public.klaviyo_credentials','public.klaviyo_mcp_connections',
    'public.brand_profiles','public.onboarding_steps','public.brand_offers','public.discount_codes','public.products',
    'public.catalog_status','public.brand_logos','public.brand_kits','public.brand_photo_checks','public.brand_photos',
    'public.brand_photo_sets','public.brand_books','public.brand_findings','public.brand_design_facts','public.competitor_subscriptions',
    'public.popup_store_embeds','public.client_design_credentials','public.job_runs','public.tenant_memberships']) x;

select throws_ok($$select public.record_needs('00000000-0000-4000-8000-000000000101','[{"need":"x y","state":"ready","words":"a"}]',
  (select checked_at from public.brand_need_checks where tenant_id='00000000-0000-4000-8000-000000000101'))$$,
  '23514',null,'a bad need is refused');
select throws_ok($$select pg_temp.check_need('fine')$$,'23514',null,'a bad state is refused');

-- Reading.
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.brand_needs),2,'the owner reads his needs');
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select is((select count(*)::int from public.brand_needs),0,'another owner reads none of them');

-- The daily claim.
reset role;
delete from public.brand_need_checks;
update public.tenants set status='paused' where id='00000000-0000-4000-8000-000000000102';
set local role service_role;
select pg_temp.as_worker();
select set_config('test.claimed',(select string_agg(x::text,',') from public.claim_need_checks(50) x),true);
select ok(current_setting('test.claimed') like '%000000000101%' and current_setting('test.claimed') not like '%000000000102%',
  'active stores are claimed, paused ones are not');
select is((select count(*)::int from public.claim_need_checks(50)),0,'a claimed store is not claimed twice');

-- Photos: one new set of tries per reader version.
reset role;
insert into public.brand_photo_checks (tenant_id,url,status,attempts,error_code) values
  ('00000000-0000-4000-8000-000000000101','https://shop.example.com/stuck.avif','failed',4,'unsupported_image'),
  ('00000000-0000-4000-8000-000000000101','https://shop.example.com/other.jpg','failed',4,'model_failed'),
  ('00000000-0000-4000-8000-000000000101','https://shop.example.com/trying.jpg','failed',2,'unsupported_image');
set local role service_role;
select is(public.revive_photo_checks(2,array['unsupported_image']),1,'only the photo out of tries for a fixed reason');
reset role;
select results_eq($$select status,attempts,photo_reader from public.brand_photo_checks where url like '%stuck.avif'$$,
  $$values ('pending'::text,0,2)$$,'it waits with all its tries');
update public.brand_photo_checks set status='failed',attempts=4,error_code='unsupported_image' where url like '%stuck.avif';
set local role service_role;
select is(public.revive_photo_checks(2,array['unsupported_image']),0,'never twice for one version');
select * from finish();
rollback;
