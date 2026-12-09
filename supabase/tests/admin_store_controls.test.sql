begin;
select no_plan();

insert into public.platform_admins(profile_id,role) values ('00000000-0000-4000-8000-000000000005','admin');
insert into public.package_cycles(id,tenant_id,package_id,snapshot,allocation_micro,daily_micro,used_micro,reserved_micro,ends_at)
select '00000000-0000-4000-8000-0000000000c1','00000000-0000-4000-8000-000000000101',id,
  '{"name":"Fixture plan","emails_per_month":12}',20000000,2000000,4000000,1000000,now()+interval '20 days'
from public.packages order by created_at limit 1;
insert into public.job_runs(tenant_id,kind,idempotency_key,input,created_by) values
  ('00000000-0000-4000-8000-000000000101','ops.health','controls:one','{"private":"not-in-diagnostics"}','00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8000-000000000102','ops.health','controls:two','{"private":"other-store-payload"}','00000000-0000-4000-8000-000000000004');
insert into public.strategy_runs(id,tenant_id,start_on,state,pulse,offer_pick,plan,created_by)
values ('00000000-0000-4000-8000-0000000000e1','00000000-0000-4000-8000-000000000101',current_date,'planned','{"offers":[]}','{"mode":"auto"}','{"slots":[]}','00000000-0000-4000-8000-000000000001');
insert into public.email_builds(tenant_id,run_id,slot,push_key,created_by)
select '00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-0000000000e1',n,gen_random_uuid(),'00000000-0000-4000-8000-000000000001' from generate_series(0,1)n;
select set_config('test.cycle_end',(select ends_at::text from public.package_cycles where id='00000000-0000-4000-8000-0000000000c1'),true);

select ok(not bool_or(has_function_privilege(r,f,'execute')),'anon and service_role cannot execute store controls')
from unnest(array['anon','service_role']) r,unnest(array[
 'public.admin_store_controls(uuid)','public.admin_add_store_note(uuid,text)',
 'public.admin_set_store_limits(uuid,uuid,bigint,bigint,integer,bigint,bigint,integer,text)']) f;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
select throws_ok($$select public.admin_store_controls('00000000-0000-4000-8000-000000000101')$$,'42501',null,'store owners cannot read admin diagnostics');
select throws_ok($$select public.admin_add_store_note('00000000-0000-4000-8000-000000000101','Owner note')$$,'42501',null,'store owners cannot write admin notes');
select throws_ok($$select public.admin_set_store_limits('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-0000000000c1',25000000,2000000,20,20000000,2000000,12,'Pilot')$$,'42501',null,'store owners cannot change limits');

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',true);
select is(public.admin_store_controls('00000000-0000-4000-8000-000000000101')->>'storeId','00000000-0000-4000-8000-000000000101','plain admins can read the requested store');
select lives_ok($$select public.admin_add_store_note('00000000-0000-4000-8000-000000000101','  Review brand approval  ')$$,'plain admins can append notes');
select lives_ok($$select public.admin_add_store_note('00000000-0000-4000-8000-000000000102','Other store note')$$,'another store may have its own note');
select is(public.admin_store_controls('00000000-0000-4000-8000-000000000101')->'notes'->0->>'body','Review brand approval','notes are trimmed and tenant scoped');
select is(jsonb_array_length(public.admin_store_controls('00000000-0000-4000-8000-000000000101')->'notes'),1,'other store notes are excluded');
select is(jsonb_array_length(public.admin_store_controls('00000000-0000-4000-8000-000000000101')->'jobs'),1,'other store jobs are excluded');
select ok(position('not-in-diagnostics' in public.admin_store_controls('00000000-0000-4000-8000-000000000101')::text)=0,'job payloads are excluded');
select is(public.admin_store_controls('00000000-0000-4000-8000-000000000199'),null::jsonb,'missing stores return no diagnostics');
select throws_ok($$select public.admin_add_store_note('00000000-0000-4000-8000-000000000101','  ')$$,'23514',null,'empty notes are refused');
select throws_ok($$select public.admin_add_store_note('00000000-0000-4000-8000-000000000199','Missing store')$$,'PT409',null,'notes cannot be written to missing stores');
select throws_ok($$select public.admin_set_store_limits('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-0000000000c1',25000000,2000000,20,20000000,2000000,12,'Pilot')$$,'42501',null,'plain admins cannot change limits');

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
select throws_ok($$select public.admin_set_store_limits('00000000-0000-4000-8000-000000000102','00000000-0000-4000-8000-0000000000c1',25000000,2000000,20,20000000,2000000,12,'Pilot')$$,'PT409',null,'a cycle from another store is refused');
select throws_ok($$select public.admin_set_store_limits('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-0000000000c1',25000000,2000000,20,19000000,2000000,12,'Pilot')$$,'PT409',null,'stale limits cannot overwrite a later edit');
select throws_ok($$select public.admin_set_store_limits('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-0000000000c1',4000000,2000000,20,20000000,2000000,12,'Pilot')$$,'23514',null,'the allowance must cover spent and reserved AI');
select throws_ok($$select public.admin_set_store_limits('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-0000000000c1',25000000,26000000,20,20000000,2000000,12,'Pilot')$$,'23514',null,'the daily cap cannot exceed the allowance');
select throws_ok($$select public.admin_set_store_limits('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-0000000000c1',25000001,2000000,20,20000000,2000000,12,'Pilot')$$,'23514',null,'fractional cents are refused at the database');
select throws_ok($$select public.admin_set_store_limits('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-0000000000c1',25000000,2000000,0,20000000,2000000,12,'Pilot')$$,'23514',null,'zero emails is not unlimited');
select throws_ok($$select public.admin_set_store_limits('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-0000000000c1',25000000,2000000,20,20000000,2000000,12,' ')$$,'23514',null,'an audit reason is required');
select throws_ok($$select public.admin_set_store_limits('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-0000000000c1',25000000,2000000,1,20000000,2000000,12,'Pilot')$$,'23514',null,'the email limit cannot fall below emails already started');
select lives_ok($$select public.admin_set_store_limits('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-0000000000c1',25000000,2000000,20,20000000,2000000,12,'Pilot allowance')$$,'super admins can change current-cycle limits');
select is((public.admin_store_controls('00000000-0000-4000-8000-000000000101')->'cycle'->>'allocationMicro')::bigint,25000000::bigint,'the saved allowance is read back');
select is((public.admin_store_controls('00000000-0000-4000-8000-000000000101')->'cycle'->>'usedMicro')::bigint,4000000::bigint,'existing usage is preserved');
select is((public.admin_store_controls('00000000-0000-4000-8000-000000000101')->'cycle'->>'reservedMicro')::bigint,1000000::bigint,'pending usage is preserved');
select is((public.admin_store_controls('00000000-0000-4000-8000-000000000101')->'cycle'->>'endsAt')::timestamptz,current_setting('test.cycle_end')::timestamptz,'the renewal date is preserved');
select is(public.admin_audit_log()->0->>'action','store_limits_changed','limit changes are audited');
select is(public.admin_audit_log()->0->'detail'->>'reason','Pilot allowance','the audit contains the reason');
select lives_ok($$select public.admin_set_store_limits('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-0000000000c1',25000000,2000000,null,25000000,2000000,20,'Unlimited pilot')$$,'a null email limit means unlimited');
select is(public.admin_store_controls('00000000-0000-4000-8000-000000000101')->'cycle'->'emailLimit','null'::jsonb,'unlimited is explicitly represented');
reset role;
update public.package_cycles set ends_at=now()-interval '1 second' where id='00000000-0000-4000-8000-0000000000c1';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
select throws_ok($$select public.admin_set_store_limits('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-0000000000c1',25000000,2000000,20,25000000,2000000,null,'Expired pilot')$$,'PT409',null,'expired cycles cannot be edited');
select * from finish();
rollback;
