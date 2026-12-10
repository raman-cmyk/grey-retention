begin;
select plan(30);

-- ADM-AI and ADM-KLAVIYO. Super admin ...02 (seed); owner ...01 of store
-- 101; staff ...05 becomes a plain admin here. Today the platform spent
-- 0.2 dollars on inbox tagging and has 0.1 dollars reserved.
insert into public.platform_admins (profile_id, role) values ('00000000-0000-4000-8000-000000000005', 'admin');
insert into private.platform_ai_usage (operation_id, feature, estimate_micro, actual_micro, state) values
  ('ai:test-1', 'learning', 300000, 200000, 'reconciled'),
  ('ai:test-2', 'learning', 100000, null, 'reserved');
-- Store 101 spent 0.4 dollars yesterday (UTC) and has 0.1 reserved from
-- the day before; a released call is not counted. Three agent runs: one
-- ok, one failed, one fallback. Store 101 has a Klaviyo key and AI link.
insert into public.package_cycles (id, tenant_id, package_id, snapshot, allocation_micro, daily_micro, ends_at)
  select '00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-000000000101', p.id,
    '{"name":"Starter"}', 10000000, 1000000, now() + interval '20 days'
  from public.packages p order by p.created_at limit 1;
insert into public.usage_reservations (tenant_id, cycle_id, operation_id, feature, estimate_micro, actual_micro, state, local_date, created_at) values
  ('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-0000000000c1', 'ai:r1', 'copy', 500000, 400000, 'reconciled', current_date, now() - interval '1 day'),
  ('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-0000000000c1', 'ai:r2', 'copy', 100000, null, 'reserved', current_date, now() - interval '2 days'),
  ('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-0000000000c1', 'ai:r3', 'design', 900000, null, 'released', current_date, now() - interval '1 day');
insert into public.agent_runs (tenant_id, agent, version, caller_key, prompt_digest, provider, model, cost_micro, verdict, run_key) values
  ('00000000-0000-4000-8000-000000000101', 'copywriter', 'v1', 'k1', repeat('a', 64), 'gemini', 'flash', 300000, 'ok', gen_random_uuid()),
  ('00000000-0000-4000-8000-000000000101', 'copywriter', 'v1', 'k2', repeat('b', 64), 'gemini', 'flash', 0, 'failed', gen_random_uuid()),
  ('00000000-0000-4000-8000-000000000101', 'copywriter', 'v1', 'k3', repeat('c', 64), 'gemini', 'flash', 0, 'fallback', gen_random_uuid());
insert into public.klaviyo_credentials (tenant_id, secret_id, key_hint, klaviyo_account_id, api_revision, later_missing) values
  ('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-0000000000d1', 'pk_abcde••••••••wxyz', 'AB12', '2025-10-15', '{campaigns:write}');
insert into public.klaviyo_mcp_connections (tenant_id, secret_id, account_id, expires_at) values
  ('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-0000000000d2', 'AB12', now() + interval '1 hour');
select set_config('test.stores', (select count(*)::text from public.tenants), true);

select ok(not bool_or(has_function_privilege(r, f, 'execute')), 'anon and service_role cannot run the AI and Klaviyo reads')
  from unnest(array['anon', 'service_role']) r,
    unnest(array['public.admin_ai_usage(integer)', 'public.admin_set_ai_daily_cap(bigint)',
      'public.admin_klaviyo_health()']) f;

-- A store owner is refused.
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
select throws_ok($$select public.admin_ai_usage()$$, '42501', null, 'an owner cannot read AI cost');
select throws_ok($$select public.admin_klaviyo_health()$$, '42501', null, 'an owner cannot read Klaviyo health');
select throws_ok($$select public.admin_set_ai_daily_cap(1000000)$$, '42501', null, 'an owner cannot change the cap');

-- A plain admin reads both, but cannot change the cap.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000005', true);
select is((public.admin_ai_usage(7)->>'days')::int, 7, 'an admin reads seven days');
select throws_ok($$select public.admin_set_ai_daily_cap(1000000)$$, '42501', null, 'a plain admin cannot change the cap');

-- The super admin.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', true);
select is((public.admin_ai_usage(500)->>'days')::int, 90, 'the window stops at 90 days');
select is((public.admin_ai_usage(0)->>'days')::int, 1, 'and starts at one day');
select is(jsonb_array_length(public.admin_ai_usage(30)->'byDay'), 30, 'one bar per day');
select is((public.admin_ai_usage()->'cap'->>'spentTodayMicro')::bigint, 200000::bigint, 'today''s settled platform spend');
select is((public.admin_ai_usage()->'cap'->>'reservedTodayMicro')::bigint, 100000::bigint, 'today''s reserved platform spend');
select ok(public.admin_ai_usage()->'byFeature' @> '[{"feature": "platform: learning", "spentMicro": 300000}]', 'platform AI is named as GROS itself');
select is(jsonb_array_length(public.admin_ai_usage()->'byStore'),
  current_setting('test.stores')::int, 'every store is listed, even with no spend');
select is(jsonb_array_length(public.admin_klaviyo_health()),
  current_setting('test.stores')::int, 'Klaviyo health lists every store');
select is((select count(*)::int from jsonb_array_elements(public.admin_ai_usage()->'byStore') e
  where e->>'storeId' = '00000000-0000-4000-8000-000000000101'), 1, 'the store with a plan is listed once');
select is((select (e->>'spentMicro')::bigint from jsonb_array_elements(public.admin_ai_usage()->'byStore') e
  where e->>'storeId' = '00000000-0000-4000-8000-000000000101'), 500000::bigint,
  'store spend is the real cost where settled and the estimate while reserved, released calls left out');
select is((select e->>'plan' from jsonb_array_elements(public.admin_ai_usage()->'byStore') e
  where e->>'storeId' = '00000000-0000-4000-8000-000000000101'), 'Starter', 'the store shows its plan');
select is((public.admin_ai_usage()->'byDay'->28->>'storesMicro')::bigint, 400000::bigint, 'yesterday''s bar has the settled cost');
select is((public.admin_ai_usage()->'byModel'->0->>'costMicro')::bigint, 0::bigint, 'uncorrelated agent logs are not added to ledger cost');
select is((public.admin_ai_usage()->'byModel'->0->>'failed')::int, 0, 'legacy reservations have no inferred provider failures');
select is((public.admin_ai_usage()->'byAgent'->0->>'fallbacks')::int, 0, 'unlinked fallback logs do not manufacture metered outcomes');
select ok(position('00000000-0000-4000-8000-0000000000d1' in public.admin_klaviyo_health()::text) = 0
  and position('00000000-0000-4000-8000-0000000000d2' in public.admin_klaviyo_health()::text) = 0
  and position('pk_abcde' in public.admin_klaviyo_health()::text) = 0, 'Klaviyo health never shows a secret or the key hint');
select is((select e->'key'->'missingScopes'->>0 from jsonb_array_elements(public.admin_klaviyo_health()) e
  where e->>'storeId' = '00000000-0000-4000-8000-000000000101'), 'campaigns:write', 'it shows the access the key lacks');
select throws_ok($$select public.admin_set_ai_daily_cap(null)$$, '23514', null, 'an empty cap is refused');
select throws_ok($$select public.admin_set_ai_daily_cap(1000000001)$$, '23514', null, 'a cap over 1000 dollars is refused');
select throws_ok($$select public.admin_set_ai_daily_cap(5000)$$, '23514', null, 'a cap under one cent is refused');
select throws_ok($$select public.admin_set_ai_daily_cap(2505000)$$, '23514', null, 'a cap in parts of a cent is refused');
select lives_ok($$select public.admin_set_ai_daily_cap(2000000)$$, 'the super admin sets the cap to 2 dollars');
select is((public.admin_ai_usage()->'cap'->>'capMicro')::bigint, 2000000::bigint, 'the new cap is read back');
select is((public.admin_audit_log()->0->>'action'), 'ai_cap_changed', 'the change is in the admin log');

select * from finish();
rollback;
