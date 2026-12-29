begin;
select no_plan();

-- AUD-INSIGHTS-001: the stored customer insights. Tenant 101: owner ...001,
-- staff ...005. Tenant 102: owner ...004. Synthetic seed only.

create function pg_temp.as_user(sub text) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',sub,'role','authenticated')::text,true)
$$;
create function pg_temp.as_worker() returns void language sql as $$
  select set_config('request.jwt.claims','{"role":"service_role"}',true)
$$;
create function pg_temp.claim(t text) returns uuid language sql as $$
  select public.claim_customer_insights_read(t::uuid)
$$;

-- Grants: browser roles only read; only the worker claims, records and fails.
select ok(not bool_or(has_table_privilege(r,'public.customer_insights',p)),'browser roles cannot write the insights')
  from unnest(array['anon','authenticated']) r, unnest(array['insert','update','delete','truncate']) p;
select ok(not has_table_privilege('anon','public.customer_insights','select'),'anonymous visitors cannot read them');
select ok(not has_column_privilege('authenticated','public.customer_insights','claim_token','select'),
  'members never see the claim token');
select ok(has_column_privilege('authenticated','public.customer_insights','insights','select'),'members read the insights');
select ok(not bool_or(has_table_privilege('service_role','public.customer_insights',p)),'the worker writes only through the commands')
  from unnest(array['insert','update','delete','truncate']) p;
select ok(not bool_or(has_function_privilege(r,f,'execute')),'browser roles cannot run the commands')
  from unnest(array['anon','authenticated']) r,
  unnest(array['public.claim_customer_insights_read(uuid)','public.record_customer_insights(uuid,uuid,jsonb)',
    'public.fail_customer_insights_read(uuid,uuid,text)']) f;
select ok(bool_and(has_function_privilege('service_role',f,'execute')),'the worker runs them')
  from unnest(array['public.claim_customer_insights_read(uuid)','public.record_customer_insights(uuid,uuid,jsonb)',
    'public.fail_customer_insights_read(uuid,uuid,text)']) f;

-- Without the worker's JWT, even a privileged caller is refused.
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select throws_ok($$select pg_temp.claim('00000000-0000-4000-8000-000000000101')$$,'42501',null,
  'a claim without the worker''s role is refused');

-- A claim is taken once; a second page view while it runs reads nothing.
select pg_temp.as_worker();
select set_config('test.token',pg_temp.claim('00000000-0000-4000-8000-000000000101')::text,true);
select isnt(current_setting('test.token'),'','the first claim gives a token');
select is(pg_temp.claim('00000000-0000-4000-8000-000000000101'),null,'a second one waits');
select is(pg_temp.claim('00000000-0000-4000-8000-0000000009ff'),null,'an unknown workspace claims nothing');

-- Only the claim's holder records.
select throws_ok($$select public.record_customer_insights('00000000-0000-4000-8000-000000000101',gen_random_uuid(),'{"v":1}')$$,
  'PT409',null,'another token cannot record');
select throws_ok($$select public.record_customer_insights('00000000-0000-4000-8000-000000000102',gen_random_uuid(),'{"v":1}')$$,
  'PT409',null,'a workspace with no claim cannot record');
select throws_ok($$select public.record_customer_insights('00000000-0000-4000-8000-000000000101',
  current_setting('test.token')::uuid,'[1]')$$,'23514',null,'only an object is stored');

-- Recording ends the claim; a fresh read is not read again for 12 hours.
select public.record_customer_insights('00000000-0000-4000-8000-000000000101',current_setting('test.token')::uuid,
  '{"v":1,"readAt":"2026-12-07T12:00:00Z","empty":true}');
select is((select reading_since from public.customer_insights where tenant_id='00000000-0000-4000-8000-000000000101'),null,
  'recording ends the claim');
select throws_ok($$select public.record_customer_insights('00000000-0000-4000-8000-000000000101',
  current_setting('test.token')::uuid,'{"v":1}')$$,'PT409',null,'a finished claim cannot record again');
select is(pg_temp.claim('00000000-0000-4000-8000-000000000101'),null,'a fresh read is kept');
-- FLOW-JOURNEY-001: only a read that counted people is kept for 12 hours.
update public.customer_insights set read_at=now()-interval '2 hours',insights='{"v":1,"people":{"first":0,"left":null}}' where tenant_id='00000000-0000-4000-8000-000000000101';
select is(pg_temp.claim('00000000-0000-4000-8000-000000000101'),null,'a read that counted people is kept');
update public.customer_insights set insights='{"v":1,"people":{"subscribers":5,"first":null}}' where tenant_id='00000000-0000-4000-8000-000000000101';
select isnt(pg_temp.claim('00000000-0000-4000-8000-000000000101'),null,'a read that could not count the buyers is done again after an hour');
update public.customer_insights set reading_since=null,claim_token=null,insights='{"v":1,"people":{"first":0}}' where tenant_id='00000000-0000-4000-8000-000000000101';
update public.customer_insights set read_at=now()-interval '13 hours' where tenant_id='00000000-0000-4000-8000-000000000101';
select set_config('test.token2',pg_temp.claim('00000000-0000-4000-8000-000000000101')::text,true);
select isnt(current_setting('test.token2'),'','an old read is read again');

-- A claim that ran past its 3 minutes cannot record or fail.
update public.customer_insights set reading_since=now()-interval '4 minutes' where tenant_id='00000000-0000-4000-8000-000000000101';
select throws_ok($$select public.fail_customer_insights_read('00000000-0000-4000-8000-000000000101',
  current_setting('test.token2')::uuid,'bad_key')$$,'PT409',null,'a stale claim cannot fail');
update public.customer_insights set reading_since=now() where tenant_id='00000000-0000-4000-8000-000000000101';

-- A failure keeps the last good read and waits 15 minutes.
select public.fail_customer_insights_read('00000000-0000-4000-8000-000000000101',current_setting('test.token2')::uuid,'bad_key');
select is((select failure||'/'||(insights->>'v') from public.customer_insights where tenant_id='00000000-0000-4000-8000-000000000101'),
  'bad_key/1','the failure is kept beside the last good read');
select is(pg_temp.claim('00000000-0000-4000-8000-000000000101'),null,'a failed read waits');
update public.customer_insights set failed_at=now()-interval '16 minutes' where tenant_id='00000000-0000-4000-8000-000000000101';
select set_config('test.token3',pg_temp.claim('00000000-0000-4000-8000-000000000101')::text,true);
select public.fail_customer_insights_read('00000000-0000-4000-8000-000000000101',current_setting('test.token3')::uuid,'anything');
select is((select failure from public.customer_insights where tenant_id='00000000-0000-4000-8000-000000000101'),'failed',
  'an unknown reason is stored as failed');

-- Members read their own workspace only.
select pg_temp.claim('00000000-0000-4000-8000-000000000102');
select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
set local role authenticated;
select is((select count(*) from public.customer_insights),1::bigint,'staff read their own workspace''s insights');
select is((select tenant_id from public.customer_insights),'00000000-0000-4000-8000-000000000101'::uuid,'and only theirs');
reset role;
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
set local role authenticated;
select is((select tenant_id from public.customer_insights),'00000000-0000-4000-8000-000000000102'::uuid,
  'another owner reads only his own');
reset role;

select * from finish();
rollback;
