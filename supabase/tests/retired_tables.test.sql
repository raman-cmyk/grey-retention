-- Cleanup F: the tables of the retired designer, design studio, render and
-- sample-data features stay (D3), but the code that wrote them and its tests
-- are gone. This keeps their privacy rules covered: only the workspace reads
-- its rows, revenue and learning only for owner and admin, and nobody writes
-- through the API. It also covers the two reporting finishers the live
-- worker still runs (`features/reporting/worker.ts`).
begin;
select plan(48);

-- 1. Row security is on, there is one read rule and no write rule.
select ok((select bool_and(relrowsecurity) from pg_class where relnamespace='public'::regnamespace and relname in
  ('campaign_results','learned_rules','delivery_packages','designer_submissions','email_renders','section_renders','design_renders','optimizer_profiles','own_templates')),
  'row security is on for every retired table');
select is((select count(*) from pg_policies where schemaname='public' and cmd<>'SELECT' and tablename in
  ('campaign_results','learned_rules','delivery_packages','designer_submissions','email_renders','section_renders','design_renders','optimizer_profiles','own_templates')),
  0::bigint,'no retired table has a write rule');
select is((select count(*) from pg_policies where schemaname='public' and cmd='SELECT' and tablename in
  ('campaign_results','learned_rules','delivery_packages','designer_submissions','email_renders','section_renders','design_renders','optimizer_profiles','own_templates')),
  9::bigint,'each retired table has exactly one read rule');
select ok((select bool_and(qual like '%is_active_member(tenant_id, ARRAY[''owner''::tenant_role, ''admin''::tenant_role])%') from pg_policies
  where schemaname='public' and tablename in ('campaign_results','learned_rules','optimizer_profiles')),
  'revenue, learning and customer tables are read by owner and admin only');
select ok((select bool_and(qual like '%is_active_member(tenant_id)%') from pg_policies
  where schemaname='public' and tablename in ('delivery_packages','designer_submissions','email_renders','section_renders','design_renders','own_templates')),
  'the other retired tables are read by members of the workspace');

-- 2. Real rows in workspace 101 (owner 1, staff 5, admin 6); 4 owns 102; 3 is in neither.
insert into public.learned_rules(tenant_id,kind,preferred_group,comparison_key,evidence,evidence_hash,summary)
  values('00000000-0000-4000-8000-000000000101','subject_length','short','{}','{}','retired-test','Synthetic rule');
insert into public.optimizer_profiles(tenant_id,external_id,email,consent)
  values('00000000-0000-4000-8000-000000000101','retired-test','retired-test@fixture.example','subscribed');
insert into public.delivery_packages(tenant_id,campaign_id,revision,snapshot,created_by)
  values('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000601',99,'{}','00000000-0000-4000-8000-000000000001');
insert into public.design_renders(tenant_id,campaign_id,revision,copy_revision,strips,input_revisions,source,created_by)
  values('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000601',99,1,'[]','{}','fixture_structure','00000000-0000-4000-8000-000000000001');

create function pg_temp.seen(who text) returns table(tbl text,n bigint) language plpgsql as $$
begin
  perform set_config('request.jwt.claims',jsonb_build_object('sub',who,'role','authenticated')::text,true);
  set local role authenticated;
  return query
    select 'learned_rules',count(*) from public.learned_rules
    union all select 'optimizer_profiles',count(*) from public.optimizer_profiles
    union all select 'delivery_packages',count(*) from public.delivery_packages
    union all select 'design_renders',count(*) from public.design_renders;
  reset role;
end $$;
grant execute on function pg_temp.seen(text) to authenticated;

create temp table seen_by(who text,tbl text,n bigint);
insert into seen_by select 'owner',* from pg_temp.seen('00000000-0000-4000-8000-000000000001');
insert into seen_by select 'admin',* from pg_temp.seen('00000000-0000-4000-8000-000000000006');
insert into seen_by select 'staff',* from pg_temp.seen('00000000-0000-4000-8000-000000000005');
insert into seen_by select 'foreign owner',* from pg_temp.seen('00000000-0000-4000-8000-000000000004');
insert into seen_by select 'outsider',* from pg_temp.seen('00000000-0000-4000-8000-000000000003');

select is((select n from seen_by where who='owner' and tbl=t),1::bigint,'owner reads '||t) from unnest(array['learned_rules','optimizer_profiles','delivery_packages','design_renders']) t;
select is((select n from seen_by where who='admin' and tbl=t),1::bigint,'admin reads '||t) from unnest(array['learned_rules','optimizer_profiles','delivery_packages','design_renders']) t;
select is((select n from seen_by where who='staff' and tbl=t),0::bigint,'staff cannot read '||t) from unnest(array['learned_rules','optimizer_profiles']) t;
select is((select n from seen_by where who='staff' and tbl=t),1::bigint,'staff reads '||t) from unnest(array['delivery_packages','design_renders']) t;
select is((select n from seen_by where who='foreign owner' and tbl=t),0::bigint,'another workspace cannot read '||t) from unnest(array['learned_rules','optimizer_profiles','delivery_packages','design_renders']) t;
select is((select n from seen_by where who='outsider' and tbl=t),0::bigint,'a non-member cannot read '||t) from unnest(array['learned_rules','optimizer_profiles','delivery_packages','design_renders']) t;

-- Writes through the API change nothing: there is no write rule.
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
set local role authenticated;
select throws_ok($$insert into public.learned_rules(tenant_id,kind,preferred_group,comparison_key,evidence,evidence_hash,summary) values('00000000-0000-4000-8000-000000000101','subject_length','short','{}','{}','owner-write','x')$$,'42501',null,'the owner cannot add a learned rule through the API');
select lives_ok($$update public.delivery_packages set revision=100 where revision=99$$,'an update through the API runs');
select lives_ok($$delete from public.design_renders where revision=99$$,'a delete through the API runs');
reset role;
select is((select revision from public.delivery_packages where revision in (99,100)),99,'but changes no package');
select is((select count(*) from public.design_renders where revision=99),1::bigint,'and deletes no render');

-- 3. The reporting finishers the live worker runs.
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
select lives_ok($$select public.enqueue_daily_result_digest('00000000-0000-4000-8000-000000000101')$$,'daily digest is queued');
select lives_ok($$select public.enqueue_daily_result_digest('00000000-0000-4000-8000-000000000101')$$,'queuing it twice is harmless');
reset role;
select is((select count(*) from public.job_runs where tenant_id='00000000-0000-4000-8000-000000000101' and kind='reports.digest'),1::bigint,'one digest job per day');
set local role service_role;
create temp table leased as select * from public.claim_job('00000000-0000-4000-8000-000000000101');
select is((select kind from leased),'reports.digest','the worker leases the digest job');
select throws_ok($$select public.finish_result_digest((select id from leased),gen_random_uuid())$$,'PT409',null,'a wrong lease cannot finish the digest');
select throws_ok($$select public.finish_learning_job((select id from leased),(select lease_token from leased))$$,'23514',null,'the learning finisher refuses a digest job');
select lives_ok($$select public.finish_result_digest((select id from leased),(select lease_token from leased))$$,'the digest finishes with its lease');
select throws_ok($$select public.finish_result_digest((select id from leased),(select lease_token from leased))$$,'PT409',null,'a finished digest cannot finish again');
reset role;
select is((select status from public.job_runs where id=(select id from leased)),'succeeded','the digest job succeeded');
select is((select count(*) from public.result_digests where tenant_id='00000000-0000-4000-8000-000000000101'),1::bigint,'one digest is stored');

select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
set local role authenticated;
select lives_ok($$select public.enqueue_learning('00000000-0000-4000-8000-000000000101')$$,'the owner queues learning');
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000005","role":"authenticated"}',true);
select throws_ok($$select public.enqueue_learning('00000000-0000-4000-8000-000000000101')$$,'42501',null,'staff cannot queue learning');
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
create temp table leased_learning as select * from public.claim_job('00000000-0000-4000-8000-000000000101');
select is((select kind from leased_learning),'learning.synthesize','the worker leases the learning job');
select throws_ok($$select public.finish_result_digest((select id from leased_learning),(select lease_token from leased_learning))$$,'23514',null,'the digest finisher refuses a learning job');
select lives_ok($$select public.finish_learning_job((select id from leased_learning),(select lease_token from leased_learning))$$,'learning finishes with its lease');
reset role;
select is((select status from public.learning_runs where job_id=(select id from leased_learning)),'insufficient','too little evidence is recorded as insufficient');
select is((select count(*) from public.learned_rules where tenant_id='00000000-0000-4000-8000-000000000101'),1::bigint,'no rule is learned from no evidence');
select is((select status from public.job_runs where id=(select id from leased_learning)),'succeeded','the learning job succeeded');

select * from finish();
rollback;
