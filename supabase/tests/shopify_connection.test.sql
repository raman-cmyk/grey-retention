begin;
select no_plan();

-- SHOPIFY-ACCESS: the brand's Shopify store, read only. Workspace 102
-- (owner ...04, a synthetic brand) connects; ...01 owns 101, ...05 is staff.
create function pg_temp.svc() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  set local role service_role;
end $$;
create function pg_temp.usr(id text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', id, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;
create function pg_temp.connection(extra jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('kind', 'key', 'live', false, 'shopDomain', 'north-studio.myshopify.com', 'shopName', 'North Studio',
    'currency', 'USD', 'keyHint', 'bbbb', 'canWrite', false) || extra
$$;
create function pg_temp.connect(extra jsonb default '{}', payload jsonb default '{"clientId":"b","clientSecret":"shpss_for_the_test_0001"}',
    actor text default '00000000-0000-4000-8000-000000000004') returns integer language sql as $$
  select public.save_shopify_connection('00000000-0000-4000-8000-000000000102', actor::uuid, pg_temp.connection(extra), payload)
$$;
create function pg_temp.opened() returns jsonb language sql as $$
  select public.read_shopify_connection('00000000-0000-4000-8000-000000000102')
$$;
create function pg_temp.check_store(stock jsonb, codes jsonb default '[]') returns jsonb language sql as $$
  select public.record_shopify_check('00000000-0000-4000-8000-000000000102',
    (public.read_shopify_connection('00000000-0000-4000-8000-000000000102')->>'revision')::integer, stock, codes)
$$;
create function pg_temp.secrets(words text) returns bigint language sql security definer as $$
  select count(*) from vault.decrypted_secrets where decrypted_secret like '%' || words || '%'
$$;

-- Two products read from Klaviyo before, and one typed in by hand.
insert into public.job_runs(id, tenant_id, kind, idempotency_key, input, created_by, status) values
  ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-000000000102', 'brand.read_catalog', 'shopify-test', '{"mode":"fixture"}',
    '00000000-0000-4000-8000-000000000004', 'succeeded');
insert into public.products(tenant_id, title, url, price_minor, currency, compare_at_minor, compare_at_is_sale, stock, stock_known,
    stock_observed_at, source, synthetic, external_id, image_url, catalog_run_id)
  select '00000000-0000-4000-8000-000000000102', 'Vase ' || n, 'https://north-studio.example/products/' || n, 3000, 'USD', 4000, true, 0, false,
    now() - interval '1 day', 'klaviyo', true, n, 'https://north-studio.example/' || n || '.jpg', '00000000-0000-4000-8000-0000000000f1'
  from unnest(array['7001','7002']) n;
insert into public.catalog_status(tenant_id, run_id, state, source, products, featurable, currency, live) values
  ('00000000-0000-4000-8000-000000000102', '00000000-0000-4000-8000-0000000000f1', 'ready', 'events', 2, 2, 'USD', false);
select pg_temp.usr('00000000-0000-4000-8000-000000000004');
select set_config('test.code', public.add_discount_code('00000000-0000-4000-8000-000000000102', 'WELCOME10', 10, null)::text, true);
select set_config('test.other', public.add_discount_code('00000000-0000-4000-8000-000000000102', 'SAVE20', 20, null)::text, true);
reset role;

-- Who may do what.
select ok(has_function_privilege('service_role', f, 'execute') and not has_function_privilege('authenticated', f, 'execute')
    and not has_function_privilege('anon', f, 'execute'), 'only the server runs ' || f)
  from unnest(array['public.begin_shopify_check(uuid,uuid)', 'public.begin_shopify_sign_in(uuid,uuid,text,jsonb)',
    'public.consume_shopify_sign_in(uuid,uuid,text)', 'public.save_shopify_connection(uuid,uuid,jsonb,jsonb)',
    'public.renew_shopify_sign_in(uuid,integer,jsonb,timestamptz)', 'public.read_shopify_connection(uuid)',
    'public.expire_shopify_connection(uuid,integer)', 'public.claim_shopify_checks(boolean,integer)',
    'public.record_shopify_check(uuid,integer,jsonb,jsonb)']) f;
select ok(has_function_privilege('authenticated', f, 'execute') and not has_function_privilege('anon', f, 'execute')
    and has_function_privilege('service_role', f, 'execute') = (f like '%status%'), 'signed-in people run ' || f)
  from unnest(array['public.disconnect_shopify(uuid)', 'public.shopify_status(uuid)']) f;
select ok(not bool_or(has_table_privilege(r, t, p)) and bool_and((select relrowsecurity from pg_class where oid = t::regclass)),
    'no role touches ' || t || ' directly')
  from unnest(array['anon','authenticated','service_role']) r,
    unnest(array['public.shopify_connections','public.shopify_sign_ins','public.shopify_checks']) t,
    unnest(array['select','insert','update','delete','truncate']) p
  group by t;

-- Trying to connect: the owner alone, five times in fifteen minutes.
select set_config('request.jwt.claims', '', true);
set local role service_role;
select throws_ok(f, '42501', null, 'a session without a role runs nothing: ' || f)
  from unnest(array[$$select public.begin_shopify_check('00000000-0000-4000-8000-000000000102','00000000-0000-4000-8000-000000000004')$$,
    $$select public.read_shopify_connection('00000000-0000-4000-8000-000000000102')$$,
    $$select public.shopify_status('00000000-0000-4000-8000-000000000102')$$]) f;
select pg_temp.svc();
select throws_ok($$select public.begin_shopify_check('00000000-0000-4000-8000-000000000102','00000000-0000-4000-8000-000000000001')$$,
  '42501', null, 'another workspace''s owner cannot try');
select throws_ok($$select public.begin_shopify_check('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000005')$$,
  '42501', null, 'nor staff');
select lives_ok($$select public.begin_shopify_check('00000000-0000-4000-8000-000000000102','00000000-0000-4000-8000-000000000004')
  from generate_series(1,5)$$, 'the owner tries five times');
select throws_ok($$select public.begin_shopify_check('00000000-0000-4000-8000-000000000102','00000000-0000-4000-8000-000000000004')$$,
  'PT409', null, 'but not a sixth');
reset role;
update public.shopify_checks set tried_at = now() - interval '16 minutes';
select pg_temp.svc();
select lives_ok($$select public.begin_shopify_check('00000000-0000-4000-8000-000000000102','00000000-0000-4000-8000-000000000004')$$,
  'and again a quarter of an hour later');

-- Saving the store.
select is(pg_temp.opened(), null, 'nothing is connected yet');
select throws_ok($$select pg_temp.connect(actor => '00000000-0000-4000-8000-000000000001')$$, '42501', null, 'only this workspace''s owner connects');
select throws_ok(format($$select pg_temp.connect(%L)$$, bad), '23514', 'Invalid Shopify connection', 'refused: ' || bad)
  from unnest(array['{"shopDomain":"evil.example"}', '{"shopDomain":"a.myshopify.com.evil.example"}', '{"kind":"other"}', '{"currency":"usd"}',
    '{"keyHint":null}', '{"shopName":" "}', '{"live":"no"}', '{"secret":"x"}', '{"kind":"sign_in","keyHint":null}',
    '{"expiresAt":"2030-01-01T00:00:00Z"}', '{"kind":"sign_in","keyHint":null,"expiresAt":"2020-01-01T00:00:00Z"}']::text[]) bad;
select is(pg_temp.connect(), 1, 'the owner''s store is saved');
select is(pg_temp.opened()->'payload'->>'clientSecret', 'shpss_for_the_test_0001', 'the server reads the key back');
select is(pg_temp.opened() - 'payload', '{"kind":"key","live":false,"shopDomain":"north-studio.myshopify.com","currency":"USD","revision":1,"renew":false}'::jsonb,
  'with what a read needs');
select is(public.read_shopify_connection('00000000-0000-4000-8000-000000000101'), null, 'another workspace has none');
reset role;
select is((select count(*) from public.job_runs where idempotency_key like 'brand.read_catalog:%:north-studio.myshopify.com:%'), 0::bigint,
  'no products are read while Klaviyo is not connected');
update public.brand_profiles set synthetic = false where tenant_id = '00000000-0000-4000-8000-000000000102';
select pg_temp.svc();
select throws_ok($$select pg_temp.connect()$$, '23514', null, 'a real brand never gets the sample store');
reset role;
update public.brand_profiles set synthetic = true where tenant_id = '00000000-0000-4000-8000-000000000102';

-- What people see: the store, never the key.
select pg_temp.usr('00000000-0000-4000-8000-000000000004');
select is(public.shopify_status('00000000-0000-4000-8000-000000000102') - 'connectedAt',
  '{"connected":true,"kind":"key","live":false,"status":"connected","shopName":"North Studio","shopDomain":"north-studio.myshopify.com","keyHint":"bbbb","canWrite":false,"checkedAt":null}'::jsonb,
  'the owner sees the store and when it was checked, not the key');
select pg_temp.svc();
select is(public.shopify_status('00000000-0000-4000-8000-000000000102')->>'shopName', 'North Studio', 'the chat''s worker sees it too');
select pg_temp.usr('00000000-0000-4000-8000-000000000001');
select throws_ok($$select public.shopify_status('00000000-0000-4000-8000-000000000102')$$, '42501', null, 'another workspace sees nothing');
select throws_ok($$select public.disconnect_shopify('00000000-0000-4000-8000-000000000102')$$, '42501', null, 'nor disconnects it');
select pg_temp.usr('00000000-0000-4000-8000-000000000005');
select throws_ok($$select public.disconnect_shopify('00000000-0000-4000-8000-000000000101')$$, '42501', null, 'staff cannot disconnect');
select is(public.shopify_status('00000000-0000-4000-8000-000000000101'), '{"connected":false}'::jsonb, 'but see that nothing is connected');
reset role;

-- The hourly check.
select pg_temp.svc();
select results_eq($$select * from public.claim_shopify_checks(true, 10)$$, $$select null::uuid where false$$, 'a live run never takes the sample store');
select results_eq($$select * from public.claim_shopify_checks(false, 10)$$, $$select null::uuid where false$$,
  'a store just connected waits its hour: a wrong one can be disconnected first');
reset role;
update public.shopify_connections set tried_at = now() - interval '51 minutes';
select pg_temp.svc();
select results_eq($$select * from public.claim_shopify_checks(false, 10)$$, $$values ('00000000-0000-4000-8000-000000000102'::uuid)$$, 'then the store is due');
select results_eq($$select * from public.claim_shopify_checks(false, 10)$$, $$select null::uuid where false$$, 'and then waits its hour');
select throws_ok($$select * from public.claim_shopify_checks(false, 0)$$, '22023', null, 'a limit is needed');
select is(pg_temp.check_store('[{"id":"7001","stock":4,"priceMinor":4500,"currency":"USD"},{"id":"7002","stock":null,"priceMinor":2500,"currency":"EUR"},{"id":"9","stock":1,"priceMinor":null,"currency":null}]',
  jsonb_build_array(jsonb_build_object('id', current_setting('test.code'), 'state', 'active', 'percent', 10, 'startsAt', '2026-01-01T00:00:00Z', 'endsAt', null),
    jsonb_build_object('id', current_setting('test.other'), 'state', 'missing', 'percent', null, 'startsAt', null, 'endsAt', null))),
  '{"products":2,"codes":2}'::jsonb, 'what Shopify said is saved');
reset role;
select results_eq($$select external_id, stock, stock_known, price_minor, compare_at_is_sale from public.products
    where tenant_id = '00000000-0000-4000-8000-000000000102' and source = 'klaviyo' order by external_id$$,
  $$values ('7001', 4, true, 4500, false), ('7002', 0, false, 3000, true)$$,
  'stock always; the price only in the store''s currency; no sale once the price is above it');
select is((select stock from public.products where id = '00000000-0000-4000-8000-000000000302'), 12, 'a product typed in by hand is left alone');
select results_eq($$select code, store_state, store_percent, store_checked_at is not null from public.discount_codes
    where tenant_id = '00000000-0000-4000-8000-000000000102' order by code$$,
  $$values ('SAVE20', 'missing', null::numeric, true), ('WELCOME10', 'active', 10.00, true)$$, 'and what each code does');
select pg_temp.svc();
select throws_ok(format($$select pg_temp.check_store(%L)$$, bad), '23514', null, 'refused stock: ' || bad)
  from unnest(array['{}', '[{"id":"7001"}]', '[{"id":"x","stock":1,"priceMinor":null,"currency":null}]',
    '[{"id":"7001","stock":-1,"priceMinor":null,"currency":null}]', '[{"id":"7001","stock":1,"priceMinor":5,"currency":null}]',
    '[{"id":"7001","stock":1,"priceMinor":null,"currency":null},{"id":"7001","stock":2,"priceMinor":null,"currency":null}]']) bad;
select throws_ok(format($$select pg_temp.check_store('[]', %L)$$, bad), '23514', null, 'refused codes: ' || bad)
  from unnest(array['{}', '[{"id":"x","state":"active","percent":null,"startsAt":null,"endsAt":null}]',
    format('[{"id":"%s","state":"good","percent":null,"startsAt":null,"endsAt":null}]', current_setting('test.code')),
    format('[{"id":"%s","state":"active","percent":200,"startsAt":null,"endsAt":null}]', current_setting('test.code')),
    format('[{"id":"%s","state":"active","percent":null,"startsAt":"soon","endsAt":null}]', current_setting('test.code'))]) bad;
select throws_ok($$select public.record_shopify_check('00000000-0000-4000-8000-000000000102', 99, '[]', '[]')$$, 'PT409', null,
  'an answer from an earlier connection is refused');
reset role;
select pg_temp.usr('00000000-0000-4000-8000-000000000001');
select set_config('test.theirs', public.add_discount_code('00000000-0000-4000-8000-000000000101', 'THEIRS', 10, null)::text, true);
select pg_temp.svc();
select is(pg_temp.check_store(null, jsonb_build_array(jsonb_build_object('id', current_setting('test.theirs'), 'state', 'ended', 'percent', null,
  'startsAt', null, 'endsAt', null))), '{"products":0,"codes":0}'::jsonb, 'another workspace''s code is never changed');
reset role;

-- A refused key: told once, and what only Shopify knew is not trusted.
select pg_temp.svc();
select lives_ok($$select public.expire_shopify_connection('00000000-0000-4000-8000-000000000102', 99)$$, 'a late refusal of an earlier key');
select isnt(pg_temp.opened(), null, 'changes nothing');
select lives_ok($$select public.expire_shopify_connection('00000000-0000-4000-8000-000000000102', 1) from generate_series(1, 2)$$, 'Shopify refuses the key');
select is(pg_temp.opened(), null, 'it is read no more');
reset role;
select is((select count(*) from public.notifications where tenant_id = '00000000-0000-4000-8000-000000000102' and kind = 'connection_health'),
  1::bigint, 'the owner is told once');
select is((select bool_or(stock_known) from public.products where tenant_id = '00000000-0000-4000-8000-000000000102' and source = 'klaviyo'), false,
  'how many are left is no longer known');

-- Connecting again, with Klaviyo connected: the products are read at once.
select pg_temp.usr('00000000-0000-4000-8000-000000000004');
select lives_ok($$select public.set_fixture_connection('00000000-0000-4000-8000-000000000102','klaviyo','connected')$$, 'Klaviyo is connected');
select pg_temp.svc();
select is(pg_temp.connect(payload => '{"clientId":"b","clientSecret":"shpss_for_the_test_0002"}'), 2, 'the owner connects again');
reset role;
select is(pg_temp.secrets('for_the_test_0001') || '/' || pg_temp.secrets('for_the_test_0002'), '0/1', 'only the new key is kept');
select results_eq($$select status, input from public.job_runs where idempotency_key like 'brand.read_catalog:fixture:north-studio.myshopify.com:%'$$,
  $$values ('queued', '{"mode":"fixture"}'::jsonb)$$, 'one read of the products is waiting');
select is((select store_state from public.discount_codes where id = current_setting('test.code')::uuid), 'active', 'the same store still knows its codes');
select pg_temp.svc();
select is(pg_temp.check_store('[{"id":"7001","stock":0,"priceMinor":null,"currency":null}]')->>'products', '1', 'one product is sold out there');
select is(pg_temp.connect('{"shopDomain":"another.myshopify.com"}'), 3, 'another store takes its place');
reset role;
select is((select bool_or(stock_known) from public.products where tenant_id = '00000000-0000-4000-8000-000000000102' and source = 'klaviyo'), false,
  'what the first store had left is forgotten');
select is((select count(*) from public.discount_codes where tenant_id = '00000000-0000-4000-8000-000000000102' and store_state is not null),
  0::bigint, 'and says nothing about codes it was not asked for');

-- Signing in.
select pg_temp.svc();
select throws_ok($$select public.begin_shopify_sign_in('00000000-0000-4000-8000-000000000102','00000000-0000-4000-8000-000000000004','short','{}')$$,
  '23514', null, 'a state must be a hash');
select lives_ok(format($$select public.begin_shopify_sign_in('00000000-0000-4000-8000-000000000102','00000000-0000-4000-8000-000000000004',%L,'{"verifier":"v_for_the_test"}')$$,
  repeat(l, 64)), 'sign-in ' || l) from unnest(array['a','b','c']) l;
select throws_ok($$select public.begin_shopify_sign_in('00000000-0000-4000-8000-000000000102','00000000-0000-4000-8000-000000000004',repeat('d',64),'{}')$$,
  'PT409', null, 'not a fourth in ten minutes');
select is(public.consume_shopify_sign_in('00000000-0000-4000-8000-000000000102','00000000-0000-4000-8000-000000000001',repeat('a',64)), null, 'another person cannot finish it');
select is(public.consume_shopify_sign_in('00000000-0000-4000-8000-000000000102','00000000-0000-4000-8000-000000000004',repeat('a',64))->>'verifier',
  'v_for_the_test', 'the owner finishes it');
select is(public.consume_shopify_sign_in('00000000-0000-4000-8000-000000000102','00000000-0000-4000-8000-000000000004',repeat('a',64)), null, 'once');
reset role;
update public.shopify_sign_ins set expires_at = now() - interval '1 second' where state_hash = repeat('b', 64);
select pg_temp.svc();
select is(public.consume_shopify_sign_in('00000000-0000-4000-8000-000000000102','00000000-0000-4000-8000-000000000004',repeat('b',64)), null, 'and not after ten minutes');
select is(pg_temp.connect(jsonb_build_object('kind', 'sign_in', 'keyHint', null, 'expiresAt', now() + interval '1 minute') , '{"accessToken":"t_for_the_test_1"}'), 4,
  'a sign-in is saved');
select is(pg_temp.opened()->'renew', 'true'::jsonb, 'one that ends within two minutes is renewed by the first to ask');
select is(pg_temp.opened(), '{"busy":true}'::jsonb, 'the next one waits for it');
select throws_ok($$select public.renew_shopify_sign_in('00000000-0000-4000-8000-000000000102', 3, '{}', now() + interval '1 hour')$$, 'PT409', null,
  'an earlier connection renews nothing');
select throws_ok($$select public.renew_shopify_sign_in('00000000-0000-4000-8000-000000000102', 4, '{}', now())$$, '23514', null, 'a renewal must last');
select is(public.renew_shopify_sign_in('00000000-0000-4000-8000-000000000102', 4, '{"accessToken":"t_for_the_test_2"}', now() + interval '1 hour'), 5,
  'the new sign-in is kept, as another revision');
select is((pg_temp.opened()->>'renew') || (pg_temp.opened()->'payload'->>'accessToken'), 'falset_for_the_test_2', 'and used from then on');
select lives_ok($$select public.expire_shopify_connection('00000000-0000-4000-8000-000000000102', 4)$$, 'a run still holding the old one');
select isnt(pg_temp.opened(), null, 'cannot end the new one');
reset role;
-- Sign-ins nobody finished go with the next hourly run, secrets and all.
select is(pg_temp.secrets('v_for_the_test'), 2::bigint, 'two sign-ins were never finished');
update public.shopify_sign_ins set expires_at = now() - interval '1 second';
select pg_temp.svc();
select is((select count(*) from public.claim_shopify_checks(true, 10)), 0::bigint, 'the hourly run');
reset role;
select is((select count(*) from public.shopify_sign_ins) + pg_temp.secrets('v_for_the_test'), 0::bigint, 'deletes them with their secrets');

-- A paused workspace is not read.
update public.tenants set status = 'paused' where id = '00000000-0000-4000-8000-000000000102';
select pg_temp.svc();
select is(pg_temp.opened(), null, 'a paused workspace''s store is not read');
reset role;
update public.tenants set status = 'active' where id = '00000000-0000-4000-8000-000000000102';

-- A catalog read from Shopify.
update public.job_runs set status = 'running', lease_token = '00000000-0000-4000-8000-00000000aaaa', lease_until = now() + interval '1 minute'
  where idempotency_key like 'brand.read_catalog:fixture:north-studio.myshopify.com:%';
create function pg_temp.read_catalog(source text, ref text, extra jsonb default '{}') returns jsonb language sql as $$
  select public.record_catalog_reading((select id from public.job_runs where idempotency_key like 'brand.read_catalog:fixture:north-studio.myshopify.com:%'),
    '00000000-0000-4000-8000-00000000aaaa',
    '[{"externalId":"7001","title":"Vase","url":"https://north-studio.example/products/7001","priceMinor":4500,"currency":"USD","imageUrl":"https://north-studio.example/a.jpg","compareAtMinor":null,"compareAtIsSale":false,"featurable":true,"hiddenReason":null,"units30d":1,"units90d":1,"bestsellerRank":1,"launchedAt":null,"newArrival":false,"stock":4,"variantCount":1}]',
    jsonb_build_array(jsonb_build_object('topic','price_band','statement','Most products cost about $45.00.','value','{"min":45,"max":45,"currency":"USD"}'::jsonb,
      'evidence',jsonb_build_object('ref',ref),'confidence',0.95,'pass','sample','model',null)),
    jsonb_build_object('state','ready','source',source,'currency','USD','currencyCheck','matched','complete',true) || extra, false)
$$;
grant select on public.job_runs to service_role;
select pg_temp.svc();
select throws_ok($$select pg_temp.read_catalog('events','shopify:products')$$, '23514', null, 'only a read of the store cites the store');
select throws_ok($$select pg_temp.read_catalog('shopify','shopify:products')$$, '23514', null, 'a read of the store says which connection it read');
select throws_ok($$select pg_temp.read_catalog('events','klaviyo:events','{"storeRevision":5}')$$, '23514', null, 'and only such a read does');
select throws_ok($$select pg_temp.read_catalog('shopify','shopify:products','{"storeRevision":4}')$$, 'PT409', null,
  'a read of an earlier connection saves nothing');
select is(pg_temp.read_catalog('shopify','shopify:products','{"storeRevision":5}')->>'products', '1', 'the store''s products are saved');
reset role;
select is((select store_domain from public.catalog_status where tenant_id = '00000000-0000-4000-8000-000000000102'), 'north-studio.myshopify.com',
  'with the store they came from');
select throws_ok($$update public.catalog_status set store_domain = null where tenant_id = '00000000-0000-4000-8000-000000000102'$$, '23514', null,
  'a Shopify catalog always names its store');
select results_eq($$select external_id, retired_at is not null, stock_known from public.products
    where tenant_id = '00000000-0000-4000-8000-000000000102' and source = 'klaviyo' order by 1$$,
  $$values ('7001', false, true), ('7002', true, false)$$, 'what the store no longer has is retired');

-- Disconnecting deletes the key and what only Shopify knew.
select pg_temp.usr('00000000-0000-4000-8000-000000000004');
select lives_ok($$select public.disconnect_shopify('00000000-0000-4000-8000-000000000102')$$, 'the owner disconnects');
select is(public.shopify_status('00000000-0000-4000-8000-000000000102'), '{"connected":false}'::jsonb, 'nothing is connected');
reset role;
select results_eq($$select status, input from public.job_runs where idempotency_key like 'brand.read_catalog:fixture:klaviyo:%'$$,
  $$values ('queued', '{"mode":"fixture"}'::jsonb)$$, 'the products are read again at once, from Klaviyo');
-- A read that began before it was disconnected ends after it.
update public.job_runs set status = 'running', lease_token = '00000000-0000-4000-8000-00000000aaaa', lease_until = now() + interval '1 minute'
  where idempotency_key like 'brand.read_catalog:fixture:north-studio.myshopify.com:%';
select pg_temp.svc();
select throws_ok($$select pg_temp.read_catalog('shopify','shopify:products','{"storeRevision":5}')$$, 'PT409', null,
  'a read that ends after disconnecting saves nothing');
reset role;
select is(pg_temp.secrets('for_the_test'), 0::bigint, 'every key, sign-in and state is deleted with it');
select is((select bool_or(stock_known) from public.products where tenant_id = '00000000-0000-4000-8000-000000000102' and source = 'klaviyo'), false,
  'how many are left is no longer known');
select is((select count(*) from public.products where tenant_id = '00000000-0000-4000-8000-000000000102' and source = 'klaviyo'), 2::bigint, 'the products stay');

-- Deleting the workspace's row deletes its key.
select pg_temp.svc();
select lives_ok($$select pg_temp.connect(payload => '{"clientId":"b","clientSecret":"shpss_for_the_test_0009"}')$$, 'connected once more');
reset role;
select is(pg_temp.secrets('for_the_test'), 1::bigint, 'one key is kept');
delete from public.shopify_connections where tenant_id = '00000000-0000-4000-8000-000000000102';
select is(pg_temp.secrets('for_the_test'), 0::bigint, 'and goes with its row, however that goes');

select * from finish();
rollback;
