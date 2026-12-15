begin;
select plan(29);

-- POP-AUTO-104: live monitoring. Workspace 101: owner ...01. Workspace
-- 102: owner ...04. The seed publishes the nine-card style.
create function pg_temp.as_user(sub text) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',sub,'role','authenticated')::text,true)
$$;
create function pg_temp.as_worker() returns void language sql as $$
  select set_config('request.jwt.claims','{"role":"service_role"}',true)
$$;
-- Live by email (GROS's welcome email on).
create function pg_temp.payload() returns jsonb language sql as $$
  select jsonb_build_object('markup','<div class="gros-root">Hi</div>','styles','.gros-root{color:red}',
    'display',jsonb_build_object('delaySeconds',5),'origins',jsonb_build_array('https://shop.example.com'),
    'claimsDiscount',false,'reward',null,'list',jsonb_build_object('id','LIST1','optIn','single'),
    'sms',jsonb_build_object('enabled',false),'success',jsonb_build_object('showCode',false))
$$;
create function pg_temp.live() returns jsonb language sql as $$
  select public.popup_worker_read('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid)->'popup'
$$;
create function pg_temp.open_alerts() returns integer language sql as $$
  select count(*)::integer from public.popup_alerts where popup_id = current_setting('test.pop')::uuid and open
$$;

select ok(not has_table_privilege('authenticated','public.popup_alerts','insert'),'members cannot write alerts');
select ok(not bool_or(has_function_privilege('authenticated',f,'execute')),'members cannot run the monitor''s commands')
  from unnest(array['public.raise_popup_alert(uuid,uuid,text,text,text)','public.resolve_popup_alerts(uuid,text[])',
    'public.pause_popup_for_safety(uuid,uuid)','public.revert_popup_revision(uuid,uuid,integer,integer,jsonb)',
    'public.popup_monitor_signals(uuid,uuid)','public.popup_worker_revision(uuid,uuid,integer)',
    'public.show_popup_code_on_screen(uuid,uuid,integer,jsonb)']) f;

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select null from (select set_config('test.pop',public.create_brand_popup('00000000-0000-4000-8000-000000000101',
  '7b0c2f4e-9a51-4c3e-8d2a-0f6b1e9c4a01','Monitored popup','{}')::text,true)) x;
select null from (select public.go_live_brand_popup('00000000-0000-4000-8000-000000000101',
  current_setting('test.pop')::uuid,1,pg_temp.payload(),
  array(select id from public.brand_popups where tenant_id='00000000-0000-4000-8000-000000000101'
    and status='published' and id<>current_setting('test.pop')::uuid))) x;

set local role service_role;
select set_config('request.jwt.claims','{}',true);
select throws_ok(format('select public.popup_monitor_signals(%L,%L)','00000000-0000-4000-8000-000000000101',current_setting('test.pop')),
  '42501',null,'the monitor''s reads need the server''s own role in the token');
select pg_temp.as_worker();
select is(public.popup_monitor_signals('00000000-0000-4000-8000-000000000102',current_setting('test.pop')::uuid),null,
  'another workspace''s popup is not read');
select is((public.popup_monitor_signals('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid)->>'viewsDay')::integer,0,
  'the monitor reads the day''s views');
select is(public.raise_popup_alert('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid,
  'not_showing','none','Your popup isn''t showing on your store.'),true,'an alert is raised');
select is(public.raise_popup_alert('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid,
  'not_showing','none','Again.'),false,'and not again while it is open');
select is(public.resolve_popup_alerts(current_setting('test.pop')::uuid,array['not_showing']),1,'it closes when the problem clears');
select is(public.raise_popup_alert('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid,
  'not_showing','none','Back again.'),true,'and can be raised when it comes back');
select is(public.revert_popup_revision('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid,1,0,pg_temp.payload()),
  false,'only a change GROS made can be put back');

-- The welcome email was turned off in Klaviyo: the code shows on screen again.
select null from (select set_config('test.run',public.start_popup_test('00000000-0000-4000-8000-000000000101',
  current_setting('test.pop')::uuid,'timing',1,'{"display":{}}','Timing',
  '{"markup":"<div class=\"gros-root\">E</div>","styles":"","display":{}}')::text,true)) x;
select throws_ok(format('select public.show_popup_code_on_screen(%L,%L,1,%L)','00000000-0000-4000-8000-000000000101',
  current_setting('test.pop'),(pg_temp.payload()||'{"success":{"showCode":true},"list":{"id":"LIST2","optIn":"single"}}')::text),
  '23514',null,'only the code delivery may change');
select is(public.show_popup_code_on_screen('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid,1,
  pg_temp.payload()||'{"success":{"showCode":true}}'),true,'the live popup shows its code on screen again');
select is(pg_temp.live()->'published_payload'->'success','{"showCode":true}'::jsonb,'the same version, now with the code on screen');
select is((select status from public.popup_tests where id=current_setting('test.run')::uuid),'stopped',
  'its running test stops (its second version was built for email)');
select is(public.show_popup_code_on_screen('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid,1,
  pg_temp.payload()||'{"success":{"showCode":true}}'),false,'and only once');

-- A change GROS made (a won test) is put back on the same terms.
select null from (select set_config('test.t',public.start_popup_test('00000000-0000-4000-8000-000000000101',
  current_setting('test.pop')::uuid,'headline',1,'{"values":{"heading":"B"}}','Headline: B',
  '{"markup":"<div class=\"gros-root\">B</div>","styles":"","display":{}}')::text,true)) x;
select is(public.finish_popup_test(current_setting('test.t')::uuid,'won',0.99,0.5,'The new version got more sign-ups.',
  pg_temp.live()->'content',pg_temp.live()->'published_payload'),true,'a test wins (revision 2)');
select is(public.revert_popup_revision('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid,2,1,
  pg_temp.live()->'published_payload'),true,'the version before GROS''s change is put back');
select is((pg_temp.live()->>'published_revision')::integer,3,'as a new live version');
select is(public.revert_popup_revision('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid,3,2,
  pg_temp.live()->'published_payload'),false,'only once');
select is(pg_temp.open_alerts(),1,'a version GROS put back does not close the open problem (no second notice)');

select is(public.pause_popup_for_safety('00000000-0000-4000-8000-000000000102',current_setting('test.pop')::uuid),false,
  'another workspace''s popup is never paused');
select is(public.pause_popup_for_safety('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid),true,
  'a popup whose offer ended is paused');
select is(public.pause_popup_for_safety('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid),false,
  'pausing twice changes nothing');
select is(public.raise_popup_alert('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid,
  'offer_ended','paused','GROS paused it.'),true,'the owner is told it was paused');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select is(pg_temp.open_alerts(),2,'the owner sees the open alerts');
select is((select count(*)::integer from public.notifications where kind='popup_alert' and entity_id=current_setting('test.pop')::uuid),3,
  'each alert is a notice in GROS, linked to the popup');
select lives_ok(format('select public.set_brand_popup_status(%L,%L,%L)','00000000-0000-4000-8000-000000000101',
  current_setting('test.pop'),'resume'),'the owner puts it live again');
select is(pg_temp.open_alerts(),0,'and its open alerts close');
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select is((select count(*)::integer from public.popup_alerts where popup_id=current_setting('test.pop')::uuid),0,
  'another workspace sees none of it');

select * from finish();
rollback;
