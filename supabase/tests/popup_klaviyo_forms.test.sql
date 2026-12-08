begin;
select plan(10);

-- POP-001: the Klaviyo form a popup became. Workspace 101 (owner ...01,
-- staff ...05), workspace 102 (owner ...04).
create function pg_temp.as_user(sub text) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',sub,'role','authenticated')::text,true)
$$;

select has_column('public','brand_popups','klaviyo_form_id','the form id column exists');
select is((select column_default from information_schema.columns where table_schema='public' and table_name='brand_popups' and column_name='klaviyo_state'),
  '''none''::text','a popup starts with no Klaviyo form');
select ok(not has_function_privilege('anon','public.set_popup_klaviyo_form(uuid,uuid,text,text,text)','execute'),'anonymous visitors cannot record a push');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select lives_ok($$select public.create_brand_popup('00000000-0000-4000-8000-000000000101','7b0c2f4e-9a51-4c3e-8d2a-0f6b1e9c4a01','Klaviyo form test','{}'::jsonb)$$,
  'the owner makes a popup');
create temp table t_popup as select id from public.brand_popups where tenant_id='00000000-0000-4000-8000-000000000101' and name='Klaviyo form test';

select lives_ok($$select public.set_popup_klaviyo_form('00000000-0000-4000-8000-000000000101',(select id from t_popup),'AbC123','live','Published in Klaviyo.')$$,
  'the owner records a successful push');
select is((select klaviyo_form_id||' '||klaviyo_state from public.brand_popups where id=(select id from t_popup)),'AbC123 live','and the row remembers the form and the state');
select lives_ok($$select public.set_popup_klaviyo_form('00000000-0000-4000-8000-000000000101',(select id from t_popup),null,'off','Taken offline.')$$,
  'a later push without a form id keeps the known id');
select is((select klaviyo_form_id||' '||klaviyo_state from public.brand_popups where id=(select id from t_popup)),'AbC123 off','and only the state changes');

-- Staff and other workspaces are refused.
select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
select throws_ok($$select public.set_popup_klaviyo_form('00000000-0000-4000-8000-000000000101',(select id from t_popup),'X','live','x')$$,'42501','Access denied','staff cannot record a push');
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select throws_ok($$select public.set_popup_klaviyo_form('00000000-0000-4000-8000-000000000101',(select id from t_popup),'X','live','x')$$,'42501','Access denied','another workspace cannot either');

select * from finish();
rollback;
