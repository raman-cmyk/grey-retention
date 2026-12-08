begin;
select plan(14);

-- POP-001 first-party data: questions before the sign-up. Workspace 101
-- (owner ...01, staff ...05), workspace 102 (owner ...04). The seed adds
-- the "Ask first" style, published, beside the nine-card one.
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
    'sms',jsonb_build_object('enabled',false),
    'questions',jsonb_build_array(
      jsonb_build_object('text','Who are you shopping for today?','options',jsonb_build_array('Myself','A gift','Both')),
      jsonb_build_object('text','How did you find us?','options',jsonb_build_array('Search','A friend'))))
$$;
create function pg_temp.signup(id text, submission text, email text, answers jsonb, ip text default 'ip-1') returns jsonb language sql as $$
  select public.record_popup_signup(id, submission::uuid, email, md5(lower(email))||md5(lower(email)), null, false,
    'I agree to get emails.', null, 'https://shop.example.com', md5(ip)||md5(ip), answers)
$$;

-- The seeded style.
select is((select status||' v'||published_version||' '||category from public.popup_templates where slug='ask-first'),'published v1 Questions',
  'the Ask first style is seeded and published');
select ok((select 'questions' = any(tags) from public.popup_templates where slug='ask-first'),'and tagged for the Questions goal');

-- Grants: the old signature is gone, the new one is the worker's, the answers read is for members.
select ok(not exists (select 1 from pg_proc where proname='record_popup_signup' and pronargs=10),'the old sign-up command is gone');
select ok(not bool_or(has_function_privilege(r,'public.record_popup_signup(text,uuid,text,text,text,boolean,text,text,text,text,jsonb)','execute')),
  'browser roles cannot record a sign-up') from unnest(array['anon','authenticated']) r;
select ok(not has_function_privilege('anon','public.brand_popup_answers(uuid,uuid)','execute'),'anonymous visitors cannot read answers');

-- An owner publishes a popup that asks two questions.
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select null from (select set_config('test.pop',public.create_brand_popup('00000000-0000-4000-8000-000000000101',
  (select id from public.popup_templates where slug='ask-first'),'Ask first','{"values":{"heading":"Hi"}}'::jsonb)::text,true)) x;
select lives_ok(format('select public.publish_brand_popup(%L,%L,1,%L::jsonb)','00000000-0000-4000-8000-000000000101',current_setting('test.pop'),
  pg_temp.payload()),'a popup with questions publishes');
reset role;
select null from (select set_config('test.pub',(select public_id from public.brand_popups where id=current_setting('test.pop')::uuid),true)) x;

-- The storefront keeps only answers to the popup's own questions, with their own options.
set local role service_role;
select pg_temp.as_worker();
select is(pg_temp.signup(current_setting('test.pub'),'00000000-0000-4000-8000-0000000061a1','ana@example.com',
  '[{"question":"Who are you shopping for today?","answer":"A gift"},{"question":"Who are you shopping for today?","answer":"Both"},
    {"question":"How did you find us?","answer":"Nowhere"},{"question":"Made up","answer":"x"}]'::jsonb)->'answers',
  '[{"question":"Who are you shopping for today?","answer":"A gift"}]'::jsonb,'only real answers are kept, once per question');
select is(pg_temp.signup(current_setting('test.pub'),'00000000-0000-4000-8000-0000000061a2','ben@example.com',
  '[{"question":"How did you find us?","answer":"A friend"},{"question":"Who are you shopping for today?","answer":"A gift"}]'::jsonb,'ip-2')->>'new',
  'true','a second visitor answers both');
select is(pg_temp.signup(current_setting('test.pub'),'00000000-0000-4000-8000-0000000061a3','cy@example.com','"not an array"'::jsonb,'ip-3')->'answers',
  '[]'::jsonb,'a malformed answers value stores nothing, and the sign-up is still kept');
select is(pg_temp.signup(current_setting('test.pub'),'00000000-0000-4000-8000-0000000061a4','di@example.com',null,'ip-4')->'answers',
  '[]'::jsonb,'and so does a missing one');
reset role;
select is((select answers from public.popup_signups where submission_id='00000000-0000-4000-8000-0000000061a2'),
  '[{"question":"Who are you shopping for today?","answer":"A gift"},{"question":"How did you find us?","answer":"A friend"}]'::jsonb,
  'answers are stored in the popup''s question order');

-- The owner sees counts per answer; staff and other brands do not.
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select is(public.brand_popup_answers('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid),
  '[{"question":"Who are you shopping for today?","answers":[{"answer":"A gift","count":2}]},
    {"question":"How did you find us?","answers":[{"answer":"A friend","count":1}]}]'::jsonb,'the owner sees counts per answer');
select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
select is(public.brand_popup_answers('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid),
  '[{"question":"Who are you shopping for today?","answers":[{"answer":"A gift","count":2}]},
    {"question":"How did you find us?","answers":[{"answer":"A friend","count":1}]}]'::jsonb,'staff see the counts too (no email addresses in them)');
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select throws_ok(format('select public.brand_popup_answers(%L,%L)','00000000-0000-4000-8000-000000000101',current_setting('test.pop')),'42501',null,
  'another brand cannot');
reset role;

select * from finish();
rollback;
