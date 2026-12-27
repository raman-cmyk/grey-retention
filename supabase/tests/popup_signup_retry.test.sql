begin;
select plan(14);

-- POP-UX-201: sign-ups that wait for Klaviyo. Workspace 101: owner ...01.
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
    'sms',jsonb_build_object('enabled',false),'success',jsonb_build_object('showCode',true))
$$;

select ok(not bool_or(has_function_privilege(r,f,'execute')),'browser roles cannot run '||f)
  from unnest(array['public.claim_popup_signups(integer)','public.popup_signups_waiting()']) f,
    unnest(array['anon','authenticated']) r group by f;

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select null from (select set_config('test.pop',public.create_brand_popup('00000000-0000-4000-8000-000000000101',
  '7b0c2f4e-9a51-4c3e-8d2a-0f6b1e9c4a01','Waiting popup','{}')::text,true)) x;
select null from (select public.go_live_brand_popup('00000000-0000-4000-8000-000000000101',
  current_setting('test.pop')::uuid,1,pg_temp.payload(),
  array(select id from public.brand_popups where tenant_id='00000000-0000-4000-8000-000000000101'
    and status='published' and id<>current_setting('test.pop')::uuid))) x;

reset role;
delete from public.popup_signups;
insert into public.popup_signups(tenant_id,popup_id,submission_id,email,email_hash,email_consent,consent_text,origin,ip_hash,
  revision,list_id,state,state_detail,attempts,created_at,updated_at)
select '00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid,gen_random_uuid(),v.email,
  md5(v.email)||md5(v.email),true,'I agree to get emails.','https://shop.example.com',md5('ip')||md5('ip'),1,v.list,v.state,v.detail,
  v.attempts,now()-v.age,now()-v.quiet
from (values
  ('due@example.com','LIST1','failed','Not sent yet: Klaviyo did not answer.',1,interval '1 hour',interval '1 hour'),
  ('held@example.com','LIST1','held','Kept in GROS.',0,interval '1 hour',interval '1 hour'),
  ('soon@example.com','LIST1','failed','Not sent yet: Klaviyo did not answer.',3,interval '1 hour',interval '5 minutes'),
  ('refused@example.com','LIST1','failed','Not sent: Klaviyo refused the sign-up.',1,interval '1 hour',interval '1 hour'),
  ('old@example.com','LIST1','held','Kept in GROS.',0,interval '15 days',interval '15 days'),
  ('nolist@example.com',null,'held','Kept in GROS.',0,interval '1 hour',interval '1 hour'),
  ('sent@example.com','LIST1','requested','Sent.',1,interval '1 hour',interval '1 hour')
) v(email,list,state,detail,attempts,age,quiet);

delete from public.workspace_connections where tenant_id='00000000-0000-4000-8000-000000000101' and provider='klaviyo';
set local role service_role;
select set_config('request.jwt.claims','{}',true);
select throws_ok('select public.claim_popup_signups(10)','42501',null,'claiming needs the server''s own role in the token');
select pg_temp.as_worker();
select is(public.claim_popup_signups(10),'[]'::jsonb,'nothing is claimed while Klaviyo is not connected');
select is((select (e->>'connected')::boolean from jsonb_array_elements(public.popup_signups_waiting()) e
  where e->>'popupId'=current_setting('test.pop')),false,'the waiting count says Klaviyo is not connected');
select is((select (e->>'waiting')::integer from jsonb_array_elements(public.popup_signups_waiting()) e
  where e->>'popupId'=current_setting('test.pop')),4,'recent sign-ups with a list wait');

reset role;
insert into public.workspace_connections(tenant_id,provider,mode,status,fixture_account)
values ('00000000-0000-4000-8000-000000000101','klaviyo','live','connected','fixture:signup-retry');
set local role service_role;
create temporary table claimed as select e from jsonb_array_elements(public.claim_popup_signups(10)) e;
select is((select array_agg(e->>'email' order by e->>'email') from claimed),array['due@example.com','held@example.com'],
  'only due ones are claimed: not too soon, refused for good, older than 14 days, without a list or already sent');
select is(public.claim_popup_signups(10),'[]'::jsonb,'a claimed one is not claimed again right away');
select lives_ok(format('select public.finish_popup_signup(%L,%L,%L)',(select e->>'id' from claimed where e->>'email'='due@example.com'),
  'requested','Sent.'),'a sent one is recorded');
select is((select (e->>'waiting')::integer from jsonb_array_elements(public.popup_signups_waiting()) e
  where e->>'popupId'=current_setting('test.pop')),3,'a sent one no longer waits');

select ok(public.raise_popup_alert('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid,'signups_waiting','none',
  '3 new emails are safe in GROS.'),'the team is told');
select ok(not public.raise_popup_alert('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid,'signups_waiting','none',
  '3 new emails are safe in GROS.'),'only once while it is open');
reset role;
update public.popup_signups set state='requested' where popup_id=current_setting('test.pop')::uuid;
set local role service_role;
select is((select (e->>'waiting')::integer from jsonb_array_elements(public.popup_signups_waiting()) e
  where e->>'popupId'=current_setting('test.pop')),0,'an open alert with nothing waiting is listed so it can close');
select is(public.resolve_popup_alerts(current_setting('test.pop')::uuid,array['signups_waiting']),1,'and it closes');
select * from finish();
rollback;
