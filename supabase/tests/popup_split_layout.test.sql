begin;
select plan(17);

-- POP-SPLIT-001: the phone number from the popup's own page joins the
-- sign-up the same visit made. Workspace 101: owner ...01.
create function pg_temp.as_user(sub text) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',sub,'role','authenticated')::text,true)
$$;
create function pg_temp.as_worker() returns void language sql as $$
  select set_config('request.jwt.claims','{"role":"service_role"}',true)
$$;
create function pg_temp.payload(sms boolean) returns jsonb language sql as $$
  select jsonb_build_object('markup','<div class="gros-root">Hi</div>','styles','.gros-root{color:red}',
    'display',jsonb_build_object('delaySeconds',5),'origins',jsonb_build_array('https://shop.example.com'),
    'claimsDiscount',false,'reward',null,'list',jsonb_build_object('id','LIST1','optIn','single'),
    'sms',jsonb_build_object('enabled',sms))
$$;
create function pg_temp.hash(email text) returns text language sql as $$ select md5(email)||md5(email) $$;
create function pg_temp.signup(submission text, email text) returns jsonb language sql as $$
  select public.record_popup_signup(current_setting('test.pub'), submission::uuid, email, pg_temp.hash(email), null, false,
    'I agree to get emails.', null, 'https://shop.example.com', md5(email)||md5(email), '[]'::jsonb)
$$;
create function pg_temp.phone(submission text, email text, phone text, words text default 'I agree to get texts.',
  origin text default 'https://shop.example.com') returns jsonb language sql as $$
  select public.add_popup_signup_phone(current_setting('test.pub'), submission::uuid, pg_temp.hash(email), phone, words, origin)
$$;

select is((select array_agg(slug order by updated_at desc) from public.popup_templates
  where slug in ('pick-a-card','quick-quiz','welcome-offer') and status='published' and published_version=1),
  array['pick-a-card','quick-quiz','welcome-offer'],'the three styles are published, in their order');
select is((select count(*)::integer from public.popup_template_versions v join public.popup_templates t on t.id=v.template_id
  where t.slug in ('pick-a-card','quick-quiz','welcome-offer') and v.compiled->>'layout'='split'),3,'each in the split layout');
select ok(not bool_or(has_function_privilege(r,'public.add_popup_signup_phone(text,uuid,text,text,text,text)','execute')),
  'browser roles cannot add a phone number') from unnest(array['anon','authenticated']) r;

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select null from (select set_config('test.pop',public.create_brand_popup('00000000-0000-4000-8000-000000000101',
  (select id from public.popup_templates where slug='pick-a-card'),'Card pick','{}')::text,true)) x;
select null from (select public.publish_brand_popup('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid,1,
  pg_temp.payload(true))) x;
reset role;
select null from (select set_config('test.pub',(select public_id from public.brand_popups where id=current_setting('test.pop')::uuid),true)) x;

set local role service_role;
select set_config('request.jwt.claims','{}',true);
select throws_ok($$select pg_temp.phone('00000000-0000-4000-8000-0000000071a1','ana@example.com','+15551234567')$$,'42501',null,
  'it needs the server''s own role');
select pg_temp.as_worker();
select null from (select set_config('test.ana',pg_temp.signup('00000000-0000-4000-8000-0000000071a1','ana@example.com')::text,true)) x;
select is(current_setting('test.ana')::jsonb->>'new','true','the email is saved first');
select null from (select public.finish_popup_signup((current_setting('test.ana')::jsonb->>'id')::uuid,'requested','Sent.')) x;
select is(pg_temp.phone('00000000-0000-4000-8000-0000000071a9','ana@example.com','+15551234567'),'{"added":false,"sent":false}'::jsonb,
  'another visit cannot add a number to it');
select is(pg_temp.phone('00000000-0000-4000-8000-0000000071a1','eve@example.com','+15551234567'),'{"added":false,"sent":false}'::jsonb,
  'nor another email address');
select throws_ok($$select pg_temp.phone('00000000-0000-4000-8000-0000000071a1','ana@example.com','+15551234567','')$$,'23514',null,
  'no number without the words the visitor agreed to');
select throws_ok($$select pg_temp.phone('00000000-0000-4000-8000-0000000071a1','ana@example.com','+15551234567','Ok','https://evil.example.com')$$,
  '42501',null,'only from an allowed website');
select throws_ok($$select pg_temp.phone('00000000-0000-4000-8000-0000000071a1','ana@example.com','12')$$,'23514',null,'only a real number');
select is(pg_temp.phone('00000000-0000-4000-8000-0000000071a1','ana@example.com','+15551234567'),'{"added":true,"sent":true}'::jsonb,
  'the same visit adds its number; the email was already sent');
reset role;
select is((select row(phone,sms_consent,sms_consent_text,state)::text from public.popup_signups where email='ana@example.com'),
  row('+15551234567',true,'I agree to get texts.','received')::text,'kept with its consent, and due to be sent');
set local role service_role;
select is(pg_temp.phone('00000000-0000-4000-8000-0000000071a1','ana@example.com','+15557654321')->>'added','false','only once');
select null from (select public.finish_popup_signup((current_setting('test.ana')::jsonb->>'id')::uuid,'requested','Sent.')) x;
reset role;
select is((select state from public.popup_signups where email='ana@example.com'),'requested','and can be finished again');
set local role service_role;

select null from (select pg_temp.signup('00000000-0000-4000-8000-0000000071a2','ben@example.com')) x;
select is(pg_temp.phone('00000000-0000-4000-8000-0000000071a2','ben@example.com','+447700900123'),'{"added":true,"sent":false}'::jsonb,
  'an email that still waits is sent together with its number');
select null from (select pg_temp.signup('00000000-0000-4000-8000-0000000071a3','cy@example.com')) x;
reset role;
update public.popup_signups set created_at=now()-interval '2 hours' where email='cy@example.com';
set local role service_role;
select is(pg_temp.phone('00000000-0000-4000-8000-0000000071a3','cy@example.com','+15551234567')->>'added','false','not to an old sign-up');
reset role;
update public.brand_popups set published_payload=jsonb_set(published_payload,'{sms,enabled}','false') where id=current_setting('test.pop')::uuid;
set local role service_role;
select throws_ok($$select pg_temp.phone('00000000-0000-4000-8000-0000000071a3','cy@example.com','+15551234567')$$,'23514',null,
  'not when the popup does not ask for a phone');
select * from finish();
rollback;
