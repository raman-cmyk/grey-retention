begin;
select plan(13);

-- POP-AUTO-104: live monitoring. Workspace 101: owner ...01. Workspace
-- 102: owner ...04. The seed publishes the nine-card style.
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

select ok(not has_table_privilege('authenticated','public.popup_alerts','insert'),'members cannot write alerts');
select ok(not bool_or(has_function_privilege('authenticated',f,'execute')),'members cannot run the monitor''s commands')
  from unnest(array['public.raise_popup_alert(uuid,uuid,text,text,text)','public.resolve_popup_alerts(uuid,text[])',
    'public.pause_popup_for_safety(uuid,uuid)','public.revert_popup_revision(uuid,uuid,integer,integer,jsonb)',
    'public.popup_monitor_signals(uuid)']) f;

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select null from (select set_config('test.pop',public.create_brand_popup('00000000-0000-4000-8000-000000000101',
  '7b0c2f4e-9a51-4c3e-8d2a-0f6b1e9c4a01','Monitored popup','{}')::text,true)) x;
select null from (select public.go_live_brand_popup('00000000-0000-4000-8000-000000000101',
  current_setting('test.pop')::uuid,1,pg_temp.payload(),true)) x;

set local role service_role;
select pg_temp.as_worker();
select is((public.popup_monitor_signals(current_setting('test.pop')::uuid)->>'viewsDay')::integer,0,'the monitor reads the day''s views');
select is(public.raise_popup_alert('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid,
  'not_showing','none','Your popup isn''t showing on your store.'),true,'an alert is raised');
select is(public.raise_popup_alert('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid,
  'not_showing','none','Again.'),false,'and not again while it is open');
select is(public.resolve_popup_alerts(current_setting('test.pop')::uuid,array['not_showing']),1,'it closes when the problem clears');
select is(public.raise_popup_alert('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid,
  'not_showing','none','Back again.'),true,'and can be raised when it comes back');
select is(public.revert_popup_revision('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid,1,0,pg_temp.payload()),
  false,'only a change GROS made can be put back');
select is(public.pause_popup_for_safety('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid),true,
  'a popup whose offer ended is paused');
select is(public.pause_popup_for_safety('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid),false,
  'pausing twice changes nothing');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select is((select count(*)::integer from public.popup_alerts where popup_id=current_setting('test.pop')::uuid and open),1,
  'the owner sees the open alert');
select is((select count(*)::integer from public.notifications where kind='popup_alert' and entity_id=current_setting('test.pop')::uuid),2,
  'each alert is a notice in GROS, linked to the popup');
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select is((select count(*)::integer from public.popup_alerts where popup_id=current_setting('test.pop')::uuid),0,
  'another workspace sees none of it');

select * from finish();
rollback;
