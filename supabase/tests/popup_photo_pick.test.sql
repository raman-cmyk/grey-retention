begin;
select plan(21);

-- POP-IMG-101: checks on the spot and the live photo swap. Workspace 101:
-- owner ...01. Workspace 102: owner ...04. The seed publishes the
-- nine-card style.
create function pg_temp.as_user(sub text) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',sub,'role','authenticated')::text,true)
$$;
create function pg_temp.as_worker() returns void language sql as $$
  select set_config('request.jwt.claims','{"role":"service_role"}',true)
$$;
create function pg_temp.content(image text, source text) returns jsonb language sql as $$
  select jsonb_build_object('values',jsonb_build_object('image',image,'heading','Hi'),
    'sources',jsonb_build_object('image',source),'imageUnchecked',jsonb_build_object('url',image),
    'offer',jsonb_build_object('mode','none'),'origins',jsonb_build_array('https://shop.example.com'))
$$;
create function pg_temp.payload(image text) returns jsonb language sql as $$
  select jsonb_build_object('markup','<div class="gros-root"><img src="'||image||'"></div>','styles','.gros-root{color:red}',
    'display',jsonb_build_object('delaySeconds',5),'origins',jsonb_build_array('https://shop.example.com'),
    'claimsDiscount',false,'reward',null,'list',jsonb_build_object('id','LIST1','optIn','single'),
    'sms',jsonb_build_object('enabled',false))
$$;

select ok(not bool_or(has_function_privilege(r,f,'execute')),'browser roles cannot call '||f)
  from unnest(array['public.claim_named_photo_checks(uuid,text[])','public.swap_popup_photo(uuid,uuid,integer,jsonb,jsonb)']) f,
    unnest(array['anon','authenticated']) r group by f;

-- Photos of workspace 101: two due; one waiting (released), one out of
-- tries, one done. And one of workspace 102 with the same address.
delete from public.brand_photo_checks where url like 'https://cdn.example.com/p_.jpg' or url like 'https://cdn.example.com/q_.jpg';
insert into public.brand_photo_checks (tenant_id, url, status, priority)
values ('00000000-0000-4000-8000-000000000101','https://cdn.example.com/p1.jpg','pending',1),
  ('00000000-0000-4000-8000-000000000101','https://cdn.example.com/p2.jpg','pending',1),
  ('00000000-0000-4000-8000-000000000102','https://cdn.example.com/p1.jpg','pending',1);
insert into public.brand_photo_checks (tenant_id, url, status, priority, available_at)
values ('00000000-0000-4000-8000-000000000101','https://cdn.example.com/q1.jpg','pending',1, now() + interval '1 hour');
insert into public.brand_photo_checks (tenant_id, url, status, priority, attempts)
values ('00000000-0000-4000-8000-000000000101','https://cdn.example.com/q2.jpg','failed',1, 4);
insert into public.brand_photo_checks (tenant_id, url, status, priority, has_text, text_coverage, photo_type,
  has_badges_or_arrows, has_watermark, focal_x, focal_y, checked_by, checked_at)
values ('00000000-0000-4000-8000-000000000101','https://cdn.example.com/q3.jpg','done',1, false, 0, 'lifestyle',
  false, false, 0.5, 0.5, 'model', now());

set local role service_role;
select set_config('request.jwt.claims','{}',true);
select throws_ok($$select * from public.claim_named_photo_checks('00000000-0000-4000-8000-000000000101',
  array['https://cdn.example.com/p1.jpg'])$$,'42501',null,'only the server''s own role claims');
select pg_temp.as_worker();
select is((select count(*)::integer from public.claim_named_photo_checks('00000000-0000-4000-8000-000000000101',
  array['https://cdn.example.com/p1.jpg','https://cdn.example.com/p2.jpg','https://cdn.example.com/none.jpg'])),2,
  'the named due photos of that workspace are claimed (a try each)');
select is((select count(*)::integer from public.claim_named_photo_checks('00000000-0000-4000-8000-000000000101',
  array['https://cdn.example.com/p1.jpg'])),0,'a photo being checked is not claimed twice');
select is((select status||' '||attempts from public.brand_photo_checks
  where tenant_id='00000000-0000-4000-8000-000000000102' and url='https://cdn.example.com/p1.jpg'),'pending 0',
  'another workspace''s photo with the same address is untouched');
select throws_ok($$select * from public.claim_named_photo_checks('00000000-0000-4000-8000-000000000101',
  array_fill('https://cdn.example.com/x.jpg'::text, array[13]))$$,'22023',null,'at most 12 photos at once');
select is((select count(*)::integer from public.claim_named_photo_checks('00000000-0000-4000-8000-000000000101',
  array['https://cdn.example.com/q1.jpg','https://cdn.example.com/q2.jpg','https://cdn.example.com/q3.jpg'])),0,
  'a photo waiting after a release, out of tries or already done is not claimed');

-- A live popup showing GROS's unchecked fallback photo.
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select null from (select set_config('test.pop',public.create_brand_popup('00000000-0000-4000-8000-000000000101',
  '7b0c2f4e-9a51-4c3e-8d2a-0f6b1e9c4a01','Photo popup',
  pg_temp.content('https://cdn.example.com/p1.jpg','photo_library'))::text,true)) x;
select null from (select public.go_live_brand_popup('00000000-0000-4000-8000-000000000101',
  current_setting('test.pop')::uuid,1,pg_temp.payload('https://cdn.example.com/p1.jpg'),
  array(select id from public.brand_popups where tenant_id='00000000-0000-4000-8000-000000000101'
    and status='published' and id<>current_setting('test.pop')::uuid))) x;

set local role service_role;
select set_config('request.jwt.claims','{}',true);
select throws_ok(format('select public.swap_popup_photo(%L,%L,1,%L,%L)','00000000-0000-4000-8000-000000000101',
  current_setting('test.pop'),pg_temp.content('https://cdn.example.com/p2.jpg','photo_library')::text,
  pg_temp.payload('https://cdn.example.com/p2.jpg')::text),'42501',null,'only the server''s own role swaps');
select pg_temp.as_worker();
-- A running test with one counted visitor.
select null from (select set_config('test.t',public.start_popup_test('00000000-0000-4000-8000-000000000101',
  current_setting('test.pop')::uuid,'timing',1,'{"display":{}}','Timing',
  '{"markup":"<div class=\"gros-root\">B</div>","styles":"","display":{}}')::text,true)) x;
reset role;
insert into public.popup_test_events (tenant_id, test_id, arm, kind, visitor)
  values ('00000000-0000-4000-8000-000000000101', current_setting('test.t')::uuid, 'a', 'exposure', repeat('a', 32));
set local role service_role;
select pg_temp.as_worker();
select throws_ok(format('select public.swap_popup_photo(%L,%L,1,%L,%L)','00000000-0000-4000-8000-000000000101',
  current_setting('test.pop'),
  (pg_temp.content('https://cdn.example.com/p2.jpg','photo_library') || '{"offer":{"mode":"code"}}')::text,
  pg_temp.payload('https://cdn.example.com/p2.jpg')::text),'23514',null,'only the photo may change');
select throws_ok(format('select public.swap_popup_photo(%L,%L,1,%L,%L)','00000000-0000-4000-8000-000000000101',
  current_setting('test.pop'),pg_temp.content('https://cdn.example.com/p2.jpg','photo_library')::text,
  (pg_temp.payload('https://cdn.example.com/p2.jpg') || '{"origins":["https://evil.example.com"]}')::text),'23514',null,
  'never other websites, offer, list or consent');
select is(public.swap_popup_photo('00000000-0000-4000-8000-000000000102',current_setting('test.pop')::uuid,1,
  pg_temp.content('https://cdn.example.com/p2.jpg','photo_library'),pg_temp.payload('https://cdn.example.com/p2.jpg')),false,
  'another workspace''s popup is never changed');
select is(public.swap_popup_photo('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid,1,
  pg_temp.content('https://cdn.example.com/p2.jpg','photo_library'),pg_temp.payload('https://cdn.example.com/p2.jpg')),true,
  'GROS''s photo with words is swapped for the next one');
select is((public.popup_worker_read('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid)->'popup'
  ->>'published_revision')::integer,2,'as a new live version');
select is((select status||' '||views_a from public.popup_tests where id = current_setting('test.t')::uuid),'stopped 1',
  'the running test stops, with its counts kept');
select is(public.swap_popup_photo('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid,1,
  pg_temp.content('https://cdn.example.com/p1.jpg','photo_library'),pg_temp.payload('https://cdn.example.com/p1.jpg')),false,
  'a stale version changes nothing');

-- The owner has unsaved edits: only what visitors see changes, and his
-- draft takes the new photo because it still shows that fallback.
reset role;
update public.brand_popups set revision = 3,
  content = jsonb_set(content, '{values,heading}', '"My own words"')
  where id = current_setting('test.pop')::uuid;
set local role service_role;
select pg_temp.as_worker();
select is(public.swap_popup_photo('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid,2,
  pg_temp.content('https://cdn.example.com/p3.jpg','photo_library'),pg_temp.payload('https://cdn.example.com/p3.jpg')),true,
  'with unsaved edits, the live photo is swapped');
reset role;
select is((select revision||' '||published_revision||' '||(content->'values'->>'image')||' '||(content->'values'->>'heading')
  ||' '||(position('p3.jpg' in published_payload->>'markup') > 0)
  from public.brand_popups where id = current_setting('test.pop')::uuid),
  '3 2 https://cdn.example.com/p3.jpg My own words true','the owner''s edits stay, with the new photo');
set local role service_role;
select pg_temp.as_worker();
select is(public.swap_popup_photo('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid,2,
  pg_temp.content('https://cdn.example.com/p4.jpg','photo_library'),pg_temp.payload('https://cdn.example.com/p4.jpg')),false,
  'a photo visitors no longer see is not swapped again');

-- The owner's own photo is never swapped.
reset role;
update public.brand_popup_revisions set content = pg_temp.content('https://cdn.example.com/p2.jpg','owner')
  where popup_id = current_setting('test.pop')::uuid and revision = 2;
update public.brand_popups set published_payload = pg_temp.payload('https://cdn.example.com/p2.jpg')
  where id = current_setting('test.pop')::uuid;
set local role service_role;
select pg_temp.as_worker();
select is(public.swap_popup_photo('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid,2,
  pg_temp.content('https://cdn.example.com/p1.jpg','photo_library'),pg_temp.payload('https://cdn.example.com/p1.jpg')),false,
  'the owner''s own photo is never replaced');

-- An alert for a photo with words GROS may not swap.
select is(public.raise_popup_alert('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid,
  'photo_text','none','Your live popup''s photo has words on it.'),true,'the owner is told about a photo with words');

select * from finish();
rollback;
