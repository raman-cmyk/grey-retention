begin;
select plan(37);

-- ADM-PLANS. Super admin ...02 (seed); ...b3 is a plain platform admin;
-- owner ...01 owns the demo store ...101.
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-4000-8000-0000000000b3', 'plans-admin@grey-retention.test', now(), '{}');
insert into public.platform_admins (profile_id, role) values ('00000000-0000-4000-8000-0000000000b3', 'admin');

-- The hint a statement fails with (the app reads hints, not words).
create function pg_temp.hint_of(statement text) returns text language plpgsql as $$
declare h text;
begin
  execute statement;
  return 'no error';
exception when others then
  get stacked diagnostics h = pg_exception_hint;
  return h;
end $$;
-- The demo store's active cycle, as the admin page shows it.
create function pg_temp.demo_cycle() returns uuid language sql as $$
  select (s->>'cycleId')::uuid from jsonb_array_elements(public.admin_plans()->'stores') s
  where s->>'storeId' = '00000000-0000-4000-8000-000000000101';
$$;
grant execute on all functions in schema pg_temp to authenticated;

select ok(not bool_or(has_function_privilege(r, f, 'execute')), 'anon and service_role cannot run the plan commands')
  from unnest(array['anon', 'service_role']) r,
    unnest(array['public.admin_plans()',
      'public.admin_save_plan(uuid,integer,text,integer,integer,bigint,bigint,integer,integer,text,boolean)',
      'public.admin_set_store_plan(uuid,uuid,text,integer,text,uuid)',
      'public.admin_set_store_billing(uuid,text,integer,text)']) f;
select ok(not bool_or(has_table_privilege(r, 'public.store_billing', p)), 'no browser access to billing')
  from unnest(array['anon', 'authenticated']) r, unnest(array['select', 'insert', 'update', 'delete']) p;

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
select throws_ok($$select public.admin_plans()$$, '42501', null, 'an owner cannot read plans');
select throws_ok($$select public.admin_save_plan(null, null, 'Growth', 9900, 30, 5000000, 500000, 20, 14, null, true)$$,
  '42501', null, 'an owner cannot make plans');
select throws_ok($$select public.admin_set_store_billing('00000000-0000-4000-8000-000000000101', 'free', null, null)$$,
  '42501', null, 'an owner cannot change billing');

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000b3', true);
select is((public.admin_plans()->>'super')::boolean, false, 'a plain admin reads plans');
select throws_ok($$select public.admin_save_plan(null, null, 'Growth', 9900, 30, 5000000, 500000, 20, 14, null, true)$$,
  '42501', null, 'a plain admin cannot make plans');
select throws_ok($$select public.admin_set_store_plan('00000000-0000-4000-8000-000000000101',
  (select id from public.packages limit 1), 'free', null, null, null)$$, '42501', null, 'or put a store on one');
select throws_ok($$select public.admin_set_store_billing('00000000-0000-4000-8000-000000000101', 'free', null, null)$$,
  '42501', null, 'or change billing');

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', true);
select throws_ok($$select public.admin_save_plan(null, null, 'X', 9900, 30, 5000000, 500000, 20, 14, null, true)$$,
  '23514', null, 'a one-letter name is refused');
select throws_ok($$select public.admin_save_plan(null, null, 'Growth', 9900, 30, 5000000, 6000000, 20, 14, null, true)$$,
  '23514', null, 'a daily cap above the budget is refused');
select throws_ok($$select public.admin_save_plan(null, null, 'Growth', 9900, 30, 5000001, 500000, 20, 14, null, true)$$,
  '23514', null, 'a budget in part cents is refused');
create temp table ids (name text primary key, id uuid);
grant all on ids to authenticated;
insert into ids select 'growth', public.admin_save_plan(null, null, ' Growth ', 9900, 30, 5000000, 500000, 2, 14,
  'Two emails a cycle', true);
insert into ids select 'old', public.admin_save_plan(null, null, 'Old', 100, 30, 5000000, 500000, null, 0, null, false);
insert into ids select 'default', id from public.packages where is_default;
select is((select name from public.packages where id = (select id from ids where name = 'growth')), 'Growth',
  'the plan is saved, trimmed');
select throws_ok($$select public.admin_save_plan(null, null, 'growth', 100, 30, 5000000, 500000, null, 0, null, true)$$,
  'PT409', 'Plan name taken', 'plan names are unique, any case');
select throws_ok($$select public.admin_save_plan((select id from ids where name = 'growth'), 7, 'Growth', 9900, 30,
  5000000, 500000, 2, 14, null, true)$$, 'PT409', 'Plan changed elsewhere', 'an old page cannot overwrite a plan');
select throws_ok($$select public.admin_save_plan((select id from ids where name = 'default'), 1, 'Basic', 0, 30,
  20000000, 2000000, null, 0, null, false)$$, 'PT409', 'The default plan stays offered', 'the default plan cannot be retired');
select lives_ok($$select public.admin_save_plan((select id from ids where name = 'default'), 1, 'Basic', 0, 30,
  20000000, 2000000, null, 0, 'For stores without a plan', true)$$, 'but it can be renamed');
select is((select revision from public.packages where id = (select id from ids where name = 'default')), 2,
  'a change raises the revision');

-- Put the demo store on Growth, in a trial of the plan's own length.
select throws_ok($$select public.admin_set_store_plan('00000000-0000-4000-8000-000000000101',
  (select id from ids where name = 'growth'), 'trial', null, null, gen_random_uuid())$$,
  'PT409', 'Plan changed elsewhere', 'a page showing another cycle is refused');
select throws_ok($$select public.admin_set_store_plan('00000000-0000-4000-8000-000000000101',
  (select id from ids where name = 'old'), 'paying', null, null, pg_temp.demo_cycle())$$,
  'PT409', 'Plan unavailable', 'a retired plan is not offered');
select lives_ok($$select public.admin_set_store_plan('00000000-0000-4000-8000-000000000101',
  (select id from ids where name = 'growth'), 'trial', null, 'Pilot', pg_temp.demo_cycle())$$,
  'the super admin puts a store on a plan, in a trial');
select is((select (s->>'emailsLimit')::int from jsonb_array_elements(public.admin_plans()->'stores') s
  where s->>'storeId' = '00000000-0000-4000-8000-000000000101'), 2, 'the store gets its email limit');
select throws_ok($$select public.admin_set_store_plan('00000000-0000-4000-8000-000000000101',
  (select id from ids where name = 'growth'), 'paying', null, null, pg_temp.demo_cycle())$$,
  'PT409', 'Already on this plan', 'putting a store on its own plan again is refused');

reset role;
select ok((select status = 'trial' and trial_ends_at between now() + interval '13 days 23 hours' and now() + interval '14 days 1 hour'
  from public.store_billing where tenant_id = '00000000-0000-4000-8000-000000000101'),
  'the trial runs the plan''s 14 days');

-- The limits, at the email builds table.
insert into public.strategy_runs (id, tenant_id, start_on, state, pulse, offer_pick, plan, created_by)
  select r, '00000000-0000-4000-8000-000000000101', current_date, 'planned', '{"offers":[]}', '{"mode":"auto"}',
    '{"slots":[]}', '00000000-0000-4000-8000-000000000001'
  from unnest(array['00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000e2']::uuid[]) r;
create function pg_temp.add_build(run text, slot int) returns text language sql as $$
  select pg_temp.hint_of(format('insert into public.email_builds (tenant_id, run_id, slot, push_key, created_by) values
    (%L, %L, %s, gen_random_uuid(), %L)', '00000000-0000-4000-8000-000000000101', run, slot,
    '00000000-0000-4000-8000-000000000001'));
$$;
select pg_temp.add_build('00000000-0000-4000-8000-0000000000e1', 0);
select pg_temp.add_build('00000000-0000-4000-8000-0000000000e1', 1);
select is(pg_temp.add_build('00000000-0000-4000-8000-0000000000e1', 2), 'plan_email_limit',
  'a third email this cycle is refused, with its hint');
update public.email_builds set state = 'failed' where tenant_id = '00000000-0000-4000-8000-000000000101' and slot = 1;
select is(pg_temp.add_build('00000000-0000-4000-8000-0000000000e1', 2), 'plan_email_limit',
  'a failed try still used its place');
select is(pg_temp.add_build('00000000-0000-4000-8000-0000000000e1', 1), 'no error',
  'trying that email again is not a new email');
-- (Everything here happens at one moment, so the old builds move back.)
update public.email_builds set created_at = now() - interval '2 days'
  where tenant_id = '00000000-0000-4000-8000-000000000101';
update public.package_cycles set ends_at = now() - interval '1 minute'
  where tenant_id = '00000000-0000-4000-8000-000000000101' and state = 'active';
select is(pg_temp.add_build('00000000-0000-4000-8000-0000000000e1', 2), 'no error',
  'an ended cycle renews, and its emails start again');
select is((select snapshot->>'name' from public.package_cycles
  where tenant_id = '00000000-0000-4000-8000-000000000101' and state = 'active'), 'Growth',
  'on the store''s own plan');
update public.store_billing set trial_ends_at = now() - interval '1 minute' where tenant_id = '00000000-0000-4000-8000-000000000101';
select is(pg_temp.add_build('00000000-0000-4000-8000-0000000000e2', 0), 'plan_trial_ended', 'an ended trial stops new emails');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', true);
select lives_ok($$select public.admin_set_store_billing('00000000-0000-4000-8000-000000000101', 'cancelled', null, 'Card failed')$$,
  'the super admin cancels the store''s plan');
reset role;
select is(pg_temp.add_build('00000000-0000-4000-8000-0000000000e2', 0), 'plan_cancelled', 'a cancelled plan stops new emails');

-- Changing plans waits for running AI work.
update public.package_cycles set reserved_micro = 1000
  where tenant_id = '00000000-0000-4000-8000-000000000101' and state = 'active';
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', true);
select throws_ok($$select public.admin_set_store_plan('00000000-0000-4000-8000-000000000101',
  (select id from ids where name = 'default'), 'paying', null, null, pg_temp.demo_cycle())$$,
  'PT409', 'AI work running', 'a plan change waits for running AI work');
select lives_ok($$select public.admin_save_plan((select id from ids where name = 'growth'), 1, 'Growth', 9900, 30,
  5000000, 500000, 2, 14, null, false)$$, 'the super admin retires Growth');
reset role;

-- A retired plan stays with its stores; a store without a plan gets the default.
update public.package_cycles set ends_at = now() - interval '1 minute', reserved_micro = 0
  where tenant_id = '00000000-0000-4000-8000-000000000101' and state = 'active';
select is((private.ensure_package_cycle('00000000-0000-4000-8000-000000000101')).snapshot->>'name', 'Growth',
  'a store keeps a retired plan when its cycle renews');
update public.package_cycles set state = 'closed' where tenant_id = '00000000-0000-4000-8000-000000000102';
select is((private.ensure_package_cycle('00000000-0000-4000-8000-000000000102')).snapshot->>'name', 'Basic',
  'a store without a plan gets the default plan, found by its flag');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', true);
select is((select string_agg(e->>'action', ',' order by (e->>'id')::bigint)
  from jsonb_array_elements(public.admin_audit_log()) e
  where e->>'action' in ('plan_created', 'plan_changed', 'store_plan_set', 'billing_set')),
  'plan_created,plan_created,plan_changed,store_plan_set,billing_set,plan_changed', 'every change is in the admin log');

select * from finish();
rollback;
