begin;
select no_plan();
-- GROS-SMART-011. Tenant 101 owner = ...001, staff = ...005, admin = ...006; tenant 102 owner = ...004. Synthetic seed only.
-- Melbourne is up to 11 hours ahead of UTC: its day is what counts.
update public.tenants set timezone='Australia/Melbourne' where id='00000000-0000-4000-8000-000000000101';
create function pg_temp.d(n integer) returns date language sql as $$
  select (now() at time zone 'Australia/Melbourne')::date+n $$;
create function pg_temp.save(t text, a integer, b integer) returns boolean language sql as $$
  select public.save_closed_days(('00000000-0000-4000-8000-000000000'||t)::uuid,pg_temp.d(a),pg_temp.d(b)) $$;
create function pg_temp.be(who text) returns void language sql as $$
  select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000'||who||'","role":"authenticated"}',true) $$;

-- The rights themselves: a refusal inside the command gives the same code.
select ok(not has_function_privilege(r,f,'execute'),r||' may not run '||f)
  from unnest(array['anon','service_role']) r,
    unnest(array['public.save_closed_days(uuid,date,date)','public.delete_closed_days(uuid,uuid)']) f;
select ok(not has_table_privilege(r,'public.closed_days','insert,update,delete,truncate'),r||' may not write the table')
  from unnest(array['anon','authenticated','service_role']) r;
select ok(not has_table_privilege('anon','public.closed_days','select'),'nobody without a session reads it');

select set_config('request.jwt.claims','{"role":"anon"}',true);
set local role anon;
select throws_ok($$select pg_temp.save('101',3,10)$$,'42501',null,'no session, no closed days');
reset role;
select pg_temp.be('005');
set local role authenticated;
select throws_ok($$select pg_temp.save('101',3,10)$$,'42501',null,'staff cannot add');
select pg_temp.be('006');
select throws_ok($$select pg_temp.save('101',3,10)$$,'42501',null,'an admin cannot add');
select pg_temp.be('004');
select throws_ok($$select pg_temp.save('101',3,10)$$,'42501',null,'another owner cannot add here');

select pg_temp.be('001');
select is(pg_temp.save('101',3,10),true,'the owner adds days');
select is(pg_temp.save('101',3,10),false,'a second click adds nothing');
select is((select count(*)::int from public.closed_days),1,'one row');
select is((select created_by from public.closed_days),'00000000-0000-4000-8000-000000000001'::uuid,'who added them is kept');
select throws_ok($$select pg_temp.save('101',10,3)$$,'23514',null,'the last day is not before the first');
select throws_ok($$select pg_temp.save('101',1,94)$$,'23514',null,'three months at most');
select throws_ok($$select pg_temp.save('101',-9,-1)$$,'23514',null,'days that ended yesterday in the store are refused');
select is(pg_temp.save('101',-3,0),true,'days that end today are not over');
select is(pg_temp.save('101',1,93),true,'92 days on is still fine');
select is(pg_temp.save('101',5,5),true,'one day is fine');
select lives_ok($$select pg_temp.save('101',-2,2)$$,'a closed week that runs now is fine');
select throws_ok($$select public.save_closed_days('00000000-0000-4000-8000-000000000101',null,pg_temp.d(0))$$,'23514',null,'both days are needed');
select throws_ok($$insert into public.closed_days(tenant_id,starts_on,ends_on) values('00000000-0000-4000-8000-000000000101',pg_temp.d(0),pg_temp.d(0))$$,'42501',null,'no direct write');
select throws_ok($$delete from public.closed_days$$,'42501',null,'no direct delete');
select count(pg_temp.save('101',n,n)) from generate_series(20,64) n;
select throws_ok($$select pg_temp.save('101',80,81)$$,'PT409',null,'at most 50');
select is(pg_temp.save('101',3,10),false,'at 50, days already there are still just there');

-- Another workspace sees and removes nothing.
select set_config('test.id',(select id::text from public.closed_days where starts_on=pg_temp.d(3) and ends_on=pg_temp.d(10)),true);
select pg_temp.be('004');
select is((select count(*)::int from public.closed_days),0,'another workspace reads none');
select throws_ok($$select public.delete_closed_days('00000000-0000-4000-8000-000000000101',current_setting('test.id')::uuid)$$,'42501',null,'another owner cannot remove');
select lives_ok($$select public.delete_closed_days('00000000-0000-4000-8000-000000000102',current_setting('test.id')::uuid)$$,'naming his own workspace changes nothing here');
select pg_temp.be('005');
select is((select count(*)::int from public.closed_days),50,'staff read them, and none is gone');
select throws_ok($$select public.delete_closed_days('00000000-0000-4000-8000-000000000101',current_setting('test.id')::uuid)$$,'42501',null,'staff cannot remove');
select pg_temp.be('001');
select lives_ok($$select public.delete_closed_days('00000000-0000-4000-8000-000000000101',current_setting('test.id')::uuid)$$,'the owner removes them');
select lives_ok($$select public.delete_closed_days('00000000-0000-4000-8000-000000000101',current_setting('test.id')::uuid)$$,'twice is fine');
select is((select count(*)::int from public.closed_days),49,'only those days went');
reset role;
select is((select count(*)::int from public.workspace_events where kind='closed_days_deleted' and entity_id=current_setting('test.id')::uuid
  and tenant_id='00000000-0000-4000-8000-000000000101' and actor_id='00000000-0000-4000-8000-000000000001' and detail->>'from'=pg_temp.d(3)::text),1,
  'who removed which days is kept, once');
select is((select count(*)::int from public.workspace_events where kind='closed_days_added' and entity_id=current_setting('test.id')::uuid),1,'and who added them');
-- Days that are over make room again.
update public.closed_days set starts_on=pg_temp.d(-20),ends_on=pg_temp.d(-10) where starts_on=pg_temp.d(20);
select pg_temp.be('001');
set local role authenticated;
select is(pg_temp.save('101',70,70)||'|'||pg_temp.save('101',71,71),'true|true','days that are over do not count');
reset role;

-- The worker reads, and never writes.
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
select is((select count(*)::int from public.closed_days where tenant_id='00000000-0000-4000-8000-000000000101'),51,'the planner reads them');
select throws_ok($$select pg_temp.save('101',5,6)$$,'42501',null,'the worker adds none');
reset role;
select * from finish();
rollback;
