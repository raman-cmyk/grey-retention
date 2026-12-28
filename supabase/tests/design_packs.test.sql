begin;
select no_plan();

-- PACK-001: packs made by GROS, chosen by a store's owner. Workspace 101:
-- owner ...01, staff ...05. Workspace 102: owner ...04.
create function pg_temp.as_user(sub text) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',sub,'role','authenticated')::text,true)
$$;
create function pg_temp.email(n integer) returns uuid language sql as $$
  select ('00000000-0000-4000-8000-0000000071'||lpad(n::text,2,'0'))::uuid
$$;
select ok(not bool_or(has_function_privilege(r,f,'execute')),'packs are changed by the service only: '||f)
from unnest(array['anon','authenticated']) r,unnest(array['public.save_design_pack(uuid,uuid,text,text)',
  'public.add_design_pack_email(uuid,uuid)','public.remove_design_pack_email(uuid,uuid)',
  'public.move_design_pack_email(uuid,uuid)','public.publish_design_pack(uuid,boolean)']) f group by f;
select ok(not bool_or(has_function_privilege(r,'public.choose_design_pack(uuid,uuid)','execute')),'only an owner’s own session chooses') from unnest(array['anon','service_role']) r;
select ok(not bool_or(has_table_privilege(r,t,'select')),'packs are read through the server: '||t)
from unnest(array['anon','authenticated']) r,unnest(array['public.design_packs','public.design_pack_emails']) t group by t;
select ok(bool_and(relrowsecurity),'RLS is on') from pg_class where oid in ('public.design_packs'::regclass,'public.design_pack_emails'::regclass);

insert into public.admin_email_catalog(id,source_key,kind,title,source_data,source_path,created_by,labels)
select pg_temp.email(n),'pack-test-'||n,'upload','Pack email '||n,'{}','originals/pack-'||n,'00000000-0000-4000-8000-000000009902',
  case when n=16 then null else '{"brand":"Example"}'::jsonb end
from generate_series(1,17) n;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
create temp table p as select public.save_design_pack('00000000-0000-4000-8000-000000009902',null,' Soft ','Calm') as id;
grant select on p to authenticated;
select is((select name||'/'||note||'/'||published from public.design_packs where id=(select id from p)),'Soft/Calm/false','a new pack is hidden');
select throws_ok($$select public.save_design_pack('00000000-0000-4000-8000-000000009902',null,'soft','')$$,'23505',null,'two packs never share a name');
select throws_ok($$select public.publish_design_pack((select id from p),true)$$,'23514',null,'an empty pack is not shown');
select lives_ok($$select public.add_design_pack_email((select id from p),pg_temp.email(16))$$,'an email still being read can be added');
select throws_ok($$select public.publish_design_pack((select id from p),true)$$,'23514',null,'nor one without a ready email');
select lives_ok($$select public.remove_design_pack_email((select id from p),pg_temp.email(16))$$,'taken out');
select is((select count(*)::integer from public.design_pack_emails),0,'before owners saw the pack nothing is kept');
select lives_ok($$select public.add_design_pack_email((select id from p),pg_temp.email(n)) from generate_series(1,15) n$$,'fifteen emails');
select lives_ok($$select public.add_design_pack_email((select id from p),pg_temp.email(3))$$,'the same email again changes nothing');
select throws_ok($$select public.add_design_pack_email((select id from p),pg_temp.email(17))$$,'23514',null,'not a sixteenth');
select lives_ok($$select public.move_design_pack_email((select id from p),pg_temp.email(2))$$,'one place earlier');
select is((select array_agg(email_id order by position) from public.design_pack_emails where position<3),
  array[pg_temp.email(2),pg_temp.email(1),pg_temp.email(3)],'the two changed places');
select lives_ok($$select public.move_design_pack_email((select id from p),pg_temp.email(2))$$,'the first stays first');
update public.admin_email_catalog set deleted_at=now() where id=pg_temp.email(15);
select lives_ok($$select public.add_design_pack_email((select id from p),pg_temp.email(17))$$,'an email deleted from the library leaves room');
update public.admin_email_catalog set deleted_at=null where id=pg_temp.email(15);
select is((select count(distinct position)::integer from public.design_pack_emails),16,'brought back, it shares its place with no other');
select lives_ok($$select public.remove_design_pack_email((select id from p),pg_temp.email(17))$$,'and the extra one goes');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select throws_ok($$select public.choose_design_pack('00000000-0000-4000-8000-000000000101',(select id from p))$$,'PT409',null,'a hidden pack cannot be chosen');
reset role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select lives_ok($$select public.publish_design_pack((select id from p),true)$$,'the pack is shown');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
select throws_ok($$select public.choose_design_pack('00000000-0000-4000-8000-000000000101',(select id from p))$$,'42501',null,'staff cannot choose');
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select throws_ok($$select public.choose_design_pack('00000000-0000-4000-8000-000000000101',(select id from p))$$,'42501',null,'another store’s owner cannot choose');
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select lives_ok($$select public.set_journey_design_pack('00000000-0000-4000-8000-000000000101','bold')$$,'a simple style first');
select lives_ok($$select public.choose_design_pack('00000000-0000-4000-8000-000000000101',(select id from p))$$,'the owner chooses the pack');
select is((select design_pack is null and design_pack_id=(select id from p) from public.journey_settings),true,'it takes the style’s place');
select lives_ok($$select public.begin_journey_flow('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000007201','cart',jsonb_build_array(jsonb_build_object('reference',pg_temp.email(1),'waitHours',1)))$$,'a flow is built from its email');
reset role;
select is((select checkpoint->'journeyFlow'->'pack' from public.reference_campaigns where checkpoint#>>'{journeyFlow,kind}'='cart'),'null'::jsonb,'and follows that email, not a style');
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select lives_ok($$select public.remove_design_pack_email((select id from p),pg_temp.email(1))$$,'taken out later');
select ok((select removed_at is not null from public.design_pack_emails where email_id=pg_temp.email(1)),'the flow built from it can still read it');
select lives_ok($$select public.publish_design_pack((select id from p),false)$$,'hidden again');
select ok((select published_at is not null from public.design_packs where id=(select id from p)),'but once shown stays known');
select is((select design_pack_id from public.journey_settings where tenant_id='00000000-0000-4000-8000-000000000101'),(select id from p),'a store keeps the pack it chose');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select lives_ok($$select public.set_journey_design_pack('00000000-0000-4000-8000-000000000101','clean')$$,'back to a style');
select is((select design_pack||coalesce(design_pack_id::text,'') from public.journey_settings),'clean','which takes the pack’s place');

select * from finish();
rollback;
