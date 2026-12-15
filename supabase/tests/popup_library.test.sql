begin;
select plan(112);

-- POP-001: the popup library. Platform admin ...02 manages templates.
-- Workspace 101: owner ...01, staff ...05, team admin ...06. Workspace
-- 102: owner ...04. The seed adds the nine-card template, published.
create function pg_temp.as_user(sub text) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',sub,'role','authenticated')::text,true)
$$;
create function pg_temp.as_worker() returns void language sql as $$
  select set_config('request.jwt.claims','{"role":"service_role"}',true)
$$;
create function pg_temp.meta(title text) returns jsonb language sql as $$
  select jsonb_build_object('title',title,'description','A test popup','category','Signup','tags',jsonb_build_array('test'))
$$;
create function pg_temp.compiled() returns jsonb language sql as $$
  select '{"html":"<div class=\"t-box\">Hi</div>","css":".gros-root .t-box{color:red}","interaction":{"kind":"none"}}'::jsonb
$$;
create function pg_temp.payload(extra jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('markup','<div class="gros-root">Hi</div>','styles','.gros-root{color:red}',
    'display',jsonb_build_object('delaySeconds',5),'origins',jsonb_build_array('https://shop.example.com','http://localhost:4100'),
    'claimsDiscount',false,'reward',null,'list',jsonb_build_object('id','LIST1','optIn','single'),
    'sms',jsonb_build_object('enabled',false)) || extra
$$;
create function pg_temp.signup(id text, submission text, email text, ip text default 'ip-1', phone text default null,
    sms boolean default false, origin text default 'https://shop.example.com') returns jsonb language sql as $$
  select public.record_popup_signup(id, submission::uuid, email, md5(lower(email))||md5(lower(email)), phone, sms,
    'I agree to get emails.', case when phone is null then null else 'I agree to get texts.' end, origin, md5(ip)||md5(ip))
$$;

-- Grants and row level security.
select ok(not bool_or(has_table_privilege(r,t,p)),'browser roles cannot write '||t)
  from unnest(array['public.popup_templates','public.popup_template_versions','public.brand_popups',
    'public.brand_popup_revisions','public.popup_events','public.popup_signups']) t,
    unnest(array['anon','authenticated']) r, unnest(array['insert','update','delete','truncate']) p group by t;
select ok(not bool_or(has_table_privilege('anon',t,'select')),'anonymous visitors cannot read '||t)
  from unnest(array['public.popup_templates','public.popup_template_versions','public.brand_popups','public.popup_signups']) t group by t;
select ok(bool_and(relrowsecurity),'row level security is on for every popup table') from pg_class
  where oid in ('public.popup_templates'::regclass,'public.popup_template_versions'::regclass,'public.brand_popups'::regclass,
    'public.brand_popup_revisions'::regclass,'public.popup_events'::regclass,'public.popup_signups'::regclass);
select ok(not bool_or(has_function_privilege(r,f,'execute')),'browser roles cannot call '||f)
  from unnest(array['public.popup_public_config(text)','public.record_popup_event(text,text,text,text,text)',
    'public.record_popup_signup(text,uuid,text,text,text,boolean,text,text,text,text,jsonb)','public.finish_popup_signup(uuid,text,text)']) f,
    unnest(array['anon','authenticated']) r group by f;
select ok(not bool_or(has_table_privilege('service_role',t,'select')),'the server worker reaches the popup tables only through its commands')
  from unnest(array['public.popup_templates','public.brand_popups','public.popup_signups']) t;
select ok(not has_function_privilege('anon','public.save_popup_template(uuid,jsonb,text,text,jsonb,jsonb,integer,jsonb,text)','execute')
  and not has_function_privilege('anon','public.create_brand_popup(uuid,uuid,text,jsonb)','execute'),'anonymous visitors cannot call the commands');

-- The seeded nine-card template.
select is((select status||' v'||published_version from public.popup_templates where slug='nine-card-reveal'),'published v1',
  'the nine-card template is seeded and published');
select is((select compiled->'interaction'->>'picks' from public.popup_template_versions v join public.popup_templates t on t.id=v.template_id
  where t.slug='nine-card-reveal' and v.version=1),'3','it asks for three picks');
select ok((select position('.mc-inner' in source_css)>0 and position('mc-pct">10%' in source_html)>0 from public.popup_template_versions v
  join public.popup_templates t on t.id=v.template_id where t.slug='nine-card-reveal'),'it keeps the original source beside the compiled one');

-- Only platform admins write templates.
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select throws_ok($$select public.save_popup_template(null,pg_temp.meta('Owner made'),'<div>x</div>','',
  '{}'::jsonb,pg_temp.compiled(),1,'[]'::jsonb,'')$$,'42501',null,'a brand owner cannot save a template');
select throws_ok($$select public.set_popup_template_status((select id from public.popup_templates where slug='nine-card-reveal'),'archive')$$,
  '42501',null,'nor archive one');
select pg_temp.as_user('00000000-0000-4000-8000-000000000006');
select throws_ok($$select public.duplicate_popup_template((select id from public.popup_templates where slug='nine-card-reveal'))$$,
  '42501',null,'nor can a workspace admin copy one');

select pg_temp.as_user('00000000-0000-4000-8000-000000000002');
select throws_ok($$select public.save_popup_template(null,pg_temp.meta('Broken'),'<div>x</div>','','{}'::jsonb,pg_temp.compiled(),1,
  '[{"severity":"error","message":"Scripts are not allowed"}]'::jsonb,'')$$,'23514',null,'a version with errors is refused');
select throws_ok($$select public.save_popup_template(null,pg_temp.meta('X'),'<div>x</div>','','{}'::jsonb,pg_temp.compiled(),1,'[]'::jsonb,'')$$,
  '23514',null,'a one-letter title is refused');
select throws_ok($$select public.save_popup_template(null,pg_temp.meta('Has script'),'<div>x</div>','','{}'::jsonb,
  '{"html":"<script>alert(1)</script>","css":""}'::jsonb,1,'[]'::jsonb,'')$$,'23514',null,'compiled markup can never hold a script');
select null from (select set_config('test.tpl',(public.save_popup_template(null,pg_temp.meta('Simple signup'),'<div>Hi</div>','.a{}',
  '{}'::jsonb,pg_temp.compiled(),1,'[{"severity":"warning","message":"Dropped an unknown tag"}]'::jsonb,'first'))->>'id',true)) x;
select is((select status||' v'||latest_version from public.popup_templates where id=current_setting('test.tpl')::uuid),'draft v1',
  'a new template starts as a draft');
select throws_ok($$select public.set_popup_template_status(current_setting('test.tpl')::uuid,'publish',2)$$,'23514',null,
  'an unsaved version cannot be published');

-- Members never see drafts.
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select is((select count(*)::integer from public.popup_templates where id=current_setting('test.tpl')::uuid),0,'an owner cannot see a draft template');
select is((select count(*)::integer from public.popup_template_versions where template_id=current_setting('test.tpl')::uuid),0,'nor its versions');
select throws_ok($$select public.create_brand_popup('00000000-0000-4000-8000-000000000101',current_setting('test.tpl')::uuid,'Mine','{}'::jsonb)$$,
  'PT409',null,'nor use a draft template');

select pg_temp.as_user('00000000-0000-4000-8000-000000000002');
select lives_ok($$select public.set_popup_template_status(current_setting('test.tpl')::uuid,'publish',1)$$,'the admin publishes version 1');
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select is((select count(*)::integer from public.popup_templates where id=current_setting('test.tpl')::uuid),1,'now owners can see it');
select is((select count(*)::integer from public.popup_template_versions where template_id=current_setting('test.tpl')::uuid),1,
  'and its published version');

-- Brand popups: owners and admins write; staff read; other brands see nothing.
select null from (select set_config('test.pop',public.create_brand_popup('00000000-0000-4000-8000-000000000101',
  current_setting('test.tpl')::uuid,'Welcome','{"values":{"heading":"Hello"}}'::jsonb)::text,true)) x;
select is((select status||' r'||revision||' v'||template_version from public.brand_popups where id=current_setting('test.pop')::uuid),'draft r1 v1',
  'the owner makes a draft from version 1');
select is((select count(*)::integer from public.brand_popup_revisions where popup_id=current_setting('test.pop')::uuid),1,'its first revision is kept');
select ok((select public_id ~ '^gp_[0-9a-f]{32}$' from public.brand_popups where id=current_setting('test.pop')::uuid),'it gets a public id');
select is(public.save_brand_popup('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid,1,'Welcome',
  '{"values":{"heading":"Hello there"}}'::jsonb),2,'the owner saves an edit');
select throws_ok($$select public.save_brand_popup('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid,1,'Welcome','{}'::jsonb)$$,
  'PT409',null,'a stale edit is refused');
select throws_ok($$select public.save_brand_popup('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid,2,' ','{}'::jsonb)$$,
  '23514',null,'a blank name is refused');

select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
select is((select count(*)::integer from public.brand_popups where id=current_setting('test.pop')::uuid),1,'staff can see the popup');
select throws_ok($$select public.save_brand_popup('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid,2,'Staff','{}'::jsonb)$$,
  '42501',null,'but staff cannot change it');
select throws_ok($$select public.create_brand_popup('00000000-0000-4000-8000-000000000101',current_setting('test.tpl')::uuid,'Staff','{}'::jsonb)$$,
  '42501',null,'or make one');
select pg_temp.as_user('00000000-0000-4000-8000-000000000006');
select is(public.save_brand_popup('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid,2,'Welcome',
  '{"values":{"heading":"Hi"}}'::jsonb),3,'a workspace admin can edit it');

select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select is((select count(*)::integer from public.brand_popups where id=current_setting('test.pop')::uuid),0,'another brand cannot see it');
select is((select count(*)::integer from public.brand_popup_revisions where popup_id=current_setting('test.pop')::uuid),0,'nor its revisions');
select throws_ok($$select public.save_brand_popup('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid,3,'Mine','{}'::jsonb)$$,
  '42501',null,'nor change it');
select throws_ok($$select public.save_brand_popup('00000000-0000-4000-8000-000000000102',current_setting('test.pop')::uuid,3,'Mine','{}'::jsonb)$$,
  'P0002',null,'not even through its own workspace');
select throws_ok($$select public.brand_popup_stats('00000000-0000-4000-8000-000000000101')$$,'42501',null,'nor read its numbers');
select null from (select set_config('test.pop102',public.create_brand_popup('00000000-0000-4000-8000-000000000102',
  current_setting('test.tpl')::uuid,'Other brand','{"values":{"heading":"Other"}}'::jsonb)::text,true)) x;
reset role;

-- Publishing: the payload is checked, and a discount claim needs a real code within the owner's limit.
insert into public.brand_offers(tenant_id,max_discount_percent) values ('00000000-0000-4000-8000-000000000101',15);
insert into public.discount_codes(id,tenant_id,code,percent) values
  ('00000000-0000-4000-8000-00000000c010','00000000-0000-4000-8000-000000000101','WELCOME10',10),
  ('00000000-0000-4000-8000-00000000c020','00000000-0000-4000-8000-000000000101','BIG20',20),
  ('00000000-0000-4000-8000-00000000c030','00000000-0000-4000-8000-000000000102','OTHER10',10);
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select throws_ok(format('select public.publish_brand_popup(%L,%L,3,%L::jsonb)','00000000-0000-4000-8000-000000000101',
  current_setting('test.pop'),p),'23514',null,'refused payload: '||why)
  from (values
    (pg_temp.payload('{"markup":"<script>alert(1)</script>"}')::text,'a script'),
    (pg_temp.payload('{"styles":"</style><img src=x>"}')::text,'a style break-out'),
    (pg_temp.payload('{"origins":[]}')::text,'no allowed website'),
    (pg_temp.payload('{"origins":["javascript:alert(1)"]}')::text,'an unsafe website'),
    (pg_temp.payload('{"origins":["http://shop.example.com"]}')::text,'a plain-http website'),
    (pg_temp.payload('{"reward":{"code":"WELCOME10","percent":10}}')::text,'a code without a discount claim'),
    (pg_temp.payload('{"claimsDiscount":true}')::text,'a discount claim without a code'),
    (pg_temp.payload('{"claimsDiscount":true,"reward":{"codeId":"00000000-0000-4000-8000-00000000c020","code":"BIG20","percent":20}}')::text,
      'a code above the max discount'),
    (pg_temp.payload('{"claimsDiscount":true,"reward":{"codeId":"00000000-0000-4000-8000-00000000c010","code":"WELCOME10","percent":12}}')::text,
      'a percent that does not match the code'),
    (pg_temp.payload('{"claimsDiscount":true,"reward":{"codeId":"00000000-0000-4000-8000-00000000c030","code":"OTHER10","percent":10}}')::text,
      'another brand''s code')
  ) v(p,why);
select throws_ok(format('select public.publish_brand_popup(%L,%L,2,%L::jsonb)','00000000-0000-4000-8000-000000000101',
  current_setting('test.pop'),pg_temp.payload()),'PT409',null,'publishing a stale revision is refused');
select lives_ok(format('select public.publish_brand_popup(%L,%L,3,%L::jsonb)','00000000-0000-4000-8000-000000000101',current_setting('test.pop'),
  pg_temp.payload('{"claimsDiscount":true,"reward":{"codeId":"00000000-0000-4000-8000-00000000c010","code":"WELCOME10","percent":10}}')),
  'a real 10% code within the 15% limit publishes');
select is((select status||' r'||published_revision from public.brand_popups where id=current_setting('test.pop')::uuid),'published r3',
  'the popup is published at revision 3');
select is((select installed_seen_at from public.brand_popups where id=current_setting('test.pop')::uuid),null,'published is not installed');
select is(public.save_brand_popup('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid,3,'Welcome',
  '{"values":{"heading":"Draft change"}}'::jsonb),4,'a later edit saves');
select is((select status||' r'||published_revision||' '||(published_payload->>'markup') from public.brand_popups
  where id=current_setting('test.pop')::uuid),'published r3 <div class="gros-root">Hi</div>','the live popup keeps its published payload');
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select lives_ok(format('select public.publish_brand_popup(%L,%L,1,%L::jsonb)','00000000-0000-4000-8000-000000000102',current_setting('test.pop102'),
  pg_temp.payload('{"origins":["https://other.example.com"]}')),'the other brand publishes its own popup');
reset role;

-- The storefront side: worker only, published payload only, allowed websites only.
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select throws_ok(format('select public.popup_public_config(%L)',(select public_id from public.brand_popups where id=current_setting('test.pop')::uuid)),
  '42501',null,'a signed-in user cannot call the storefront config');
reset role;
select null from (select set_config('test.pub',(select public_id from public.brand_popups where id=current_setting('test.pop')::uuid),true)) x;
set local role service_role;
select pg_temp.as_worker();
select is(public.popup_public_config(current_setting('test.pub'))->'payload'->'reward'->>'code','WELCOME10','the worker reads the published payload');
select is(public.popup_public_config('gp_00000000000000000000000000000000'),null,'an unknown id returns nothing');
select ok(public.record_popup_event(current_setting('test.pub'),'view','view:a:2026-12-07','https://shop.example.com',repeat('a',64)),'a view counts once');
select ok(not public.record_popup_event(current_setting('test.pub'),'view','view:a:2026-12-07','https://shop.example.com',repeat('a',64)),'a repeat view does not');
select ok(not public.record_popup_event(current_setting('test.pub'),'view','view:b:2026-12-07','https://evil.example.com',repeat('a',64)),
  'a view from another website does not');
select ok(not public.record_popup_event(current_setting('test.pub'),'click','x','https://shop.example.com',repeat('a',64)),'an unknown kind does not');
reset role;
select is((select installed_origin from public.brand_popups where id=current_setting('test.pop')::uuid),'https://shop.example.com',
  'the first real view marks it installed');
set local role service_role;
select pg_temp.as_worker();
select is(pg_temp.signup(current_setting('test.pub'),'00000000-0000-4000-8000-0000000051a1','Ana@Example.com')->>'new','true','a sign-up is kept');
select is(pg_temp.signup(current_setting('test.pub'),'00000000-0000-4000-8000-0000000051a1','ana@example.com')->>'new','false',
  'the same submission is not counted twice');
select is(pg_temp.signup(current_setting('test.pub'),'00000000-0000-4000-8000-0000000051a2','ana@example.com')->>'new','false',
  'the same email is not counted twice');
select throws_ok($$select pg_temp.signup(current_setting('test.pub'),'00000000-0000-4000-8000-0000000051a3','sms@example.com','ip-2','+15555550123',false)$$,
  '23514',null,'a phone number needs its own consent');
select throws_ok($$select pg_temp.signup(current_setting('test.pub'),'00000000-0000-4000-8000-0000000051a4','sms@example.com','ip-2','+15555550123',true)$$,
  '23514',null,'and SMS switched on');
select throws_ok($$select pg_temp.signup(current_setting('test.pub'),'00000000-0000-4000-8000-0000000051a5','x@example.com','ip-2',null,false,
  'https://evil.example.com')$$,'42501',null,'a sign-up from another website is refused');
select throws_ok($$select pg_temp.signup(current_setting('test.pub'),gen_random_uuid()::text,gen_random_uuid()::text||'@example.com','ip-3')
  from generate_series(1,6)$$,'PT429',null,'a sixth sign-up from one connection in ten minutes waits');
select lives_ok($$select public.finish_popup_signup((pg_temp.signup(current_setting('test.pub'),'00000000-0000-4000-8000-0000000051a1','ana@example.com')->>'id')::uuid,
  'held','Klaviyo subscription writes are locked')$$,'the worker records what happened to it');
select throws_ok($$select public.finish_popup_signup(gen_random_uuid(),'sent','x')$$,'22023',null,'only known states');
reset role;
select is((select state||' '||email from public.popup_signups where submission_id='00000000-0000-4000-8000-0000000051a1'),'held ana@example.com',
  'the sign-up is held with a clean email');
select is((select count(*)::integer from public.popup_events where popup_id=current_setting('test.pop')::uuid and kind='submit'),1,
  'one submission is counted');

-- Numbers and sign-ups: owners and admins see sign-ups; staff see only counts.
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select is(public.brand_popup_stats('00000000-0000-4000-8000-000000000101')->current_setting('test.pop')->>'views','1','the owner sees one view');
select is(public.brand_popup_stats('00000000-0000-4000-8000-000000000101')->current_setting('test.pop')->>'held','1','and one held sign-up');
select is((select count(*)::integer from public.popup_signups where popup_id=current_setting('test.pop')::uuid),1,'the owner can read the sign-up');
select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
select is((select count(*)::integer from public.popup_signups),0,'staff cannot read sign-ups');
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select is((select count(*)::integer from public.popup_signups where popup_id=current_setting('test.pop')::uuid),0,'nor can another brand');
select is((select count(*)::integer from public.popup_events where popup_id=current_setting('test.pop')::uuid),0,'or its events');

-- Pause, archive and restore.
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select lives_ok(format('select public.set_brand_popup_status(%L,%L,''pause'')','00000000-0000-4000-8000-000000000101',current_setting('test.pop')),
  'the owner pauses it');
reset role;
set local role service_role;
select pg_temp.as_worker();
select is(public.popup_public_config(current_setting('test.pub')),null,'a paused popup shows nothing');
select throws_ok($$select pg_temp.signup(current_setting('test.pub'),'00000000-0000-4000-8000-0000000051c1','late@example.com','ip-9')$$,
  'PT409',null,'and takes no sign-ups');
reset role;
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select throws_ok(format('select public.set_brand_popup_status(%L,%L,''pause'')','00000000-0000-4000-8000-000000000101',current_setting('test.pop')),
  'PT409',null,'pausing twice is refused');
select lives_ok(format('select public.set_brand_popup_status(%L,%L,''archive'')','00000000-0000-4000-8000-000000000101',current_setting('test.pop')),
  'the owner archives it');
select throws_ok(format('select public.save_brand_popup(%L,%L,4,''x'',''{}''::jsonb)','00000000-0000-4000-8000-000000000101',current_setting('test.pop')),
  'PT409',null,'an archived popup cannot be edited');
select lives_ok(format('select public.set_brand_popup_status(%L,%L,''restore'')','00000000-0000-4000-8000-000000000101',current_setting('test.pop')),
  'the owner restores it');
select is((select status from public.brand_popups where id=current_setting('test.pop')::uuid),'paused','it comes back paused, never live by itself');
select ok(public.duplicate_brand_popup('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid) is not null,'the owner copies it');
select is((select status||' '||template_version from public.brand_popups where name='Copy of Welcome'),'draft 1','the copy is a draft on version 1');

-- Versions: a new published version never moves existing popups.
select pg_temp.as_user('00000000-0000-4000-8000-000000000002');
select is((public.save_popup_template(current_setting('test.tpl')::uuid,pg_temp.meta('Simple signup'),'<div>Hi v2</div>','',
  '{}'::jsonb,pg_temp.compiled(),1,'[]'::jsonb,'second'))->>'version','2','the admin saves version 2');
select lives_ok($$select public.set_popup_template_status(current_setting('test.tpl')::uuid,'publish',2)$$,'and publishes it');
select is((select source_html from public.popup_template_versions where template_id=current_setting('test.tpl')::uuid and version=1),'<div>Hi</div>',
  'version 1 is unchanged');
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select is((select template_version from public.brand_popups where id=current_setting('test.pop')::uuid),1,'the brand popup stays on version 1');
select is((select count(*)::integer from public.popup_template_versions where template_id=current_setting('test.tpl')::uuid),2,
  'the owner still reads version 1, which their popup uses');
select is(public.save_brand_popup('00000000-0000-4000-8000-000000000101',current_setting('test.pop')::uuid,4,'Welcome',
  '{"values":{"heading":"Upgraded"}}'::jsonb,2),5,'the owner upgrades on purpose');
select throws_ok(format('select public.save_brand_popup(%L,%L,5,''Welcome'',''{}''::jsonb,3)','00000000-0000-4000-8000-000000000101',
  current_setting('test.pop')),'PT409',null,'an unpublished version cannot be chosen');
select pg_temp.as_user('00000000-0000-4000-8000-000000000002');
select lives_ok($$select public.set_popup_template_status(current_setting('test.tpl')::uuid,'archive')$$,'the admin archives the template');
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select is((select count(*)::integer from public.popup_templates where id=current_setting('test.tpl')::uuid),0,'archived templates leave the gallery');
select is((select count(*)::integer from public.popup_template_versions where template_id=current_setting('test.tpl')::uuid),1,
  'another brand reads only the version its own popup uses');
select is((select status from public.brand_popups where id=current_setting('test.pop102')::uuid),'published','and its live popup keeps working');
reset role;

select * from finish();
rollback;
