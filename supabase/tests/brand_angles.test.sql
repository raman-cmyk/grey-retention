begin;
select plan(71);

-- ANGLE-001: the brand's angles. Owner ...01 and staff ...05 are in
-- workspace 101; owner ...04 runs workspace 102.
create function pg_temp.as_user(sub text) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',sub,'role','authenticated')::text,true)
$$;
create function pg_temp.as_worker() returns void language sql as $$
  select set_config('request.jwt.claims','{"role":"service_role"}',true)
$$;
create function pg_temp.angle(w text, tenant text default '00000000-0000-4000-8000-000000000101') returns public.brand_angles language sql security definer as $$
  select * from public.brand_angles where words=w and tenant_id=tenant::uuid
$$;
insert into public.klaviyo_campaigns(tenant_id,message_id,campaign_id,status,name,campaign_name,subject,channel,strategy,archived,ab_test,content_known,send_at,seen_at)
select t::uuid,m,'C'||m,s,'n','c','s','email','static',false,false,true,now()-interval '1 day',now()
from (values ('00000000-0000-4000-8000-000000000101','AngleA','sent'),('00000000-0000-4000-8000-000000000101','AngleB','sent'),
  ('00000000-0000-4000-8000-000000000101','AngleC','sent'),('00000000-0000-4000-8000-000000000101','AngleDraft','draft'),
  ('00000000-0000-4000-8000-000000000102','AngleOther','sent')) x(t,m,s);

-- Grants.
select ok(not bool_or(has_table_privilege(r,'public.brand_angles',p)),'no role writes angles directly')
  from unnest(array['anon','authenticated','service_role']) r, unnest(array['insert','update','delete','truncate']) p;
select ok(not has_table_privilege('anon','public.brand_angles','select'),'anonymous visitors cannot read angles');
select ok((select relrowsecurity from pg_class where oid='public.brand_angles'::regclass),'row level security is on');
select ok(not bool_or(has_function_privilege(r,'public.record_email_angles(uuid,jsonb)','execute'))
  and has_function_privilege('service_role','public.record_email_angles(uuid,jsonb)','execute'),'only the worker tags emails')
  from unnest(array['anon','authenticated']) r;
select ok(not bool_or(has_function_privilege(r,'public.record_ad_angles(uuid,text,text,date,date,jsonb)','execute')),
  'only a signed-in person records ad angles') from unnest(array['anon','service_role']) r;
select ok(not bool_or(has_function_privilege(r,'public.decide_brand_angle(uuid,integer,text,text,text,text)','execute')),
  'only a signed-in person decides: the worker can never approve') from unnest(array['anon','service_role']) r;
select ok(not bool_or(has_function_privilege(r,'public.miss_email_angles(uuid,text[])','execute'))
  and has_function_privilege('service_role','public.miss_email_angles(uuid,text[])','execute'),'only the worker counts a missed read')
  from unnest(array['anon','authenticated']) r;
select ok(not bool_or(has_function_privilege(r,'private.find_brand_angle(uuid,text,text,text,text)','execute')),'the helper is private')
  from unnest(array['anon','authenticated','service_role']) r;

-- The reader tags sent emails.
set local role service_role;
select pg_temp.as_worker();
select is(public.record_email_angles('00000000-0000-4000-8000-000000000101','[
  {"id":"AngleA","words":"One pan replaces five pots","kind":"replaces","niche":null,"offer":"20% off","holiday":"Black Friday"},
  {"id":"AngleB","words":"one pan replaces five pots!","kind":"replaces","offer":null,"holiday":null},
  {"id":"AngleDraft","words":"A draft has no angle","kind":"other"},
  {"id":"AngleOther","words":"Another store has its own","kind":"other"}]'::jsonb),2,'only this workspace''s sent emails are tagged');
select is((select count(*)::integer from public.brand_angles where tenant_id='00000000-0000-4000-8000-000000000101'),1,
  'the same reason in other capitals is one angle, and a skipped email adds none');
select is((select state||':'||kind||':'||found_in||':'||revision from public.brand_angles where words='One pan replaces five pots'),
  'suggested:replaces:emails:1','a found angle is only a suggestion');
select is((select angle_offer||'|'||angle_holiday from public.klaviyo_campaigns where message_id='AngleA'),'20% off|Black Friday',
  'offer and holiday are kept apart from the angle');
select ok((select angle_id is null and angle_read_at is null from public.klaviyo_campaigns where message_id='AngleOther'),'the other store''s email is untouched');
select ok((select angle_read_at is null from public.klaviyo_campaigns where message_id='AngleDraft'),'a draft is untouched');
select is(public.record_email_angles('00000000-0000-4000-8000-000000000101','[{"id":"AngleA","words":"Changed later on"}]'::jsonb),0,'a tagged email is not tagged again');
select is(public.record_email_angles('00000000-0000-4000-8000-000000000101','[{"id":"AngleC","words":null,"offer":"","holiday":null}]'::jsonb),1,'an email without a reason to buy is read once');
select ok((select angle_id is null and angle_offer is null and angle_read_at is not null from public.klaviyo_campaigns where message_id='AngleC'),'and has no angle');
select throws_ok($$select public.record_email_angles('00000000-0000-4000-8000-000000000101','[]'::jsonb)$$,'23514',null,'an empty list is refused');
select throws_ok($$select public.record_email_angles('00000000-0000-4000-8000-000000000101','[{"id":"x y"}]'::jsonb)$$,'23514',null,'a wrong id is refused');
select throws_ok($$select public.record_email_angles('00000000-0000-4000-8000-0000000009ff','[{"id":"AngleA"}]'::jsonb)$$,'42501',null,'an unknown workspace is refused');
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select throws_ok($$select public.record_email_angles('00000000-0000-4000-8000-000000000101','[{"id":"AngleA"}]'::jsonb)$$,'42501',null,'only the worker''s own sign-in tags emails');
select throws_ok($$select public.miss_email_angles('00000000-0000-4000-8000-000000000101',array['AngleA'])$$,'42501',null,'or counts a missed read');
select pg_temp.as_worker();

-- One bad answer never costs the others.
reset role;
insert into public.klaviyo_campaigns(tenant_id,message_id,campaign_id,status,name,campaign_name,subject,channel,strategy,archived,ab_test,content_known,send_at,seen_at)
select '00000000-0000-4000-8000-000000000101',m,'C'||m,'sent','n','c','s','email','static',false,false,true,now(),now()
  from unnest(array['Bad1','Bad2','Bad3','Bad4','Miss1','Miss2']) m;
insert into public.brand_angles(tenant_id,found_key,words,found_in) values('00000000-0000-4000-8000-000000000102','their own reason','Their own reason','emails');
create function pg_temp.theirs() returns uuid language sql security definer as $$select id from public.brand_angles where words='Their own reason'$$;
set local role service_role;
select is(public.record_email_angles('00000000-0000-4000-8000-000000000101',jsonb_build_array(
  jsonb_build_object('id','Bad1','words','🐶🐶🐶🐶🐶🐶🐶🐶'),
  jsonb_build_object('id','Bad2','words','Soft','offer',repeat('x',200),'holiday',repeat('y',90)),
  jsonb_build_object('id','Bad3','words','One pan replaces five pots','kind','unknown','niche','🏃'),
  jsonb_build_object('id','Bad4','angle_id',pg_temp.theirs()))),4,'every email is read, whatever one answer says');
select ok((select bool_and(angle_id is null) from public.klaviyo_campaigns where message_id in ('Bad1','Bad2')),'words that cannot be an angle give none');
select is((select length(angle_offer)||':'||length(angle_holiday) from public.klaviyo_campaigns where message_id='Bad2'),'120:60','a long offer or holiday is cut');
select ok((select angle_id is not null from public.klaviyo_campaigns where message_id='Bad3'),'the good one is kept');
select ok((select angle_id is null from public.klaviyo_campaigns where message_id='Bad4'),'another workspace''s angle is never used');
select is(public.miss_email_angles('00000000-0000-4000-8000-000000000101',array['Miss1','Miss2','AngleA','AngleDraft','AngleOther']),2,'a missed read counts only unread sent emails here');
select is(public.miss_email_angles('00000000-0000-4000-8000-000000000101',array['Miss1']),1,'twice');
select ok((select angle_tries=2 and angle_read_at is null from public.klaviyo_campaigns where message_id='Miss1'),'it is still tried again');
select is(public.miss_email_angles('00000000-0000-4000-8000-000000000101',array['Miss1']),1,'three times');
select ok((select angle_tries=3 and angle_read_at is not null and angle_id is null from public.klaviyo_campaigns where message_id='Miss1'),'then it is read without an angle');

-- ANGLE-005: an email to be read again does not end with its earlier tags.
reset role;
update public.klaviyo_campaigns set angle_read_at=null,angle_tries=1,angle_offer='Old offer',angle_holiday='Old day' where message_id='Bad3';
set local role service_role;
select public.miss_email_angles('00000000-0000-4000-8000-000000000101',array['Bad3']);
select ok((select angle_tries=2 and angle_read_at is null and angle_id is not null and angle_offer='Old offer' from public.klaviyo_campaigns where message_id='Bad3'),
  'its earlier tags stay while it is still tried');
select public.miss_email_angles('00000000-0000-4000-8000-000000000101',array['Bad3']);
select ok((select angle_tries=3 and angle_read_at is not null and angle_id is null and angle_offer is null and angle_holiday is null from public.klaviyo_campaigns where message_id='Bad3'),
  'the third miss leaves none of them');
select is((select count(*)::integer from public.brand_angles where words='One pan replaces five pots' and state='suggested'),1,'the angle itself is untouched');

-- The mirror's pull keeps the tags.
insert into public.klaviyo_campaigns(tenant_id,message_id,campaign_id,status,name,campaign_name,subject,channel,strategy,archived,ab_test,content_known,send_at,seen_at)
values('00000000-0000-4000-8000-000000000101','AngleA','CAngleA','sent','n2','c2','s2','email','static',false,false,true,now(),now())
on conflict(tenant_id,message_id) do update set name=excluded.name,subject=excluded.subject,seen_at=excluded.seen_at;
select ok((select angle_id is not null and name='n2' from public.klaviyo_campaigns where message_id='AngleA'),'a pull keeps the angle');

-- Who reads and decides.
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
select is((select count(*)::integer from public.brand_angles),1,'staff see the angles');
select throws_ok(format('select public.decide_brand_angle(%L,1,%L)',(pg_temp.angle('One pan replaces five pots')).id,'approve'),'42501',null,'staff cannot approve');
select throws_ok($$select public.record_ad_angles('00000000-0000-4000-8000-000000000101','ads_library',null,null,null,'[{"words":"Soft from day one","ads":1}]'::jsonb)$$,
  '42501',null,'staff cannot save ad angles');
select pg_temp.as_user('00000000-0000-4000-8000-000000000006');
select throws_ok(format('select public.decide_brand_angle(%L,1,%L)',(pg_temp.angle('One pan replaces five pots')).id,'approve'),'42501',null,'a team admin cannot approve');
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select is((select count(*)::integer from public.brand_angles where tenant_id<>'00000000-0000-4000-8000-000000000102'),0,'another store sees none of them');
select throws_ok(format('select public.decide_brand_angle(%L,1,%L)',(pg_temp.angle('One pan replaces five pots')).id,'approve'),'42501',null,'another owner cannot approve');
select throws_ok($$select public.decide_brand_angle('00000000-0000-4000-8000-0000000000ff',1,'approve')$$,'42501',null,'an unknown angle says the same');
select throws_ok($$select public.record_ad_angles('00000000-0000-4000-8000-000000000101','ads_library',null,null,null,'[{"words":"Soft from day one","ads":1}]'::jsonb)$$,
  '42501',null,'another owner cannot save ad angles here');

-- The owner's paste.
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select is(public.record_ad_angles('00000000-0000-4000-8000-000000000101','ads_manager','USD','2026-01-01','2026-12-01','[
  {"words":"One pan replaces five pots","kind":"replaces","ads":12,"spend":1000.5,"purchases":40,"purchase_value":3000,"roas":3},
  {"words":"Made from one block of steel","kind":"ingredients","niche":"home cooks","ads":3,"spend":null,"purchases":null,"purchase_value":null,"roas":null}]'::jsonb),2,'the owner saves what his ads show');
select is((select count(*)::integer from public.brand_angles),2,'a known angle is not added twice');
select ok((select a.found_in='emails' and a.ad_count=12 and a.ad_spend=1000.5 and a.ad_roas=3 and a.state='suggested' and a.revision=1
  from pg_temp.angle('One pan replaces five pots') a),'it gets its ad numbers and stays a suggestion');
select ok((select a.ad_spend is null and a.ad_purchases is null and a.niche='home cooks' from pg_temp.angle('Made from one block of steel') a),'a number not shown stays empty');
select is(public.record_ad_angles('00000000-0000-4000-8000-000000000101','ads_library',null,null,null,'[{"words":"One pan replaces five pots","ads":2}]'::jsonb),1,'an Ads Library read is taken');
select ok((select a.ad_source='ads_manager' and a.ad_count=12 from pg_temp.angle('One pan replaces five pots') a),'but never replaces Ads Manager numbers');
select throws_ok($$select public.record_ad_angles('00000000-0000-4000-8000-000000000101','ads_library','USD',null,null,'[{"words":"Soft from day one","ads":1,"spend":5}]'::jsonb)$$,
  '23514',null,'the Ads Library can never carry a number');
select throws_ok($$select public.record_ad_angles('00000000-0000-4000-8000-000000000101','guess','USD',null,null,'[{"words":"Soft from day one","ads":1}]'::jsonb)$$,'23514',null,'an unknown source is refused');
select throws_ok($$select public.record_ad_angles('00000000-0000-4000-8000-000000000101','ads_manager','USD',null,null,'[{"words":"Soft from day one","ads":51}]'::jsonb)$$,'23514',null,'more than fifty ads is refused');

-- Decisions.
select is(public.decide_brand_angle((pg_temp.angle('One pan replaces five pots')).id,1,'edit','One pan for every meal',''),2,'the owner edits an angle');
select is((select state from pg_temp.angle('One pan for every meal')),'suggested','editing never approves');
select throws_ok(format('select public.decide_brand_angle(%L,1,%L)',(pg_temp.angle('One pan for every meal')).id,'approve'),'PT409',null,'a stale page is refused');
select is(public.decide_brand_angle((pg_temp.angle('One pan for every meal')).id,2,'approve'),3,'the owner approves it');
select ok((select a.state='approved' and a.decided_at is not null and a.decided_by='00000000-0000-4000-8000-000000000001' from pg_temp.angle('One pan for every meal') a),'with who and when');
select is(public.decide_brand_angle((pg_temp.angle('One pan for every meal')).id,3,'edit','One pan, every meal',''),4,'an approved angle can be edited');
select is((select state from pg_temp.angle('One pan, every meal')),'approved','and stays approved');
select throws_ok(format('select public.decide_brand_angle(%L,4,%L,%L)',(pg_temp.angle('One pan, every meal')).id,'edit','short'),'23514',null,'words too short are refused');
select throws_ok(format('select public.decide_brand_angle(%L,4,%L)',(pg_temp.angle('One pan, every meal')).id,'other'),'23514',null,'an unknown decision is refused');
select is(public.decide_brand_angle((pg_temp.angle('Made from one block of steel')).id,1,'reject'),2,'the owner refuses one');
select throws_ok(format('select public.decide_brand_angle(%L,2,%L)',(pg_temp.angle('Made from one block of steel')).id,'approve'),'PT409',null,'a refused angle stays refused');
select is(public.record_ad_angles('00000000-0000-4000-8000-000000000101','ads_manager','USD',null,null,'[{"words":"Made from one block of steel","ads":4}]'::jsonb),0,'found again, but not counted as new');
select is((select state from pg_temp.angle('Made from one block of steel')),'rejected','a refused angle is not suggested again');

-- Six approved at most.
select null from (select public.record_ad_angles('00000000-0000-4000-8000-000000000101','ads_library',null,null,null,
  (select jsonb_agg(jsonb_build_object('words','Reason to buy number '||n,'ads',1)) from generate_series(1,6) n))) x;
select null from (select public.decide_brand_angle(a.id,1,'approve') from public.brand_angles a where a.words like 'Reason to buy number %' and a.words<>'Reason to buy number 6') x;
select throws_ok(format('select public.decide_brand_angle(%L,1,%L)',(pg_temp.angle('Reason to buy number 6')).id,'approve'),'PT409',null,'a seventh approval is refused');

-- An edited angle keeps its emails, by its first words or its new ones.
reset role;
insert into public.klaviyo_campaigns(tenant_id,message_id,campaign_id,status,name,campaign_name,subject,channel,strategy,archived,ab_test,content_known,send_at,seen_at)
select '00000000-0000-4000-8000-000000000101',m,'C'||m,'sent','n','c','s','email','static',false,false,true,now(),now() from unnest(array['AngleE','AngleF']) m;
set local role service_role;
select pg_temp.as_worker();
select null from (select public.record_email_angles('00000000-0000-4000-8000-000000000101','[
  {"id":"AngleE","words":"One pan replaces five pots"},{"id":"AngleF","words":"One pan every meal"}]'::jsonb)) x;
select is((select count(angle_id)||':'||count(distinct angle_id) from public.klaviyo_campaigns where message_id in ('AngleA','AngleE','AngleF')),'3:1','an edited angle is found by either text');
select is((select count(*)::integer from public.brand_angles where state='approved'),6,'six are approved');

-- At most sixty are kept, and a refused one makes room.
reset role;
insert into public.brand_angles(tenant_id,found_key,words,found_in)
select '00000000-0000-4000-8000-000000000101','filler reason '||n,'Filler reason '||n,'emails'
  from generate_series(1,60-(select count(*)::integer from public.brand_angles where tenant_id='00000000-0000-4000-8000-000000000101' and state<>'rejected')) n;
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select is(public.record_ad_angles('00000000-0000-4000-8000-000000000101','ads_library',null,null,null,'[{"words":"One reason too many","ads":1}]'::jsonb),0,'a sixty-first is not added');
select null from (select public.decide_brand_angle((pg_temp.angle('Filler reason 1')).id,1,'reject')) x;
select is(public.record_ad_angles('00000000-0000-4000-8000-000000000101','ads_library',null,null,null,'[{"words":"One reason too many","ads":1}]'::jsonb),1,'a refused one makes room');

select * from finish();
rollback;
