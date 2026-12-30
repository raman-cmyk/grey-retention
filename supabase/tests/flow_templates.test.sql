begin;
select no_plan();

-- FLOW-TEMPLATES-001: every signed-in person reads the templates; only a
-- super admin (...02) changes them, never an owner (...01) or a plain admin
-- (...05). A flow keeps the template it was built from.
create function pg_temp.as_user(sub text) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',sub,'role','authenticated')::text,true)
$$;
create function pg_temp.card(kind text,name text,waits int[],hidden boolean default false) returns jsonb language sql as $$
  select jsonb_build_object('name',name,'group','cart','kind',kind,'hidden',hidden,'messages',
    (select jsonb_agg(jsonb_build_object('channel','email','waitHours',w,'waitMinutes',0,'title','About '||w,'goal','g','angle','a','example',jsonb_build_object('title','Hi'))) from unnest(waits) w))
$$;
create function pg_temp.build(request text,kind text,waits int[],template text,seen int) returns uuid language sql as $$
  select public.begin_journey_flow('00000000-0000-4000-8000-000000000101',request::uuid,kind,
    (select jsonb_agg(jsonb_build_object('reference','00000000-0000-4000-8000-000000002101','waitHours',w)) from unnest(waits) w),template,seen)
$$;
insert into public.platform_admins(profile_id,role) values ('00000000-0000-4000-8000-000000000005','admin') on conflict (profile_id) do nothing;

select ok(not bool_or(has_table_privilege(r, t, p)),'nobody writes the tables directly')
  from unnest(array['anon','authenticated','service_role']) r, unnest(array['public.flow_templates','public.flow_template_order']) t,
       unnest(array['insert','update','delete','truncate']) p;
select ok(not bool_or(has_function_privilege(r, f, 'execute')),'visitors and jobs cannot run the commands')
  from unnest(array['anon','service_role']) r, unnest(array['public.admin_save_flow_template(text,jsonb,integer)',
    'public.admin_reset_flow_template(text,integer)','public.admin_order_flow_templates(text[])']) f;
select ok(not bool_or(has_any_column_privilege('anon',t,'select')),'visitors read nothing')
  from unnest(array['public.flow_templates','public.flow_template_order']) t;
select ok(not has_column_privilege('authenticated','public.flow_templates','updated_by','select'),'stores do not see which admin changed a template');
select is((select public from storage.buckets where id='flow-template-pictures'),false,'pictures are kept in a private bucket');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select throws_ok($$select public.admin_save_flow_template('cart',pg_temp.card('cart','Mine',array[1]),0)$$,'42501',null,'an owner cannot change a template');
select throws_ok($$select public.admin_reset_flow_template('cart',1)$$,'42501',null,'or reset one');
select throws_ok($$select public.admin_order_flow_templates(array['cart'])$$,'42501',null,'or order them');
select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
select throws_ok($$select public.admin_save_flow_template('cart',pg_temp.card('cart','Mine',array[1]),0)$$,'42501','Super admin required','a plain admin cannot either');
select throws_ok($$select public.admin_reset_flow_template('cart',1)$$,'42501','Super admin required','nor reset one');
select throws_ok($$select public.admin_order_flow_templates(array['cart'])$$,'42501','Super admin required','nor order them');

select pg_temp.as_user('00000000-0000-4000-8000-000000000002');
select is(public.admin_save_flow_template('cart',pg_temp.card('cart','Cart, mine',array[2,30,60]),0),1,'a super admin changes one of the originals');
select throws_ok($$select public.admin_save_flow_template('cart',pg_temp.card('cart','Late',array[1]),0)$$,'PT409','Flow template changed','not over a version he has not seen');
select is(public.admin_save_flow_template('own-1',pg_temp.card('browse','New one',array[2]),0),1,'and makes a new one');
select is(public.admin_save_flow_template('own-2',pg_temp.card('visit','Hidden one',array[24],true),0),1,'also a hidden one');
select throws_ok($$select public.admin_save_flow_template('Bad Key',pg_temp.card('cart','x',array[1]),0)$$,'23514',null,'a known kind of key only');
select throws_ok($$select public.admin_save_flow_template('own-3','{"messages":[]}',0)$$,'23514',null,'a template has a message');
select throws_ok($$select public.admin_save_flow_template('own-3',pg_temp.card('cart','x',array[1,2,3,4,5,6,7]),0)$$,'23514',null,'and six at most');
select throws_ok($$select public.admin_order_flow_templates(array['cart','cart'])$$,'23514',null,'each once in the order');
select lives_ok($$select public.admin_order_flow_templates(array['own-1','cart'])$$,'the order is saved');
select lives_ok($$select public.admin_order_flow_templates(array['cart','own-1'])$$,'and changed');

select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select is((select count(*) from public.flow_templates),3::bigint,'every store reads the templates');
select results_eq($$select keys from public.flow_template_order$$,$$values (array['cart','own-1'])$$,'and their order');
select throws_ok($$select pg_temp.build('00000000-0000-4000-8000-000000009001','cart',array[2,30,60],'cart',2)$$,'PT409','This template changed','a flow is built only from the version seen');
select throws_ok($$select pg_temp.build('00000000-0000-4000-8000-000000009001','cart',array[2,30],'cart',1)$$,'PT409','This template changed','with every message of it');
select throws_ok($$select pg_temp.build('00000000-0000-4000-8000-000000009001','cart',array[2,30,61],'cart',1)$$,'PT409','This template changed','at its times');
select throws_ok($$select pg_temp.build('00000000-0000-4000-8000-000000009001','checkout',array[2,30,60],'cart',1)$$,'PT409','This template changed','for its own start');
select throws_ok($$select pg_temp.build('00000000-0000-4000-8000-000000009001','visit',array[24],'own-2',1)$$,'PT409','This template changed','and never from a hidden one');
create temp table ft(k text primary key,v uuid);
insert into ft values('flow',pg_temp.build('00000000-0000-4000-8000-000000009001','cart',array[2,30,60],'cart',1));
select results_eq($$select f->>'template',f->'titles' from jsonb_array_elements(public.journey_flows_built('00000000-0000-4000-8000-000000000101',(select v from ft))) f$$,
  $$values ('cart','["About 2","About 30","About 60"]'::jsonb)$$,'the flow says its template and its messages');
insert into ft values('plain',pg_temp.build('00000000-0000-4000-8000-000000009002','checkout',array[1,24],null,null));
select results_eq($$select f->>'template',f->'titles' from jsonb_array_elements(public.journey_flows_built('00000000-0000-4000-8000-000000000101',(select v from ft where k='plain'))) f$$,
  $$values (null::text,'null'::jsonb)$$,'one of the app’s own recipes says none');
reset role;
select results_eq($$select c.checkpoint#>>'{journeyFlow,plan,1,title}',c.checkpoint#>'{journeyFlow,plan,1}' ? 'example' from public.journey_flow_messages m join public.reference_campaigns c on c.id=m.campaign_id where m.flow_id=(select v from ft where k='flow') order by m.position$$,
  $$values ('About 30',false),('About 30',false),('About 30',false)$$,'every design task has the plan, without the examples');
select ok(not exists(select 1 from public.journey_flow_messages m join public.reference_campaigns c on c.id=m.campaign_id where m.flow_id=(select v from ft where k='plain') and c.checkpoint->'journeyFlow' ? 'plan'),'and a plain flow has none');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000002');
select throws_ok($$select public.admin_reset_flow_template('cart',9)$$,'PT409','Flow template changed','a reset needs the version seen');
select lives_ok($$select public.admin_reset_flow_template('cart',1)$$,'an original goes back');
select is(public.admin_save_flow_template('cart',pg_temp.card('cart','Again',array[1]),2),3,'and can be changed again');
select lives_ok($$select public.admin_reset_flow_template('own-1',1)$$,'a new one is deleted');
select throws_ok($$select public.admin_save_flow_template('own-1',pg_temp.card('browse','Back',array[2]),2)$$,'PT409','Flow template changed','and does not come back from an old window');
select is(public.admin_save_flow_template('browse',jsonb_set(pg_temp.card('browse','Soon',array[0]),'{messages,0,waitMinutes}','30'),0),1,'emails can go out after minutes');
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
-- Two flows a minute at most: the first ones were a while ago.
reset role;
update public.journey_flows set created_at=created_at-interval '1 hour' where id in (select v from ft);
set local role authenticated;
insert into ft values('soon',public.begin_journey_flow('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000009003','browse',
  '[{"reference":"00000000-0000-4000-8000-000000002101","waitHours":0,"waitMinutes":30,"channel":"email"}]','browse',1));
reset role;
select is((select c.checkpoint#>'{journeyFlow,waitMinutes}' from public.journey_flow_messages m join public.reference_campaigns c on c.id=m.campaign_id where m.flow_id=(select v from ft where k='soon')),'30'::jsonb,'and Claude is told those minutes');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select is((select f->'titles'->>0 from jsonb_array_elements(public.journey_flows_built('00000000-0000-4000-8000-000000000101',(select v from ft where k='flow'))) f),'About 2','a flow that was built keeps its messages');
reset role;
select is((select count(*) from public.admin_audit_events where action like 'flow_template%'),9::bigint,'every change is logged');
select * from finish();
rollback;
