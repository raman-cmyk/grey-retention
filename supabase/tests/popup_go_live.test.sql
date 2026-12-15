begin;
select plan(20);

-- POP-AUTO-101: one live popup per store. Workspace 101: owner ...01,
-- staff ...05. Workspace 102: owner ...04. The seed publishes the
-- nine-card style.
create function pg_temp.as_user(sub text) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',sub,'role','authenticated')::text,true)
$$;
create function pg_temp.payload() returns jsonb language sql as $$
  select jsonb_build_object('markup','<div class="gros-root">Hi</div>','styles','.gros-root{color:red}',
    'display',jsonb_build_object('delaySeconds',5),'origins',jsonb_build_array('https://shop.example.com'),
    'claimsDiscount',false,'reward',null,'list',jsonb_build_object('id','LIST1','optIn','single'),
    'sms',jsonb_build_object('enabled',false))
$$;
-- The store's live popups other than this one (what Replace confirms).
create function pg_temp.live_others(p text) returns uuid[] language sql as $$
  select coalesce(array_agg(id order by id), '{}') from public.brand_popups
  where tenant_id='00000000-0000-4000-8000-000000000101' and status='published' and id<>p::uuid
$$;

select ok(not has_function_privilege('anon','public.go_live_brand_popup(uuid,uuid,integer,jsonb,uuid[])','execute'),
  'anonymous visitors cannot go live');
select ok(has_function_privilege('authenticated','public.go_live_brand_popup(uuid,uuid,integer,jsonb,uuid[])','execute'),
  'signed-in members may call it (the function checks the role)');
select ok(not has_table_privilege('authenticated','public.popup_signup_lists','insert'),'members cannot write list claims');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select null from (select set_config('test.first',public.create_brand_popup('00000000-0000-4000-8000-000000000101',
  '7b0c2f4e-9a51-4c3e-8d2a-0f6b1e9c4a01','Go-live first','{}')::text,true)) x;
select null from (select set_config('test.second',public.create_brand_popup('00000000-0000-4000-8000-000000000101',
  '7b0c2f4e-9a51-4c3e-8d2a-0f6b1e9c4a01','Go-live second','{}')::text,true)) x;
-- Start from this popup alone being live (replacing whatever was live).
select null from (select public.go_live_brand_popup('00000000-0000-4000-8000-000000000101',
  current_setting('test.first')::uuid,1,pg_temp.payload(),pg_temp.live_others(current_setting('test.first')))) x;

select is((select status from public.brand_popups where id=current_setting('test.first')::uuid),'published',
  'going live publishes the popup');
select is((select count(*)::integer from public.brand_popups where tenant_id='00000000-0000-4000-8000-000000000101'
  and status='published'),1,'replacing leaves exactly one live popup in the store');

select throws_ok(format('select public.go_live_brand_popup(%L,%L,1,%L::jsonb)','00000000-0000-4000-8000-000000000101',
  current_setting('test.second'),pg_temp.payload()),'PT409',null,'a second live popup needs the owner''s Replace');
select throws_ok(format('select public.go_live_brand_popup(%L,%L,1,%L::jsonb,%L::uuid[])','00000000-0000-4000-8000-000000000101',
  current_setting('test.second'),pg_temp.payload(),array[gen_random_uuid()]),'PT409',null,
  'Replace pauses only the popups the owner saw: another set is refused');
select is((select status from public.brand_popups where id=current_setting('test.second')::uuid),'draft',
  'a refused go-live changes nothing');
select throws_ok(format('select public.publish_brand_popup(%L,%L,1,%L::jsonb)','00000000-0000-4000-8000-000000000101',
  current_setting('test.second'),pg_temp.payload()),'PT409',null,'the older publish command keeps one live popup too');

select is((public.go_live_brand_popup('00000000-0000-4000-8000-000000000101',current_setting('test.second')::uuid,1,
  pg_temp.payload(),array[current_setting('test.first')::uuid])->'paused'->0->>'name'),'Go-live first','Replace says which popup it paused');
select is((select string_agg(name||' '||status,', ' order by name) from public.brand_popups
  where id in (current_setting('test.first')::uuid,current_setting('test.second')::uuid)),
  'Go-live first paused, Go-live second published','Replace pauses the old popup and publishes the new one');

select throws_ok(format('select public.set_brand_popup_status(%L,%L,%L)','00000000-0000-4000-8000-000000000101',
  current_setting('test.first'),'resume'),'PT409',null,'resuming a paused popup is refused while another is live');
select lives_ok(format('select public.set_brand_popup_status(%L,%L,%L)','00000000-0000-4000-8000-000000000101',
  current_setting('test.second'),'pause'),'pausing the live popup still works');
select lives_ok(format('select public.set_brand_popup_status(%L,%L,%L)','00000000-0000-4000-8000-000000000101',
  current_setting('test.first'),'resume'),'with nothing else live, resume works again');

select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
select throws_ok(format('select public.go_live_brand_popup(%L,%L,1,%L::jsonb)','00000000-0000-4000-8000-000000000101',
  current_setting('test.second'),pg_temp.payload()),'42501',null,'staff cannot go live');
select throws_ok($$select public.claim_popup_signup_list('00000000-0000-4000-8000-000000000101')$$,'42501',null,
  'staff cannot claim the sign-up list');

select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select throws_ok(format('select public.go_live_brand_popup(%L,%L,1,%L::jsonb)','00000000-0000-4000-8000-000000000101',
  current_setting('test.second'),pg_temp.payload()),'42501',null,'another workspace cannot go live with this popup');

select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select null from (select set_config('test.claim',public.claim_popup_signup_list('00000000-0000-4000-8000-000000000101')::text,true)) x;
select is(public.claim_popup_signup_list('00000000-0000-4000-8000-000000000101'),null,
  'a second Go live never makes a second list while the first is being made');
select is(public.finish_popup_signup_list('00000000-0000-4000-8000-000000000101',gen_random_uuid(),'LstNew'),false,
  'only the claim''s own token records the list');
select is(public.finish_popup_signup_list('00000000-0000-4000-8000-000000000101',current_setting('test.claim')::uuid,'LstNew'),true,
  'the made list is recorded once');

select * from finish();
rollback;
