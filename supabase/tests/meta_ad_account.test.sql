begin;
select plan(17);

-- META-ADS-001: the brand's own Meta ad account. Workspace 102 (owner
-- ...04) is made a real brand; the owner of 101 (...01) is not a member.
update public.brand_profiles set synthetic = false, domain = 'north-studio.com'
  where tenant_id = '00000000-0000-4000-8000-000000000102';

create function pg_temp.as_service() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  set local role service_role;
end $$;
create function pg_temp.as_user(id text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', id, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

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

select lives_ok($$ select public.save_meta_connection('00000000-0000-4000-8000-000000000102',
  '00000000-0000-4000-8000-000000000004', '1234567', 'EAAtoken-for-the-test-0001', now() + interval '60 days') $$,
  'the token is saved');
select is(public.read_meta_connection('00000000-0000-4000-8000-000000000102')->>'token',
  'EAAtoken-for-the-test-0001', 'the worker reads the token back from Vault');
select is((public.choose_meta_ad_account('00000000-0000-4000-8000-000000000102',
  '00000000-0000-4000-8000-000000000004', '987654321', 'North Studio', 'USD') is not null), true,
  'choosing the ad account queues an ads read');
select is((select input->>'mode' from public.job_runs where tenant_id = '00000000-0000-4000-8000-000000000102'
    and idempotency_key like 'brand.read_ads:live:north-studio.com:meta:987654321:%'), 'live',
  'the read is a live read of the brand''s website domain');
reset role;

select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select ok((select s ->> 'accountName' = 'North Studio' and s ->> 'status' = 'connected' and not s ? 'token'
  from public.meta_ads_status('00000000-0000-4000-8000-000000000102') s), 'members see the account, never the token');
reset role;

select pg_temp.as_service();
select public.expire_meta_connection('00000000-0000-4000-8000-000000000102',
  (public.read_meta_connection('00000000-0000-4000-8000-000000000102')->>'revision')::integer);
select is(public.read_meta_connection('00000000-0000-4000-8000-000000000102')->>'status', 'expired',
  'a refused token marks the connection expired');
reset role;

select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select throws_ok($$ select public.disconnect_meta_ads('00000000-0000-4000-8000-000000000102') $$, '42501', null,
  'a non-member cannot disconnect');
reset role;
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select public.disconnect_meta_ads('00000000-0000-4000-8000-000000000102');
select is(public.meta_ads_status('00000000-0000-4000-8000-000000000102')->>'connected', 'false',
  'the owner disconnects; the token is deleted with it');
reset role;

select * from finish();
rollback;
