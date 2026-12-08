begin;
select plan(28);

-- META-ADS-001: the brand's own Meta ad account. Workspace 102 (owner
-- ...04) is made a real brand; the owner of 101 (...01) is not a member.
update public.brand_profiles set synthetic = false, domain = 'north-studio.com'
  where tenant_id = '00000000-0000-4000-8000-000000000102';

create function pg_temp.as_service() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  set local role service_role;
end $$;
create function pg_temp.job(key text) returns text language sql as $$
  insert into public.job_runs(tenant_id, kind, idempotency_key, input, created_by, status, lease_token, lease_until)
    values ('00000000-0000-4000-8000-000000000102', 'brand.read_ads', key,
      '{"domain":"north-studio.com","mode":"live"}', '00000000-0000-4000-8000-000000000004',
      'running', '00000000-0000-4000-8000-00000000aaaa', now() + interval '1 minute')
    returning id::text
$$;
-- A read of ad 4242 with one performance finding citing Ads Manager.
create function pg_temp.record(job text, pass text default 'code', analysis text default 'skipped') returns jsonb language sql as $$
  select public.record_ad_findings(job::uuid, '00000000-0000-4000-8000-00000000aaaa',
    jsonb_build_array(jsonb_build_object('topic', 'performance',
      'statement', 'Ads spent USD 910 in the last 30 days and brought 31 purchases.', 'value', '{}'::jsonb,
      'evidence', jsonb_build_object('url', 'https://adsmanager.facebook.com/adsmanager/manage/ads?selected_ad_ids=4242',
        'quote', 'The Weekend Knit in undyed wool.'),
      'confidence', 0.9, 'pass', pass, 'model', case when pass = 'model' then 'gemini' end)),
    jsonb_build_array(jsonb_build_object('id', '4242', 'link', 'https://north-studio.com/p/1')),
    jsonb_build_object('state', 'ready', 'analysis', analysis), true)
$$;
create function pg_temp.as_user(id text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', id, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

select set_config('test.before', pg_temp.job('meta-test-before'), true);
select set_config('test.model', pg_temp.job('meta-test-model'), true);
select set_config('test.after', pg_temp.job('meta-test-after'), true);

select ok(has_function_privilege('service_role', 'public.read_meta_connection(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.read_meta_connection(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.begin_meta_oauth(uuid,uuid,text)', 'execute')
  and not has_function_privilege('authenticated', 'public.save_meta_connection(uuid,uuid,text,text,timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'public.choose_meta_ad_account(uuid,uuid,text,text,text)', 'execute')
  and not has_function_privilege('anon', 'public.meta_ads_status(uuid)', 'execute'),
  'only the server reads or writes the connection');
select ok(not has_table_privilege('authenticated', 'public.meta_ad_connections', 'select')
  and not has_table_privilege('service_role', 'public.meta_ad_connections', 'select')
  and not has_table_privilege('authenticated', 'public.meta_oauth_sessions', 'select'),
  'no role reads the tables directly');

select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select throws_ok($$ select public.begin_meta_oauth('00000000-0000-4000-8000-000000000102',
  '00000000-0000-4000-8000-000000000004', repeat('a', 64)) $$, '42501', null, 'a signed-in user cannot start a sign-in directly');
reset role;

select pg_temp.as_service();
select throws_ok($$ select public.begin_meta_oauth('00000000-0000-4000-8000-000000000102',
  '00000000-0000-4000-8000-000000000001', repeat('a', 64)) $$, '42501', null, 'only the workspace owner connects Meta');
select throws_ok($$ select public.begin_meta_oauth('00000000-0000-4000-8000-000000000102',
  '00000000-0000-4000-8000-000000000004', 'not-a-hash') $$, '23514', null, 'a state must be a hash');
select lives_ok($$ select public.begin_meta_oauth('00000000-0000-4000-8000-000000000102',
  '00000000-0000-4000-8000-000000000004', repeat('a', 64)) $$, 'the owner starts a sign-in');
select is(public.consume_meta_oauth('00000000-0000-4000-8000-000000000102',
  '00000000-0000-4000-8000-000000000001', repeat('a', 64)), false, 'another person cannot finish it');
select is(public.consume_meta_oauth('00000000-0000-4000-8000-000000000102',
  '00000000-0000-4000-8000-000000000004', repeat('a', 64)), true, 'the owner finishes it once');
select is(public.consume_meta_oauth('00000000-0000-4000-8000-000000000102',
  '00000000-0000-4000-8000-000000000004', repeat('a', 64)), false, 'and never twice');

select throws_ok($$ select pg_temp.record(current_setting('test.before')) $$, '23514', null,
  'without a chosen ad account no read cites Ads Manager or states results');
select throws_ok($$ select public.choose_meta_ad_account('00000000-0000-4000-8000-000000000102',
  '00000000-0000-4000-8000-000000000004', '1', 'X', null) $$, 'PT409', null, 'an ad account is chosen only once connected');
select lives_ok($$ select public.begin_meta_oauth('00000000-0000-4000-8000-000000000102',
  '00000000-0000-4000-8000-000000000004', repeat('b', 64));
  select public.begin_meta_oauth('00000000-0000-4000-8000-000000000102',
  '00000000-0000-4000-8000-000000000004', repeat('c', 64));
  select public.begin_meta_oauth('00000000-0000-4000-8000-000000000102',
  '00000000-0000-4000-8000-000000000004', repeat('d', 64)) $$, 'three sign-ins in ten minutes');
select throws_ok($$ select public.begin_meta_oauth('00000000-0000-4000-8000-000000000102',
  '00000000-0000-4000-8000-000000000004', repeat('e', 64)) $$, 'PT409', null, 'but not a fourth');
reset role;
update public.meta_oauth_sessions set expires_at = now() - interval '1 second' where state_hash = repeat('b', 64);
select pg_temp.as_service();
select is(public.consume_meta_oauth('00000000-0000-4000-8000-000000000102',
  '00000000-0000-4000-8000-000000000004', repeat('b', 64)), false, 'an expired sign-in cannot be finished');
select lives_ok($$ select public.save_meta_connection('00000000-0000-4000-8000-000000000102',
  '00000000-0000-4000-8000-000000000004', '1234567', 'EAAtoken-for-the-test-0001', now() + interval '60 days') $$,
  'the token is saved');
select is(public.read_meta_connection('00000000-0000-4000-8000-000000000102')->>'token',
  'EAAtoken-for-the-test-0001', 'the worker reads the token back from Vault');
select is((public.choose_meta_ad_account('00000000-0000-4000-8000-000000000102',
  '00000000-0000-4000-8000-000000000004', '987654321', 'North Studio', 'USD') is not null), true,
  'choosing the ad account queues an ads read');
reset role;
select is((select input->>'mode' from public.job_runs where tenant_id = '00000000-0000-4000-8000-000000000102'
    and idempotency_key like 'brand.read_ads:live:north-studio.com:meta:987654321:%'), 'live',
  'the read is a live read of the brand''s website domain');
select pg_temp.as_service();
select throws_ok($$ select pg_temp.record(current_setting('test.model'), 'model', 'done') $$, '23514', null,
  'only code states results');
select lives_ok($$ select pg_temp.record(current_setting('test.after')) $$,
  'with the chosen account a read cites Ads Manager and states what the ads returned');
reset role;

select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select ok((select s ->> 'accountName' = 'North Studio' and s ->> 'status' = 'connected' and not s ? 'token'
  from public.meta_ads_status('00000000-0000-4000-8000-000000000102') s), 'members see the account, never the token');
reset role;

select pg_temp.as_service();
select public.expire_meta_connection('00000000-0000-4000-8000-000000000102', -1);
select is(public.read_meta_connection('00000000-0000-4000-8000-000000000102')->>'status', 'connected',
  'an old revision expires nothing');
select public.expire_meta_connection('00000000-0000-4000-8000-000000000102',
  (public.read_meta_connection('00000000-0000-4000-8000-000000000102')->>'revision')::integer);
select is(public.read_meta_connection('00000000-0000-4000-8000-000000000102')->>'status', 'expired',
  'a refused token marks the connection expired');
select throws_ok($$ select public.choose_meta_ad_account('00000000-0000-4000-8000-000000000102',
  '00000000-0000-4000-8000-000000000004', '1', 'X', null) $$, 'PT409', null, 'an expired login chooses nothing');
reset role;

select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select throws_ok($$ select public.meta_ads_status('00000000-0000-4000-8000-000000000102') $$, '42501', null,
  'another workspace''s person reads no status');
select throws_ok($$ select public.disconnect_meta_ads('00000000-0000-4000-8000-000000000102') $$, '42501', null,
  'a non-member cannot disconnect');
reset role;
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select public.disconnect_meta_ads('00000000-0000-4000-8000-000000000102');
select is(public.meta_ads_status('00000000-0000-4000-8000-000000000102')->>'connected', 'false',
  'the owner disconnects');
reset role;
select is((select count(*)::integer from vault.decrypted_secrets where decrypted_secret = 'EAAtoken-for-the-test-0001'), 0,
  'and the token is deleted with it');

select * from finish();
rollback;
