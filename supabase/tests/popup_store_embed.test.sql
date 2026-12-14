begin;
select plan(17);

-- POP-AUTO-102: one embed line per store, and the welcome flow GROS makes
-- once per list. Workspace 101: owner ...01, staff ...05. Workspace 102:
-- owner ...04. The seed publishes the nine-card style.
create function pg_temp.as_user(sub text) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',sub,'role','authenticated')::text,true)
$$;
create function pg_temp.as_worker() returns void language sql as $$
  select set_config('request.jwt.claims','{"role":"service_role"}',true)
$$;
create function pg_temp.payload() returns jsonb language sql as $$
  select jsonb_build_object('markup','<div class="gros-root">Hi</div>','styles','.gros-root{color:red}',
    'display',jsonb_build_object('delaySeconds',5),'origins',jsonb_build_array('https://shop.example.com'),
    'claimsDiscount',false,'reward',null,'list',jsonb_build_object('id','LIST1','optIn','single'),
    'sms',jsonb_build_object('enabled',false))
$$;

select ok(not bool_or(has_table_privilege(r,t,p)),'browser roles cannot write '||t)
  from unnest(array['public.popup_store_embeds','public.popup_welcome_flows']) t,
    unnest(array['anon','authenticated']) r, unnest(array['insert','update','delete']) p group by t;
select ok(bool_and(relrowsecurity),'row level security is on') from pg_class
  where oid in ('public.popup_store_embeds'::regclass,'public.popup_welcome_flows'::regclass);
select ok(not has_function_privilege('anon','public.popup_store_config(text,text)','execute'),'anonymous visitors cannot read store config directly');
select ok(not has_function_privilege('authenticated','public.popup_store_config(text,text)','execute'),'members cannot call the storefront read');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select null from (select set_config('test.embed',public.popup_store_embed('00000000-0000-4000-8000-000000000101')->>'publicId',true)) x;
select matches(current_setting('test.embed'),'^gs_[a-f0-9]{32}$','the store gets a random embed id');
select is(public.popup_store_embed('00000000-0000-4000-8000-000000000101')->>'publicId',current_setting('test.embed'),
  'the same store keeps the same id');
select null from (select set_config('test.pop',public.create_brand_popup('00000000-0000-4000-8000-000000000101',
  '7b0c2f4e-9a51-4c3e-8d2a-0f6b1e9c4a01','Store embed popup','{}')::text,true)) x;
select null from (select public.go_live_brand_popup('00000000-0000-4000-8000-000000000101',
  current_setting('test.pop')::uuid,1,pg_temp.payload(),true)) x;

select pg_temp.as_worker();
set local role service_role;
select is(public.popup_store_config(current_setting('test.embed'),'https://shop.example.com')->>'popup',
  current_setting('test.pop'),'the storefront gets the store''s live popup');
select is(public.popup_store_config(current_setting('test.embed'),'https://other.example.com'),null,
  'a website the popup does not allow gets nothing');
select is(public.popup_store_config('gs_'||repeat('0',32),'https://shop.example.com'),null,'an unknown store gets nothing');
select isnt((select installed_seen_at from public.popup_store_embeds where public_id=current_setting('test.embed')),null,
  'the store''s website is recorded as seen');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select is(public.claim_popup_welcome_flow('00000000-0000-4000-8000-000000000101','LIST1','WELCOME10'),true,
  'the first claim makes the welcome flow');
select is(public.claim_popup_welcome_flow('00000000-0000-4000-8000-000000000101','LIST1','WELCOME10'),false,
  'a second claim never makes a second flow');
select lives_ok($$select public.set_popup_welcome_flow('00000000-0000-4000-8000-000000000101','LIST1','Flw1','Tpl1','draft','')$$,
  'the made draft is recorded');
select is((select state||' '||flow_id from public.popup_welcome_flows where list_id='LIST1'),'draft Flw1','it is a draft until the owner turns it on');

select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
select throws_ok($$select public.claim_popup_welcome_flow('00000000-0000-4000-8000-000000000101','LIST2','WELCOME10')$$,
  '42501',null,'staff cannot make welcome flows');
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select is((select count(*)::integer from public.popup_welcome_flows where tenant_id='00000000-0000-4000-8000-000000000101'),0,
  'another workspace sees none of it');

select * from finish();
rollback;
