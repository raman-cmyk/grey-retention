begin;
select no_plan();

-- BDI-002: example emails. Tenant 101: owner ...001, admin ...006, staff ...005.
-- Tenant 102: owner ...004. Synthetic seed only; the history below is made up.

-- A stored history for each workspace: 101 sent two emails, 102 one.
insert into public.job_runs(tenant_id,kind,idempotency_key,input,created_by)
  values ('00000000-0000-4000-8000-000000000101','brand.read_history','examples-101','{"mode":"fixture"}',
          '00000000-0000-4000-8000-000000000001'),
         ('00000000-0000-4000-8000-000000000102','brand.read_history','examples-102','{"mode":"fixture"}',
          '00000000-0000-4000-8000-000000000004');
insert into public.klaviyo_history(tenant_id,run_id,state,snapshot,live)
  select j.tenant_id, j.id, 'ready', jsonb_build_object('sent', case
      when j.tenant_id = '00000000-0000-4000-8000-000000000101' then jsonb_build_array(
        jsonb_build_object('id','MSG101A','subject','The candle we almost did not make','sentAt','2026-11-02T15:00:00.000Z'),
        jsonb_build_object('id','MSG101B','subject','LAST CHANCE!!! 40% OFF EVERYTHING','sentAt','2026-11-20T15:00:00.000Z'))
      else jsonb_build_array(jsonb_build_object('id','MSG102A','subject','Our winter shirts','sentAt','2026-11-05T15:00:00.000Z'))
    end), false
  from public.job_runs j where j.idempotency_key in ('examples-101','examples-102')
  on conflict (tenant_id) do update set run_id = excluded.run_id, state = 'ready', snapshot = excluded.snapshot;

create function pg_temp.as_user(sub text) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',sub,'role','authenticated')::text,true)
$$;

-- The owner marks a liked email; its subject and send time come from the history.
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
set local role authenticated;
select set_config('test.like',public.mark_email_example('00000000-0000-4000-8000-000000000101','MSG101A','like','Sounds like me: short and personal')::text,true);
select is((select subject from public.brand_email_examples where id = current_setting('test.like')::uuid),
  'The candle we almost did not make','the subject is copied from the history');
select is((select sent_at from public.brand_email_examples where id = current_setting('test.like')::uuid),
  '2026-11-02T15:00:00Z'::timestamptz,'and its send time');

-- A "never" needs a reason; then it is kept with it.
select throws_ok($$select public.mark_email_example('00000000-0000-4000-8000-000000000101','MSG101B','never','  ')$$,
  '23514',null,'a never without a reason is refused');
select lives_ok($$select public.mark_email_example('00000000-0000-4000-8000-000000000101','MSG101B','never','Too loud, we never shout')$$,
  'a never with a reason');
select is((select count(*) from public.brand_email_examples),2::bigint,'two examples');

-- Marking again changes the verdict, never adds a second row.
select is(public.mark_email_example('00000000-0000-4000-8000-000000000101','MSG101A','never','Too long after all'),
  current_setting('test.like')::uuid,'the same email keeps its row');
select is((select verdict||': '||reason from public.brand_email_examples where id = current_setting('test.like')::uuid),
  'never: Too long after all','with the new verdict and reason');

-- Only emails in the workspace's own history, and only valid input.
select throws_ok($$select public.mark_email_example('00000000-0000-4000-8000-000000000101','MSG102A','like','')$$,
  '23514',null,'another workspace''s email is unknown here');
select throws_ok($$select public.mark_email_example('00000000-0000-4000-8000-000000000101','NOPE','like','')$$,
  '23514',null,'an email not in the history is refused');
select throws_ok($$select public.mark_email_example('00000000-0000-4000-8000-000000000101','bad id','like','')$$,
  '23514',null,'a malformed id is refused');
select throws_ok($$select public.mark_email_example('00000000-0000-4000-8000-000000000101','MSG101A','love','')$$,
  '23514',null,'only like or never');
select throws_ok($$select public.mark_email_example('00000000-0000-4000-8000-000000000101','MSG101A','like',repeat('a',501))$$,
  '23514',null,'a reason of at most 500 characters');

-- No direct writes, even for the owner.
select throws_ok($$insert into public.brand_email_examples(tenant_id,source,ref,verdict) values('00000000-0000-4000-8000-000000000101','klaviyo','X1','like')$$,
  '42501',null,'no direct insert');
select throws_ok($$update public.brand_email_examples set reason='changed'$$,'42501',null,'no direct update');
select throws_ok($$delete from public.brand_email_examples$$,'42501',null,'no direct delete');

-- An admin may mark too.
select pg_temp.as_user('00000000-0000-4000-8000-000000000006');
select lives_ok($$select public.mark_email_example('00000000-0000-4000-8000-000000000101','MSG101A','like','')$$,
  'an admin marks an email (a like needs no reason)');

-- Staff read but cannot change.
select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
select is((select count(*) from public.brand_email_examples),2::bigint,'staff read the examples');
select throws_ok($$select public.mark_email_example('00000000-0000-4000-8000-000000000101','MSG101A','never','No')$$,
  '42501',null,'staff cannot mark');
select throws_ok($$select public.remove_email_example(current_setting('test.like')::uuid)$$,
  '42501',null,'staff cannot remove');

-- Another workspace's owner sees none of them and cannot touch them.
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select is((select count(*) from public.brand_email_examples),0::bigint,'another workspace reads nothing');
select throws_ok($$select public.mark_email_example('00000000-0000-4000-8000-000000000101','MSG101A','like','')$$,
  '42501',null,'nor marks in it');
select throws_ok($$select public.remove_email_example(current_setting('test.like')::uuid)$$,
  '42501',null,'nor removes from it');

-- The owner removes one; an id that is gone is refused.
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select lives_ok($$select public.remove_email_example(current_setting('test.like')::uuid)$$,'the owner removes an example');
select is((select count(*) from public.brand_email_examples),1::bigint,'one left');
select throws_ok($$select public.remove_email_example(current_setting('test.like')::uuid)$$,
  '42501',null,'a removed example is gone');

-- At most 60 a workspace: a kept example still changes, a 61st is refused.
reset role;
insert into public.brand_email_examples(tenant_id,source,ref,verdict)
  select '00000000-0000-4000-8000-000000000101','klaviyo','Bulk'||n,'like' from generate_series(1,59) n;
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select lives_ok($$select public.mark_email_example('00000000-0000-4000-8000-000000000101','MSG101B','never','Still   too loud')$$,
  'at 60, a kept example can still change');
select is((select reason from public.brand_email_examples where ref = 'MSG101B'),'Still too loud',
  'the reason is kept on one line');
select throws_ok($$select public.mark_email_example('00000000-0000-4000-8000-000000000101','MSG101A','like','')$$,
  'PT409',null,'a 61st example is refused');

-- Anonymous callers and the worker have no way to write.
reset role;
select ok(not has_function_privilege('anon','public.mark_email_example(uuid,text,text,text)','execute')
  and not has_function_privilege('anon','public.remove_email_example(uuid)','execute')
  and not has_function_privilege('service_role','public.mark_email_example(uuid,text,text,text)','execute')
  and not has_function_privilege('service_role','public.remove_email_example(uuid)','execute'),
  'only signed-in people call the commands');
select ok(not has_table_privilege('anon','public.brand_email_examples','select'),'anon cannot read');
select ok(not bool_or(has_table_privilege(r,'public.brand_email_examples',p)),'nobody writes directly')
  from unnest(array['anon','authenticated','service_role']) r, unnest(array['insert','update','delete','truncate']) p;
select ok(has_table_privilege('service_role','public.brand_email_examples','select'),'the worker reads them');
select ok((select relrowsecurity from pg_class where oid = 'public.brand_email_examples'::regclass),'RLS is on');

select * from finish();
rollback;
