begin;
select no_plan();

-- CREDITS-002. Owner ...01 owns store ...101; ...02 is a super admin;
-- ...05 is staff of ...101; owner ...04 owns store ...102.
create function pg_temp.act(who text) returns void language sql as $$
  select set_config('request.jwt.claims', case when who = 'service' then '{"role":"service_role"}'
    else jsonb_build_object('sub', '00000000-0000-4000-8000-0000000000' || who, 'role', 'authenticated')::text end, true);
$$;
-- One AI call of store ...101 at its real cost, named the way the app does.
create function pg_temp.call(name text, actual bigint) returns uuid language plpgsql as $$
declare r uuid;
begin
  r := public.reserve_ai_usage('00000000-0000-4000-8000-000000000101', 'ai:copy:' || name || ':' || gen_random_uuid(), 'copy', greatest(actual, 1));
  perform public.settle_ai_usage_report('00000000-0000-4000-8000-000000000101', r, actual, jsonb_build_object('version', 1,
    'agent', 'copywriter', 'provider', 'gemini', 'model', 'fixture', 'billing', case when actual = 0 then 'none' else 'usage' end,
    'outcome', 'ok', 'inputTokens', 1, 'outputTokens', 1, 'reportedCostMicro', actual));
  return r;
end $$;
create function pg_temp.usage() returns jsonb language sql as $$
  select public.credit_usage('00000000-0000-4000-8000-000000000101');
$$;

-- Who may read it.
select ok(not has_function_privilege(r, f, 'execute'), format('%s cannot run %s', r, f))
  from (values ('anon', 'public.credit_usage(uuid)'), ('service_role', 'public.credit_usage(uuid)'),
    ('anon', 'public.admin_credit_costs(integer)'), ('service_role', 'public.admin_credit_costs(integer)'),
    ('anon', 'private.credit_calls(uuid,timestamptz)'), ('authenticated', 'private.credit_calls(uuid,timestamptz)'),
    ('service_role', 'private.credit_calls(uuid,timestamptz)')) k(r, f);
select pg_temp.act('05');
set local role authenticated;
select throws_ok('select pg_temp.usage()', '42501', null, 'staff do not read what used the credits');
select throws_ok('select public.admin_credit_costs()', '42501', null, 'or the real costs');
reset role;
select pg_temp.act('01');
set local role authenticated;
select throws_ok($$select public.credit_usage('00000000-0000-4000-8000-000000000102')$$, '42501', null, 'an owner does not read another store');
select throws_ok('select public.admin_credit_costs()', '42501', null, 'an owner does not read the real costs');
reset role;

-- A store that used nothing.
update public.package_cycles set state = 'closed' where tenant_id = '00000000-0000-4000-8000-000000000101';
delete from private.reference_design_usage where tenant_id = '00000000-0000-4000-8000-000000000101';
update public.usage_reservations set created_at = now() - interval '200 days' where tenant_id = '00000000-0000-4000-8000-000000000101';
select pg_temp.act('01');
select is(pg_temp.usage(), '{"jobs":[],"usual":{}}'::jsonb, 'nothing used is an empty list and no usual use');

-- A plan with emails, and background work.
insert into public.strategy_runs (id, tenant_id, start_on, state, pulse, offer_pick, plan, created_by) values
  ('00000000-0000-4000-8000-00000000e901', '00000000-0000-4000-8000-000000000101', '2099-01-01', 'planned', '{"offers":[]}', '{"mode":"auto"}',
   '{"slots":[{"date":"2099-01-02","time":"10:00","emailType":"launch"},{"date":"2099-01-03","time":"10:00","emailType":"launch"},{"date":"2099-01-04","time":"10:00","emailType":"launch"},{"date":"2099-01-05","time":"10:00","emailType":"launch"}]}',
   '00000000-0000-4000-8000-000000000001');
insert into public.email_builds (id, tenant_id, run_id, slot, push_key, state, step, email, klaviyo_campaign_id, created_by, created_at)
  select ('00000000-0000-4000-8000-00000000b90' || i)::uuid, '00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-00000000e901',
    greatest(i - 1, 0), ('00000000-0000-4000-8000-00000000c90' || greatest(i, 1))::uuid, case i when 0 then 'failed' else 'drafted' end,
    case i when 0 then 'copy' else 'push' end, case when i > 0 then jsonb_build_object('subject', 'Email ' || i) end,
    case when i > 0 then 'c' || i end, '00000000-0000-4000-8000-000000000001', now() - make_interval(mins => 10 - i)
  from generate_series(0, 2) i;
update public.package_cycles set daily_micro = allocation_micro where tenant_id = '00000000-0000-4000-8000-000000000101';
select pg_temp.act('service');
-- Email 1 failed once (build 0, the same push key), then worked.
select pg_temp.call('copywriter:email-build:00000000-0000-4000-8000-00000000b900', 100000);
select pg_temp.call('copywriter:email-build:00000000-0000-4000-8000-00000000b901:retry', 200000);
select pg_temp.call('designer-a:email-build:00000000-0000-4000-8000-00000000b902', 500000);
select pg_temp.call('planner:strategy:00000000-0000-4000-8000-00000000e901:plan_queued', 400000);
select pg_temp.call('historian:past-emails', 50000);
select pg_temp.call('popup-photo-check:popup:photo-check', 25000);
select pg_temp.call('copywriter:email-build:00000000-0000-4000-8000-00000000b999', 10000);
select pg_temp.call('copywriter:email-build:00000000-0000-4000-8000-00000000b902', 0);
select pg_temp.act('01');
set local role authenticated;
select is((select jsonb_object_agg(coalesce(j->>'name', j->>'startsOn', j->>'kind'), (j->>'micro')::bigint) from jsonb_array_elements(pg_temp.usage()->'jobs') j),
  '{"Email 1":600000,"Email 2":1000000,"2099-01-01":800000,"other":170000}'::jsonb,
  'each job shows the credits its AI used, tries of one email together');
select is((select sum((j->>'micro')::bigint)::bigint from jsonb_array_elements(pg_temp.usage()->'jobs') j),
  (public.credit_summary('00000000-0000-4000-8000-000000000101')->>'usedMicro')::bigint, 'the list adds up to what was used');
select is((select string_agg(distinct k, ' ' order by k) from jsonb_array_elements(pg_temp.usage()->'jobs') j, jsonb_object_keys(j) k),
  'at kind micro name ref startsOn', 'and never holds the real cost or the rate');
select is(pg_temp.usage()->'usual', '{}'::jsonb, 'two finished emails are too few to say what is usual');
reset role;

-- The third finished email makes a usual use: the middle one.
insert into public.email_builds (id, tenant_id, run_id, slot, push_key, state, step, email, klaviyo_campaign_id, created_by) values
  ('00000000-0000-4000-8000-00000000b903', '00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-00000000e901', 2,
   '00000000-0000-4000-8000-00000000c903', 'drafted', 'push', '{"subject":"Email 3"}', 'c3', '00000000-0000-4000-8000-000000000001');
select pg_temp.act('service');
select pg_temp.call('copywriter:email-build:00000000-0000-4000-8000-00000000b903', 350000);
select pg_temp.act('01');
select is(pg_temp.usage()->'usual', '{"email":700000}'::jsonb, 'three finished emails give the usual use');

-- An email designed from a reference: every step names it, also the
-- backgrounds its owner's own Claude asked for.
insert into public.reference_campaigns (id, tenant_id, actor_id, request_key, reference_id, timezone, state, checkpoint) values
  ('00000000-0000-4000-8000-00000000f901', '00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000001',
   gen_random_uuid(), gen_random_uuid(), 'UTC', 'generating', '{"setup":{"title":"Winter layers"}}');
insert into public.client_design_jobs (id, tenant_id, campaign_id, type) values
  ('00000000-0000-4000-8000-00000000f902', '00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-00000000f901', 'steal');
select pg_temp.act('service');
select pg_temp.call('reference-email-replicator:replica:00000000-0000-4000-8000-00000000f901:1:0', 30000);
select pg_temp.call('visual-inspector:inspect:00000000-0000-4000-8000-00000000f901:1:0', 20000);
select pg_temp.call('copywriter:reference-copy:00000000-0000-4000-8000-00000000f901', 10000);
do $$ declare r uuid; begin
  r := public.reserve_ai_usage('00000000-0000-4000-8000-000000000101', 'ai:client-design:gemini-background:00000000-0000-4000-8000-00000000f902', 'design', 40000);
  perform public.settle_ai_usage('00000000-0000-4000-8000-000000000101', r, 40000);
end $$;
select pg_temp.act('01');
select is((select j->>'kind' || ' ' || (j->>'micro') from jsonb_array_elements(pg_temp.usage()->'jobs') j where j->>'name' = 'Winter layers'),
  'email 200000', 'a reference email collects all its steps under one line');

-- A design's name is private to who started it.
update public.reference_campaigns set actor_id = '00000000-0000-4000-8000-000000000005' where id = '00000000-0000-4000-8000-00000000f901';
select is((select coalesce(j->>'name', 'none') || ' ' || (j->>'micro') from jsonb_array_elements(pg_temp.usage()->'jobs') j
  where j->>'ref' = '00000000-0000-4000-8000-00000000f901'), 'none 200000', 'a teammate''s design shows its credits, not its name');

-- A popup, two chat answers, and a design step known only by its budget.
insert into public.popup_templates (id, slug, title) values ('00000000-0000-4000-8000-00000000f910', 'credit-usage-fixture', 'Fixture');
insert into public.popup_template_versions (template_id, version, source_html, schema, compiled, compiler_version)
  values ('00000000-0000-4000-8000-00000000f910', 1, '<p>x</p>', '{}', '{}', 1);
insert into public.brand_popups (id, tenant_id, template_id, template_version, name, content) values
  ('00000000-0000-4000-8000-00000000f911', '00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-00000000f910', 1, 'Welcome popup', '{}');
-- Only the turns matter here, not their conversation or messages.
set local session_replication_role = replica;
insert into public.gros_turns (id, tenant_id, conversation_id, actor_id, request_id, question, answer_id)
  select ('00000000-0000-4000-8000-00000000f92' || i)::uuid, '00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-00000000f920',
    '00000000-0000-4000-8000-000000000001', gen_random_uuid(), 'Fixture question', gen_random_uuid() from generate_series(1, 2) i;
set local session_replication_role = origin;
select pg_temp.act('service');
select pg_temp.call('popup-editor:popup:00000000-0000-4000-8000-00000000f911', 15000);
select pg_temp.call('popup-challenger:popup:00000000-0000-4000-8000-00000000f911:challenger', 5000);
select pg_temp.call('gros-assistant:turn:00000000-0000-4000-8000-00000000f921:1', 10000);
select pg_temp.call('gros-assistant:turn:00000000-0000-4000-8000-00000000f922:1', 10000);
insert into private.reference_design_usage (tenant_id, design_id, reservation_id)
  values ('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-00000000f901', pg_temp.call('designer:hashed-step', 25000));
select pg_temp.act('01');
select is((select string_agg(concat_ws(' ', j->>'kind', j->>'name', j->>'micro'), ', ' order by j->>'kind') from jsonb_array_elements(pg_temp.usage()->'jobs') j
  where j->>'kind' in ('popup', 'chat')), 'chat 40000, popup Welcome popup 40000', 'chats share one line; a popup has its own');
select is((select (j->>'micro')::bigint from jsonb_array_elements(pg_temp.usage()->'jobs') j where j->>'ref' = '00000000-0000-4000-8000-00000000f901'),
  250000::bigint, 'a design step without an id in its name is found by its budget');

-- Another store's work never shows, and its owner sees only their own.
insert into public.usage_reservations (tenant_id, cycle_id, operation_id, feature, estimate_micro, actual_micro, state, local_date, credit_free_micro)
  select tenant_id, cycle_id, 'ai:copy:copywriter:email-build:00000000-0000-4000-8000-00000000b901:' || gen_random_uuid(), 'copy', 9, 9, 'reconciled', current_date, 9
  from (select '00000000-0000-4000-8000-000000000102'::uuid as tenant_id,
    (private.ensure_package_cycle('00000000-0000-4000-8000-000000000102')).id as cycle_id) c;
select pg_temp.act('04');
select is((select string_agg((j->>'kind') || ' ' || (j->>'micro'), ', ') from jsonb_array_elements(public.credit_usage('00000000-0000-4000-8000-000000000102')->'jobs') j
  where j->>'micro' = '9'), 'other 9', 'an id of another store is only background work');
select pg_temp.act('01');
select is((select sum((j->>'micro')::bigint)::bigint from jsonb_array_elements(pg_temp.usage()->'jobs') j),
  (public.credit_summary('00000000-0000-4000-8000-000000000101')->>'usedMicro')::bigint, 'everything still adds up');
update public.tenant_memberships set role = 'admin' where profile_id = '00000000-0000-4000-8000-000000000005' and tenant_id = '00000000-0000-4000-8000-000000000101';
select pg_temp.act('05');
select lives_ok('select pg_temp.usage()', 'a manager reads it too');
select pg_temp.act('01');

-- A payment's notice counts credits.
select pg_temp.act('service');
do $$ declare k uuid; begin
  k := public.start_credit_purchase('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000001', 10000, 'fake', false);
  perform public.set_credit_purchase_session(k, 'cs_usage_test');
  perform public.complete_credit_purchase(k, 'cs_usage_test', 10000, 'usd', false, 'pi_usage_test');
end $$;
select ok(exists (select 1 from public.notifications where kind = 'credits' and tenant_id = '00000000-0000-4000-8000-000000000101'
  and message = '1,000 GROS credits were added. They stay until you use them.'), '$100 reads as 1,000 credits');
select pg_temp.act('01');

-- A new month starts an empty list, and the usual use stays.
update public.package_cycles set state = 'closed' where tenant_id = '00000000-0000-4000-8000-000000000101' and state = 'active';
select is(pg_temp.usage(), '{"jobs":[],"usual":{"email":700000}}'::jsonb, 'a new month lists only its own work');

-- Admins see the real cost beside the credits.
select pg_temp.act('02');
set local role authenticated;
select is((select concat_ws(' ', k->>'jobs', k->>'creditsMicro', k->>'costMicro') from jsonb_array_elements(public.admin_credit_costs(30)) k where k->>'kind' = 'plan'),
  '1 800000 400000', 'a plan took twice its real cost');
select ok((select (k->>'jobs')::int >= 3 from jsonb_array_elements(public.admin_credit_costs(30)) k where k->>'kind' = 'email'), 'emails are counted by email');
select throws_ok('select public.admin_credit_costs(0)', '23514', null, 'the days have limits');
reset role;

select * from finish();
rollback;
