begin;
select no_plan();

-- BDI-004b: the guidelines reader. Tenant 101: owner ...001, staff ...005.
-- Tenant 102: owner ...004. Synthetic seed only.

create function pg_temp.as_user(sub text) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',sub,'role','authenticated')::text,true)
$$;
create function pg_temp.as_worker() returns void language sql as $$
  select set_config('request.jwt.claims','{"role":"service_role"}',true)
$$;
create function pg_temp.sha(n int) returns text language sql as $$ select lpad(to_hex(n),64,'0') $$;
create function pg_temp.reads(tenant text, state text) returns integer language sql as $$
  select count(*)::integer from public.job_runs
    where tenant_id=tenant::uuid and kind='brand.read_guidelines' and status=state
$$;
create function pg_temp.current(tenant text default '00000000-0000-4000-8000-000000000101') returns integer language sql as $$
  select count(*)::integer from public.brand_findings
    where tenant_id=tenant::uuid and source='guidelines' and superseded_at is null
$$;
create function pg_temp.finding(file text, topic text default 'tone', statement text default 'Write like a friend.')
returns jsonb language sql as $$
  select jsonb_build_object('topic',topic,'statement',statement,
    'evidence',jsonb_build_object('ref','guidelines:'||file,'quote','We talk like a friend'),
    'confidence',0.8,'model','gemini-2.5-flash')
$$;

select ok(not has_function_privilege('authenticated','public.claim_guidelines_reading()','execute')
  and not has_function_privilege('anon','public.claim_guidelines_reading()','execute')
  and has_function_privilege('service_role','public.claim_guidelines_reading()','execute'),'only the worker claims a read');
select ok(not has_function_privilege('authenticated','public.record_guideline_findings(uuid,uuid,jsonb,jsonb,jsonb)','execute')
  and has_function_privilege('service_role','public.record_guideline_findings(uuid,uuid,jsonb,jsonb,jsonb)','execute'),
  'only the worker records findings');
select ok(not has_function_privilege('anon','public.record_guideline_findings(uuid,uuid,jsonb,jsonb,jsonb)','execute')
  and not has_function_privilege('anon','public.guidelines_readings_waiting()','execute'),'a visitor reaches neither');
select ok(not has_function_privilege('anon','private.queue_guidelines_reading(uuid,uuid)','execute')
  and not has_function_privilege('authenticated','private.queue_guidelines_reading(uuid,uuid)','execute')
  and not has_function_privilege('service_role','private.queue_guidelines_reading(uuid,uuid)','execute'),
  'nobody queues a read directly');
select ok(not has_function_privilege('authenticated','public.guidelines_readings_waiting()','execute')
  and has_function_privilege('service_role','public.guidelines_readings_waiting()','execute'),'only the worker counts the reads');

insert into storage.objects(bucket_id,name)
  select 'brand-guidelines', t||'/00000000-0000-4000-8000-00000000'||f||'.pdf'
  from (values ('00000000-0000-4000-8000-000000000101','a001'),('00000000-0000-4000-8000-000000000101','a002'),
    ('00000000-0000-4000-8000-000000000102','b001')) x(t,f);

-- Adding a file queues one read; a second add replaces the waiting read.
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
set local role authenticated;
select lives_ok($$select public.add_guideline_file('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-00000000a001',
  'Brand guide.pdf',pg_temp.sha(1),1200000,12)$$,'the owner adds a file');
reset role;
select is(pg_temp.reads('00000000-0000-4000-8000-000000000101','queued'),1,'a read is queued for the new file');
set local role authenticated;
select lives_ok($$select public.add_guideline_file('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-00000000a002',
  'Voice.pdf',pg_temp.sha(2),300000,4)$$,'and a second file');
reset role;
select is(pg_temp.reads('00000000-0000-4000-8000-000000000101','queued'),1,'still one read waits');
select is(pg_temp.reads('00000000-0000-4000-8000-000000000101','cancelled'),1,'the earlier one is cancelled');
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
set local role authenticated;
select lives_ok($$select public.add_guideline_file('00000000-0000-4000-8000-000000000102','00000000-0000-4000-8000-00000000b001',
  'Own.pdf',pg_temp.sha(1),300,2)$$,'the other owner adds his own');

-- A member can neither count, claim nor record.
select throws_ok($$select public.guidelines_readings_waiting()$$,'42501',null,'a member cannot count the reads');
select throws_ok($$select * from public.claim_guidelines_reading()$$,'42501',null,'a member cannot claim a read');
reset role;

-- The worker: the fixture sweep never takes a guidelines read; its own claim does.
set local role service_role;
select pg_temp.as_worker();
select is(public.guidelines_readings_waiting(),2,'two reads wait');
select is((select count(*)::integer from public.claim_job('00000000-0000-4000-8000-000000000101')
  where kind='brand.read_guidelines'),0,'the workspace jobs never take a guidelines read');
reset role;
-- Workspace 101's read first.
update public.job_runs set available_at=now()-interval '1 hour'
  where tenant_id='00000000-0000-4000-8000-000000000101' and kind='brand.read_guidelines' and status='queued';
set local role service_role;
select pg_temp.as_worker();
select set_config('test.job',(select id::text from public.claim_guidelines_reading()),true);
reset role;
select is((select tenant_id::text||'/'||status||'/'||attempt from public.job_runs where id=current_setting('test.job')::uuid),
  '00000000-0000-4000-8000-000000000101/running/1','the claim takes the oldest read and starts it');
select ok((select lease_until > now()+interval '170 seconds' from public.job_runs where id=current_setting('test.job')::uuid),
  'with a lease long enough for three PDFs');
select set_config('test.lease',(select lease_token::text from public.job_runs where id=current_setting('test.job')::uuid),true);

create function pg_temp.record(findings jsonb, files jsonb, summary jsonb) returns jsonb language sql as $$
  select public.record_guideline_findings(current_setting('test.job')::uuid,current_setting('test.lease')::uuid,findings,files,summary)
$$;

-- An owner cannot record or fail it, even with the lease.
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select throws_ok($$select public.fail_job(current_setting('test.job')::uuid,current_setting('test.lease')::uuid,'transient')$$,
  '42501',null,'an owner cannot fail a running guidelines read');
select throws_ok($$select public.record_guideline_findings(current_setting('test.job')::uuid,current_setting('test.lease')::uuid,
  '[]','[]','{"state":"skipped","reason":"no_model"}')$$,'42501',null,'an owner cannot record findings');
reset role;

set local role service_role;
select pg_temp.as_worker();
select throws_ok($$select public.record_guideline_findings(current_setting('test.job')::uuid,'00000000-0000-4000-8000-00000000bbbb',
  '[]','[]','{"state":"skipped"}')$$,'PT409',null,'only under the job''s lease');
select throws_ok(format('select pg_temp.record(''[]'',''[]'',%L)',s),'23514',null,'refused summary: '||s)
  from unnest(array['{"state":"great"}','{"state":"skipped","why":"x"}','{"state":"skipped","reason":"Not Words"}','[]']) s;
select throws_ok($$select pg_temp.record('[]','[]','{"state":"ready"}')$$,'23514',null,'ready needs the files read');
select throws_ok($$select pg_temp.record('[]','["00000000-0000-4000-8000-00000000a001"]','{"state":"skipped"}')$$,
  '23514',null,'a skipped read names no files');
select throws_ok($$select pg_temp.record('[]','["00000000-0000-4000-8000-00000000a001","00000000-0000-4000-8000-00000000a001"]',
  '{"state":"ready"}')$$,'23514',null,'a file named twice is refused');
select throws_ok($$select pg_temp.record('[]','["00000000-0000-4000-8000-00000000b001"]','{"state":"ready"}')$$,
  'PT409',null,'another workspace''s file is not this read''s');
select throws_ok($$select pg_temp.record('[]','[]','{"state":"none"}')$$,'PT409',null,
  'none is refused while the workspace has files');
select throws_ok(format('select pg_temp.record(%L,''["00000000-0000-4000-8000-00000000a001"]'',''{"state":"ready"}'')',f),
  '23514',null,'refused finding: '||label)
  from (values
    ('a file not read here', jsonb_build_array(pg_temp.finding('00000000-0000-4000-8000-00000000a002'))),
    ('a topic the guidelines never state', jsonb_build_array(pg_temp.finding('00000000-0000-4000-8000-00000000a001','claim'))),
    ('an extra key', jsonb_build_array(pg_temp.finding('00000000-0000-4000-8000-00000000a001')||'{"value":{}}'::jsonb)),
    ('no model', jsonb_build_array(pg_temp.finding('00000000-0000-4000-8000-00000000a001')-'model')),
    ('a confidence over 1', jsonb_build_array(pg_temp.finding('00000000-0000-4000-8000-00000000a001')||'{"confidence":2}'::jsonb)),
    ('a one-letter statement', jsonb_build_array(pg_temp.finding('00000000-0000-4000-8000-00000000a001','tone','x')))
  ) x(label,f);
select throws_ok($$select pg_temp.record(jsonb_build_array(pg_temp.finding('00000000-0000-4000-8000-00000000a001')),
  '[]','{"state":"skipped","reason":"no_model"}')$$,'23514',null,'a skipped read saves no findings');

-- A read of both files is saved all at once.
select is(pg_temp.record(jsonb_build_array(
    pg_temp.finding('00000000-0000-4000-8000-00000000a001'),
    pg_temp.finding('00000000-0000-4000-8000-00000000a002','audience','Busy parents who cook at home.')),
  '["00000000-0000-4000-8000-00000000a001","00000000-0000-4000-8000-00000000a002"]','{"state":"ready"}'),
  '{"findings":2,"replaced":true}'::jsonb,'the worker records the read');
select throws_ok($$select pg_temp.record('[]','[]','{"state":"skipped"}')$$,'PT409',null,'a finished read is not recorded twice');
reset role;
select is(pg_temp.current(),2,'two findings are current');
select is((select string_agg(topic||':'||pass||':'||(evidence->>'ref'),',' order by topic) from public.brand_findings
  where tenant_id='00000000-0000-4000-8000-000000000101' and source='guidelines'),
  'audience:model:guidelines:00000000-0000-4000-8000-00000000a002,tone:model:guidelines:00000000-0000-4000-8000-00000000a001',
  'each names the file it came from');
select is((select status||'/'||(checkpoint->>'state')||'/'||(checkpoint->>'files')||'/'||(checkpoint->>'findings')
  from public.job_runs where id=current_setting('test.job')::uuid),'succeeded/ready/2/2','the job is finished with its counts');
select ok(exists(select 1 from public.job_runs where tenant_id='00000000-0000-4000-8000-000000000101'
  and kind='brand.write_book' and status in ('queued','retry_wait','running')),'the Brand book''s rewrite is queued');
select throws_ok($$insert into public.brand_findings(tenant_id,run_id,source,topic,statement,evidence,confidence,pass)
  values ('00000000-0000-4000-8000-000000000101',current_setting('test.job')::uuid,'guidelines','shipping','Ships in two days.','{"ref":"x"}',0.5,'model')$$,
  '23514',null,'the table itself refuses a guidelines finding on another topic');

-- Members read the findings of their own workspace only.
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
select is((select count(*)::integer from public.brand_findings where source='guidelines'),2,'staff read the findings');
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select is((select count(*)::integer from public.brand_findings where source='guidelines'),0,'another workspace reads none');

-- Removing a file queues a new read. A skipped read replaces nothing.
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select lives_ok($$select public.remove_guideline_file('00000000-0000-4000-8000-00000000a002')$$,'the owner removes a file');
reset role;
select is(pg_temp.reads('00000000-0000-4000-8000-000000000101','queued'),1,'a read is queued after the removal');
select is(pg_temp.current(),1,'the removed file''s findings go at once');
update public.job_runs set available_at=now()-interval '1 hour'
  where tenant_id='00000000-0000-4000-8000-000000000101' and kind='brand.read_guidelines' and status='queued';
set local role service_role;
select pg_temp.as_worker();
select set_config('test.job',(select id::text from public.claim_guidelines_reading()),true);
reset role;
select set_config('test.lease',(select lease_token::text from public.job_runs where id=current_setting('test.job')::uuid),true);
set local role service_role;
select pg_temp.as_worker();
select throws_ok($$select pg_temp.record('[]','["00000000-0000-4000-8000-00000000a002"]','{"state":"ready"}')$$,
  'PT409',null,'a removed file is no longer this read''s');
select is(pg_temp.record('[]','[]','{"state":"skipped","reason":"no_model"}'),
  '{"findings":0,"replaced":false}'::jsonb,'a skipped read is recorded');
reset role;
select is(pg_temp.current(),1,'and replaces nothing');
select is((select checkpoint->>'reason' from public.job_runs where id=current_setting('test.job')::uuid),'no_model',
  'its reason is kept on the job');

-- With no file left, the read replaces the findings with nothing.
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select lives_ok($$select public.remove_guideline_file('00000000-0000-4000-8000-00000000a001')$$,'the owner removes the last file');
reset role;
update public.job_runs set available_at=now()-interval '1 hour'
  where tenant_id='00000000-0000-4000-8000-000000000101' and kind='brand.read_guidelines' and status='queued';
set local role service_role;
select pg_temp.as_worker();
select set_config('test.job',(select id::text from public.claim_guidelines_reading()),true);
reset role;
select set_config('test.lease',(select lease_token::text from public.job_runs where id=current_setting('test.job')::uuid),true);
set local role service_role;
select pg_temp.as_worker();
select is(pg_temp.record('[]','[]','{"state":"none"}'),'{"findings":0,"replaced":true}'::jsonb,'a read of no files is recorded');
select is(public.guidelines_readings_waiting(),1,'only the other workspace''s read still waits');
reset role;
select is(pg_temp.current(),0,'and the findings are gone');

select * from finish();
rollback;
