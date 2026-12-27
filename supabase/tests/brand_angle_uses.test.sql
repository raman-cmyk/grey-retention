begin;
select plan(25);

-- ANGLE-002: the angle of each email GROS prepares. Owner ...01 and staff
-- ...05 are in workspace 101; owner ...04 runs workspace 102.
create function pg_temp.as_user(sub text) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',sub,'role','authenticated')::text,true)
$$;
create function pg_temp.as_worker() returns void language sql as $$
  select set_config('request.jwt.claims','{"role":"service_role"}',true)
$$;
create function pg_temp.job(n integer) returns text language sql as $$
  select 'design:00000000-0000-4000-8000-0000000010'||lpad(n::text,2,'0')
$$;
insert into public.brand_angles(id,tenant_id,found_key,words,found_in,state,decided_at) values
  ('00000000-0000-4000-8000-00000000a001','00000000-0000-4000-8000-000000000101','one pan','One pan replaces five pots','emails','approved',now()),
  ('00000000-0000-4000-8000-00000000a002','00000000-0000-4000-8000-000000000101','one block','Made from one block of steel','emails','suggested',null),
  ('00000000-0000-4000-8000-00000000a003','00000000-0000-4000-8000-000000000102','other','Another store has its own','emails','approved',now());

select ok(not bool_or(has_table_privilege(r,'public.brand_angle_uses',p)),'no role writes uses directly')
  from unnest(array['anon','authenticated','service_role']) r, unnest(array['insert','update','delete','truncate']) p;
select ok(not has_table_privilege('anon','public.brand_angle_uses','select'),'anonymous visitors cannot read uses');
select ok((select relrowsecurity from pg_class where oid='public.brand_angle_uses'::regclass),'row level security is on');
select ok(not bool_or(has_function_privilege(r,'public.use_brand_angle(uuid,text,uuid,timestamptz,bigint)','execute'))
  and has_function_privilege('service_role','public.use_brand_angle(uuid,text,uuid,timestamptz,bigint)','execute'),'only the worker saves a use')
  from unnest(array['anon','authenticated']) r;

set local role service_role;
select pg_temp.as_worker();
select is(public.use_brand_angle('00000000-0000-4000-8000-000000000101',pg_temp.job(1),'00000000-0000-4000-8000-00000000a001',now(),0),1::bigint,'the first email gets its angle');
select throws_ok(format('select public.use_brand_angle(%L,%L,null,now(),0)','00000000-0000-4000-8000-000000000101',pg_temp.job(2)),
  'PT409',null,'a choice made before the last decision is refused');
select is(public.use_brand_angle('00000000-0000-4000-8000-000000000101',pg_temp.job(2),null,now()+interval '1 day',1),2::bigint,'an email without an angle is kept too');
select is(public.use_brand_angle('00000000-0000-4000-8000-000000000101','setup:00000000-0000-4000-8000-000000001099:3',
  '00000000-0000-4000-8000-00000000a001',now()+interval '2 days',2),3::bigint,'a setup message has its own key');
select is(public.use_brand_angle('00000000-0000-4000-8000-000000000101',pg_temp.job(1),null,now()+interval '3 hours',3),4::bigint,'the same email is decided again');
select is((select count(*)||':'||count(angle_id) from public.brand_angle_uses),'3:1','and replaces its own row');
select throws_ok(format('select public.use_brand_angle(%L,%L,%L,now(),4)','00000000-0000-4000-8000-000000000101',pg_temp.job(3),'00000000-0000-4000-8000-00000000a002'),
  'PT409',null,'an angle the owner did not approve is refused');
select throws_ok(format('select public.use_brand_angle(%L,%L,%L,now(),4)','00000000-0000-4000-8000-000000000101',pg_temp.job(3),'00000000-0000-4000-8000-00000000a003'),
  'PT409',null,'another store''s angle is refused');
select throws_ok($$select public.use_brand_angle('00000000-0000-4000-8000-000000000101','other:1',null,now(),4)$$,'23514',null,'an unknown key is refused');
select throws_ok(format('select public.use_brand_angle(%L,%L,null,now(),null)','00000000-0000-4000-8000-000000000101',pg_temp.job(3)),'23514',null,'a choice that names no last decision is refused');
select throws_ok(format('select public.use_brand_angle(%L,%L,null,now(),0)','00000000-0000-4000-8000-0000000009ff',pg_temp.job(3)),'42501',null,'an unknown workspace is refused');
select is(public.use_brand_angle('00000000-0000-4000-8000-000000000102',pg_temp.job(4),'00000000-0000-4000-8000-00000000a003',now(),0),1::bigint,'another store counts on its own');
select is(public.use_brand_angle('00000000-0000-4000-8000-000000000102',pg_temp.job(4),'00000000-0000-4000-8000-00000000a003',null,1),2::bigint,'an email without a date yet is kept too');

select is((select send_at from public.brand_angle_uses where use_key=pg_temp.job(1)),now()+interval '3 hours','the replaced row has its own time');
select set_config('request.jwt.claims','',true);
select throws_ok(format('select public.use_brand_angle(%L,%L,null,now(),4)','00000000-0000-4000-8000-000000000101',pg_temp.job(3)),'42501',null,'without the worker''s own claims nothing is saved');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
select is((select count(*)::integer from public.brand_angle_uses),3,'staff see their own workspace only');
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select is((select count(*)::integer from public.brand_angle_uses),1,'another owner sees none of them');
select throws_ok(format('select public.use_brand_angle(%L,%L,null,now(),1)','00000000-0000-4000-8000-000000000102',pg_temp.job(5)),'42501',null,'a signed-in person cannot save a use');

reset role;
select throws_ok(format('insert into public.brand_angle_uses(tenant_id,use_key,angle_id,send_at,seq) values (%L,%L,%L,now(),99)','00000000-0000-4000-8000-000000000101',pg_temp.job(6),'00000000-0000-4000-8000-00000000a003'),
  '23503',null,'an email can never point at another store''s angle');
update public.brand_angles set state='rejected' where id='00000000-0000-4000-8000-00000000a001';
set local role service_role;
select pg_temp.as_worker();
select throws_ok(format('select public.use_brand_angle(%L,%L,%L,now(),4)','00000000-0000-4000-8000-000000000101',pg_temp.job(3),'00000000-0000-4000-8000-00000000a001'),
  'PT409',null,'an angle refused after it was approved is not used again');
reset role;
delete from public.brand_angles where id='00000000-0000-4000-8000-00000000a001';
select is((select count(*)||':'||count(angle_id) from public.brand_angle_uses where tenant_id='00000000-0000-4000-8000-000000000101'),'3:0','a removed angle leaves its emails');

select * from finish();
rollback;
