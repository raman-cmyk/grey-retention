begin;
select no_plan();

-- GROS-CREDITS-001. Owner ...01 owns store ...101; ...02 is a super admin;
-- ...b3 is a plain platform admin; owner ...04 owns store ...102.
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-4000-8000-0000000000b3', 'credits-admin@grey-retention.test', now(), '{}');
insert into public.platform_admins (profile_id, role) values ('00000000-0000-4000-8000-0000000000b3', 'admin');

create function pg_temp.act(who text) returns void language sql as $$
  select set_config('request.jwt.claims', case when who = 'service' then '{"role":"service_role"}'
    else jsonb_build_object('sub', '00000000-0000-4000-8000-0000000000' || who, 'role', 'authenticated')::text end, true);
$$;
-- Settles a call at its real cost, the way the app reports it.
create function pg_temp.settle(r uuid, actual bigint) returns void language sql as $$
  select public.settle_ai_usage_report('00000000-0000-4000-8000-000000000101', r, actual, jsonb_build_object('version', 1,
    'agent', 'copywriter', 'provider', 'gemini', 'model', 'fixture', 'billing', case when actual = 0 then 'none' else 'usage' end,
    'outcome', 'ok', 'inputTokens', 1, 'outputTokens', 1, 'reportedCostMicro', actual));
$$;
-- One AI call: hold `estimate`, then settle at `actual` (null: never settled).
create function pg_temp.call(name text, estimate bigint, actual bigint default null) returns uuid language plpgsql as $$
declare r uuid;
begin
  r := public.reserve_ai_usage('00000000-0000-4000-8000-000000000101', 'ai:copy:' || name, 'copy', estimate);
  if actual is not null then perform pg_temp.settle(r, actual); end if;
  return r;
end $$;
create function pg_temp.state() returns text language sql as $$
  select concat_ws(' ', free_left, bought_left, coalesce(private.credit_stop('00000000-0000-4000-8000-000000000101'), 'ok'))
  from private.credit_state('00000000-0000-4000-8000-000000000101');
$$;
create function pg_temp.wallet() returns text language sql as $$
  select balance_micro || '/' || reserved_micro from public.credit_wallets where tenant_id = '00000000-0000-4000-8000-000000000101';
$$;

-- Who may do what.
select ok(not bool_or(has_table_privilege(r, 'public.' || t, p)), 'nobody reads or writes the credit tables directly')
  from unnest(array['anon', 'authenticated', 'service_role']) r,
    unnest(array['credit_settings', 'credit_wallets', 'credit_purchases', 'credit_entries']) t,
    unnest(array['select', 'insert', 'update', 'delete', 'truncate']) p;
select ok(bool_and(c.relrowsecurity), 'row security is on for every credit table') from pg_class c
  where c.relnamespace = 'public'::regnamespace and c.relname like 'credit\_%' and c.relkind = 'r';
select ok(not bool_or(has_function_privilege(r, f, 'execute')), 'browsers cannot add credits or buy without the server')
  from unnest(array['anon', 'authenticated']) r,
    unnest(array['public.start_credit_purchase(uuid,uuid,integer,text,boolean)',
      'public.set_credit_purchase_session(uuid,text)',
      'public.complete_credit_purchase(uuid,text,integer,text,boolean,text)']) f;
select ok(not bool_or(has_function_privilege(r, f, 'execute')), 'credit commands need a signed-in person')
  from unnest(array['anon', 'service_role']) r,
    unnest(array['public.credit_summary(uuid)', 'public.admin_set_credit_markup(integer,integer)',
      'public.admin_adjust_credits(uuid,bigint,text,integer)']) f;
select ok(not has_column_privilege('authenticated', 'public.usage_reservations', c, 'select'), 'store users cannot read ' || c)
  from unnest(array['estimate_micro', 'actual_micro', 'credit_percent']) c;
select ok(not has_column_privilege(r, 'public.' || c[1], c[2], 'select'), format('%s cannot read %s.%s', r, c[1], c[2]))
  from unnest(array['anon', 'authenticated']) r, (values (array['agent_runs', 'cost_micro']), (array['agent_runs', 'detail']),
    (array['ai_calls', 'cost_micro_usd']), (array['email_generations', 'cost_micro'])) k(c);
select ok(has_column_privilege('authenticated', 'public.email_generations', 'state', 'select')
  and has_column_privilege('authenticated', 'public.ai_calls', 'status', 'select'), 'they still read how a call went');
select ok(not bool_or(has_function_privilege(r, f, 'execute')), 'the ledger''s own functions are private')
  from unnest(array['anon', 'authenticated', 'service_role']) r,
    unnest(array['private.cover_overrun(uuid,uuid,bigint)', 'private.release_stale_credit_holds(uuid,interval)',
      'private.credit_state(uuid)', 'private.credit_stop(uuid)', 'private.post_credit_notice(uuid,text,uuid,text)']) f;
-- The server's functions check the caller themselves too.
select pg_temp.act('01');
select throws_ok($$select public.start_credit_purchase('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000001', 2000, 'stripe', false)$$,
  '42501', null, 'an owner cannot start a purchase around the server');
select throws_ok($$select public.set_credit_purchase_session(gen_random_uuid(), 'cs_test_x')$$, '42501', null, 'or name its payment');
select throws_ok($$select public.complete_credit_purchase(gen_random_uuid(), 'cs_test_x', 2000, 'usd', false, 'pi_x')$$, '42501', null, 'or mark it paid');
-- Staff of the same store do not see its credits.
select pg_temp.act('05');
set local role authenticated;
select throws_ok($$select public.credit_summary('00000000-0000-4000-8000-000000000101')$$, '42501', null, 'staff do not read the credits');
reset role;

-- The starting plan: $50 a month with $30 of credits.
select is((select concat_ws(' ', name, price_minor, currency, allocation_micro, cycle_days) from public.packages where is_default),
  'Starter 5000 USD 30000000 30', 'the starting plan costs $50 and gives $30 of credits every 30 days');

-- A store that never used AI reads as its first month.
update public.package_cycles set state = 'closed' where tenant_id = '00000000-0000-4000-8000-000000000101';
select is(pg_temp.state(), '30000000 0 ok', 'a new store has $30 free and nothing bought');
select pg_temp.act('01');
set local role authenticated;
select is((public.credit_summary('00000000-0000-4000-8000-000000000101') - 'added'),
  '{"plan":"Starter","endsAt":null,"includedMicro":30000000,"freeLeftMicro":30000000,"boughtLeftMicro":0,"dailyLimitMicro":10000000,"stop":null,"planOpen":true,"usedMicro":0}'::jsonb,
  'the owner sees the same');
select throws_ok($$select public.credit_summary('00000000-0000-4000-8000-000000000102')$$, '42501', null, 'not another store''s credits');
reset role;

-- $1 of real AI costs $2 of credits.
select pg_temp.act('service');
select pg_temp.call('one', 2000000, 1000000);
select is(pg_temp.state(), '28000000 0 ok', '$1 of AI takes $2 of credits, and the rest of the hold comes back');
select is((select concat_ws(' ', estimate_micro, actual_micro, credit_percent, credit_free_micro, credit_bought_micro)
  from public.usage_reservations where operation_id = 'ai:copy:one'), '2000000 1000000 200 2000000 0', 'the ledger keeps the real cost and the credits');
select pg_temp.call('free', 1000000, 0);
select is(pg_temp.state(), '28000000 0 ok', 'a call that cost nothing takes no credits');
select throws_ok($$select pg_temp.call('daily', 4500000)$$, '23514', 'AI usage allowance reached; no AI request was sent',
  'free credits stop at the daily limit');
update public.package_cycles set daily_micro = allocation_micro where tenant_id = '00000000-0000-4000-8000-000000000101' and state = 'active';
select pg_temp.call('two', 13500000, 13500000);
select is(pg_temp.state(), '1000000 0 ok', 'free credits go down to the last dollar');
select is((select count(*) from public.notifications where kind = 'credits' and tenant_id = '00000000-0000-4000-8000-000000000101'
  and message like 'You used 80%'), (select count(*) from public.tenant_memberships m join public.profiles p on p.id = m.profile_id
  where m.tenant_id = '00000000-0000-4000-8000-000000000101' and m.status = 'active' and p.status = 'active' and m.role in ('owner', 'admin')),
  'owners and managers are told once at 80%');
select throws_ok($$select pg_temp.call('three', 500001)$$, '23514', null, 'a call that does not fit is refused');
select pg_temp.call('three-b', 500000, 300000);
select is(pg_temp.state(), '400000 0 empty', 'under a dollar the store is out of credits');
select is((select count(distinct message) from public.notifications where kind = 'credits' and tenant_id = '00000000-0000-4000-8000-000000000101'
  and message like 'You are out of GROS credits%'), 1::bigint, 'and is told so');

-- Buying: the owner only, and only the amount the provider was paid.
select throws_ok($$select public.start_credit_purchase('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000004', 2000, 'stripe', false)$$,
  '42501', null, 'another store''s owner cannot buy for this store');
select throws_ok($$select public.start_credit_purchase('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000001', 499, 'stripe', false)$$,
  '23514', null, 'the smallest purchase is $5');
select throws_ok($$select public.start_credit_purchase('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000001', 2000, 'fake', true)$$,
  '23514', null, 'a fake payment is never live');
select set_config('test.buy', public.start_credit_purchase('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000001', 2000, 'stripe', false)::text, true);
select throws_ok($$select public.complete_credit_purchase(current_setting('test.buy')::uuid, 'cs_1', 2000, 'usd', false, 'pi_1')$$,
  '23514', null, 'a payment for a checkout that was never opened is refused');
select public.set_credit_purchase_session(current_setting('test.buy')::uuid, 'cs_1');
select throws_ok($$select public.set_credit_purchase_session(current_setting('test.buy')::uuid, 'cs_2')$$, 'PT409', null, 'a purchase keeps its checkout');
select throws_ok(format('select public.complete_credit_purchase(%L, %L, %s, %L, %L::boolean, %L)', current_setting('test.buy'), s, a, c, l, 'pi_1'),
  '23514', 'Payment does not match the purchase', why)
  from (values ('cs_2', 2000, 'usd', false, 'another checkout is refused'), ('cs_1', 1999, 'usd', false, 'another amount is refused'),
    ('cs_1', 2000, 'eur', false, 'another currency is refused'), ('cs_1', 2000, 'usd', true, 'a live payment for a test purchase is refused')) v(s, a, c, l, why);
select is(pg_temp.state(), '400000 0 empty', 'and none of them added credits');
select is(public.complete_credit_purchase(current_setting('test.buy')::uuid, 'cs_1', 2000, 'usd', false, 'pi_1'), true, 'the paid checkout adds its credits');
select is(public.complete_credit_purchase(current_setting('test.buy')::uuid, 'cs_1', 2000, 'usd', false, 'pi_1'), false, 'told twice, it adds them once');
select is(pg_temp.state(), '400000 20000000 ok', '$20 buys $20 of credits');
select is((select count(*) from public.credit_entries where tenant_id = '00000000-0000-4000-8000-000000000101'), 1::bigint, 'with one line in the history');

-- Free first, then bought.
update public.package_cycles set daily_micro = 1000 where tenant_id = '00000000-0000-4000-8000-000000000101' and state = 'active';
select set_config('test.mixed', pg_temp.call('mixed', 1000000)::text, true);
select is(pg_temp.wallet(), '20000000/1600000', 'a call holds what is left of the free credits, then bought ones; the daily limit no longer applies');
select pg_temp.settle(current_setting('test.mixed')::uuid, 700000);
select is(pg_temp.state() || ' ' || pg_temp.wallet(), '0 19000000 ok 19000000/0', 'and pays with the free ones first');

-- A bill above the estimate.
select pg_temp.call('over', 1000000, 2000000);
select is(pg_temp.wallet(), '15000000/0', 'a bill above the estimate is paid from what is left');
select pg_temp.call('far-over', 1000000, 9000000);
select is(pg_temp.state() || ' ' || pg_temp.wallet(), '0 0 empty 0/0', 'never below zero: GROS carries the rest');
select is((select actual_micro from public.usage_reservations where operation_id = 'ai:copy:far-over'), 9000000::bigint, 'the real cost is still recorded in full');
select throws_ok($$select pg_temp.call('none', 1000)$$, '23514', 'AI usage allowance reached; no AI request was sent', 'without credits no AI runs');

-- Admin: credits by hand, and the rate.
reset role;
select pg_temp.act('b3');
set local role authenticated;
select throws_ok($$select public.admin_adjust_credits('00000000-0000-4000-8000-000000000101', 5000000, 'Sorry', 1)$$, '42501', null, 'a plain admin cannot add credits');
select throws_ok($$select public.admin_set_credit_markup(300, 1)$$, '42501', null, 'or change the rate');
reset role;
select pg_temp.act('01');
set local role authenticated;
select throws_ok($$select public.admin_adjust_credits('00000000-0000-4000-8000-000000000101', 5000000, 'Me', 1)$$, '42501', null, 'nor can the owner');
reset role;
select pg_temp.act('02');
set local role authenticated;
select throws_ok($$select public.admin_adjust_credits('00000000-0000-4000-8000-000000000101', 5000000, 'x', 1)$$, '23514', null, 'a reason is needed');
select throws_ok($$select public.admin_adjust_credits('00000000-0000-4000-8000-000000000101', 5000000, 'Sorry for the delay', 0)$$, 'PT409', 'Credits changed elsewhere', 'an old page cannot add credits');
select lives_ok($$select public.admin_adjust_credits('00000000-0000-4000-8000-000000000101', 5000000, 'Sorry for the delay', 1)$$, 'the super admin adds credits');
select throws_ok($$select public.admin_adjust_credits('00000000-0000-4000-8000-000000000101', 5000000, 'Sorry for the delay', 1)$$, 'PT409', null, 'a double click adds them once');
select throws_ok($$select public.admin_adjust_credits('00000000-0000-4000-8000-000000000101', -5010000, 'Refunded', 2)$$, 'PT409', 'Not enough bought credits to remove', 'no more is removed than there is');
select lives_ok($$select public.admin_adjust_credits('00000000-0000-4000-8000-000000000101', -2000000, 'Refunded', 2)$$, 'and removes credits after a refund');
select throws_ok($$select public.admin_set_credit_markup(99, 1)$$, '23514', null, 'the rate never sells below cost');
select lives_ok($$select public.admin_set_credit_markup(300, 1)$$, 'the super admin changes the rate');
select throws_ok($$select public.admin_set_credit_markup(200, 1)$$, 'PT409', null, 'an old page cannot change it back');
select is((select concat_ws(' ', s->>'boughtMicro', s->>'creditEntries') from jsonb_array_elements(public.admin_plans()->'stores') s
  where s->>'storeId' = '00000000-0000-4000-8000-000000000101'), '3000000 3', 'the admin page shows the store''s bought credits');
select is(public.admin_plans()->'credits', '{"markupPercent":300,"revision":2,"soldMinor":0}'::jsonb, 'and the rate; test payments are not sales');
select is((select string_agg(e->>'action', ',' order by (e->>'id')::bigint) from jsonb_array_elements(public.admin_audit_log()) e
  where e->>'action' like 'credit%'), 'credits_adjusted,credits_adjusted,credit_markup_changed', 'every change is in the admin log');
reset role;

-- A call keeps the rate it started with.
select pg_temp.act('service');
select set_config('test.kept', pg_temp.call('kept', 500000)::text, true);
update public.credit_settings set markup_percent = 200;
select pg_temp.settle(current_setting('test.kept')::uuid, 500000);
select is(pg_temp.wallet(), '1500000/0', 'a call keeps the rate it started with');

-- A call whose bill never came stops holding credits after an hour.
select set_config('test.lost', pg_temp.call('lost', 500000)::text, true);
select is(pg_temp.state(), '0 500000 empty', 'a running call holds its credits');
update public.usage_reservations set created_at = now() - interval '61 minutes' where id = current_setting('test.lost')::uuid;
select is(pg_temp.state(), '0 1500000 ok', 'a lost one gives them back after an hour');
select pg_temp.call('after-lost', 700000, 700000);
select is(pg_temp.wallet(), '100000/0', 'so the store can use them');
select is((select state from public.usage_reservations where id = current_setting('test.lost')::uuid), 'reserved', 'the lost call stays open for its real cost');
select pg_temp.settle(current_setting('test.lost')::uuid, 500000);
select is(pg_temp.state() || ' ' || pg_temp.wallet(), '0 100000 empty 100000/0', 'a bill that comes later never takes bought credits it no longer holds');

-- A late bill above its estimate takes nothing either, and the sweep closes
-- a call that never got a bill without charging the store.
select set_config('test.late', pg_temp.call('late', 40000)::text, true);
select is(pg_temp.wallet(), '100000/80000', 'a running call holds bought credits');
update public.usage_reservations set created_at = now() - interval '61 minutes' where id = current_setting('test.late')::uuid;
select pg_temp.call('after-late', 1000, 0);
select pg_temp.settle(current_setting('test.late')::uuid, 90000);
select is(pg_temp.wallet(), '100000/0', 'a larger bill that comes after an hour is not charged');
select ok((select estimate_micro = 90000 and actual_micro = 90000 and credit_bought_micro = 0 from public.usage_reservations
  where id = current_setting('test.late')::uuid), 'its real cost is recorded in full');
select set_config('test.swept', pg_temp.call('swept', 10000)::text, true);
update public.usage_reservations set created_at = now() - interval '61 minutes' where id = current_setting('test.swept')::uuid;
select is(pg_temp.wallet(), '100000/20000', 'a call that never gets a bill holds credits');
select is(public.settle_stale_ai_usage('00000000-0000-4000-8000-000000000101'), 1, 'until the sweep closes it');
select is(pg_temp.wallet(), '100000/0', 'which gives them back');
select ok((select state = 'reconciled' and actual_micro = 10000 and credit_bought_micro = 0 from public.usage_reservations
  where id = current_setting('test.swept')::uuid), 'and keeps its real cost for GROS');

-- A new month: $30 again, bought credits stay, and running work does not block it.
select set_config('test.running', pg_temp.call('running', 10000)::text, true);
update public.package_cycles set ends_at = now() - interval '1 minute' where tenant_id = '00000000-0000-4000-8000-000000000101' and state = 'active';
select is(pg_temp.state(), '30000000 80000 ok', 'the next month reads as fresh before any call');
select is((private.ensure_package_cycle('00000000-0000-4000-8000-000000000101')).allocation_micro, 30000000::bigint, 'the month renews with a call still running');
select pg_temp.settle(current_setting('test.running')::uuid, 10000);
select is(pg_temp.state(), '30000000 80000 ok', 'which settles on its own month');

-- Free credits come with a running plan; bought ones are the store's own.
insert into public.store_billing (tenant_id, status) values ('00000000-0000-4000-8000-000000000101', 'cancelled')
  on conflict (tenant_id) do update set status = 'cancelled', trial_ends_at = null;
select is(pg_temp.state(), '0 80000 empty', 'a cancelled plan has no free credits');
select throws_ok($$select public.start_credit_purchase('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000001', 2000, 'stripe', false)$$,
  'PT409', 'Plan ended', 'and is not sold credits it could not use');
select throws_ok($$select pg_temp.call('cancelled', 50000)$$, '23514', null, 'so a larger call is refused');
select lives_ok($$select pg_temp.call('cancelled-small', 20000, 20000)$$, 'but bought credits still work');
update public.store_billing set status = 'trial', trial_ends_at = now() - interval '1 minute' where tenant_id = '00000000-0000-4000-8000-000000000101';
select is(pg_temp.state(), '0 40000 empty', 'an ended trial has none either');

-- What the owner's page lists.
update public.store_billing set status = 'paying', trial_ends_at = null where tenant_id = '00000000-0000-4000-8000-000000000101';
select pg_temp.act('01');
set local role authenticated;
select is((select string_agg((e->>'kind') || ' ' || (e->>'micro'), ', ') from jsonb_array_elements(public.credit_summary('00000000-0000-4000-8000-000000000101')->'added') e),
  'removed -2000000, gift 5000000, purchase 20000000', 'credits added and removed, newest first');
select is(public.credit_summary('00000000-0000-4000-8000-000000000101')->>'usedMicro', '40000', 'and what GROS used this month');
select ok(position('Sorry' in public.credit_summary('00000000-0000-4000-8000-000000000101')::text) = 0, 'without the admin''s own notes');
reset role;

-- A lost call does not keep a store from a new plan or lower limits.
insert into public.packages (id, name, price_minor, allocation_micro, daily_micro, cycle_days)
  values ('00000000-0000-4000-8000-00000000c0de', 'Credits test plan', 9900, 60000000, 20000000, 30);
select set_config('test.stuck', pg_temp.call('stuck', 100000)::text, true) from (select pg_temp.act('service')) x;
select set_config('test.cycle', id::text, true) from public.package_cycles
  where tenant_id = '00000000-0000-4000-8000-000000000101' and state = 'active';
select pg_temp.act('02');
select throws_ok($$select public.admin_set_store_plan('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-00000000c0de',
  'paying', null, null, current_setting('test.cycle')::uuid)$$, 'PT409', 'AI work running', 'a running call holds back a plan change');
update public.usage_reservations set created_at = now() - interval '61 minutes' where id = current_setting('test.stuck')::uuid;
select lives_ok($$select public.admin_set_store_plan('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-00000000c0de',
  'paying', null, null, current_setting('test.cycle')::uuid)$$, 'a lost one does not');

-- No credits were made or lost: every wallet equals its history minus what calls took.
select is((select balance_micro from public.credit_wallets where tenant_id = '00000000-0000-4000-8000-000000000101'),
  (select sum(amount_micro) from public.credit_entries where tenant_id = '00000000-0000-4000-8000-000000000101')::bigint
  - (select sum(credit_bought_micro) from public.usage_reservations where tenant_id = '00000000-0000-4000-8000-000000000101' and state = 'reconciled')::bigint,
  'the wallet adds up');

select * from finish();
rollback;
