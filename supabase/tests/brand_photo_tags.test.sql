begin;
select no_plan();

-- PHOTO-TAG-001: photo tags, design models and the design allowance.
-- Workspace 101: owner ...01; workspace 102: owner ...04; super admin ...02.

select ok(not bool_or(has_function_privilege(r, f, 'execute')),'browser roles cannot queue, claim, record or release photo tags')
  from unnest(array['anon','authenticated']) r,
       unnest(array['public.queue_brand_photo_tags(uuid,jsonb)','public.claim_brand_photo_tags(integer,uuid,uuid[])',
                    'public.record_brand_photo_tags(uuid,jsonb)','public.release_brand_photo_tags(uuid)']) f;
select ok(bool_and(has_function_privilege('service_role', f, 'execute')),'jobs can')
  from unnest(array['public.queue_brand_photo_tags(uuid,jsonb)','public.claim_brand_photo_tags(integer,uuid,uuid[])',
                    'public.record_brand_photo_tags(uuid,jsonb)','public.release_brand_photo_tags(uuid)']) f;
select ok(not bool_or(has_table_privilege(r, 'public.brand_photo_tags', p)),'nobody writes photo tags but the commands')
  from unnest(array['anon','authenticated','service_role']) r, unnest(array['insert','update','delete','truncate']) p;
select ok(not bool_or(has_table_privilege(r, t, 'select')),'members cannot read the model settings directly')
  from unnest(array['anon','authenticated']) r, unnest(array['public.ai_step_models','public.ai_design_settings']) t;
select ok(not bool_or(has_function_privilege(r, f, 'execute')),'jobs cannot change model settings')
  from unnest(array['anon','service_role']) r,
       unnest(array['public.admin_set_ai_step_model(text,text,text,text)','public.admin_set_design_allowance(bigint,text)']) f;
select is((select design_allowance_micro from public.ai_design_settings where id),3000000::bigint,'a design may spend $3 by default');

select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;

select throws_ok($$select public.queue_brand_photo_tags(gen_random_uuid(),'[]')$$,'22023','Workspace not found','a real workspace');
select throws_ok($$select public.queue_brand_photo_tags('00000000-0000-4000-8000-000000000101','[{"url":"http://cdn.shop.example/a.jpg","key":"cdn.shop.example/a.jpg"}]')$$,
  '22023','A photo to tag is an https address','https photos only');
select is(public.queue_brand_photo_tags('00000000-0000-4000-8000-000000000101',
  '[{"url":"https://cdn.shop.example/a.jpg","key":"cdn.shop.example/a.jpg","source":"catalog","product":"00000000-0000-4000-8000-000000000301"},
    {"url":"https://cdn.shop.example/b.jpg","key":"cdn.shop.example/b.jpg","source":"gallery","position":1,"product":"00000000-0000-4000-8000-000000000302"},
    {"url":"https://cdn.shop.example/c.jpg","key":"cdn.shop.example/c.jpg","source":"site","position":2}]'),3,'three photos are queued');
select is(public.queue_brand_photo_tags('00000000-0000-4000-8000-000000000101',
  '[{"url":"https://cdn.shop.example/a_800x.jpg","key":"cdn.shop.example/a.jpg","source":"catalog"}]'),0,'the same photo is queued once');
select is((select count(*)::int from public.brand_photo_tags where product_id='00000000-0000-4000-8000-000000000302'),0,
  'another workspace''s product is never linked');

-- Claim, record, release.
select set_config('test.claim',(select claim::text from public.claim_brand_photo_tags(2) limit 1),true);
select is((select count(*)::int from public.brand_photo_tags where claim=current_setting('test.claim')::uuid and state='tagging'),2,'two photos are claimed together');
select throws_ok($$select public.claim_brand_photo_tags(9)$$,'22023','Claim 1 to 8 photos','a few at a time');
select is(public.record_brand_photo_tags(current_setting('test.claim')::uuid,
  (select jsonb_agg(jsonb_build_object('id',id,'kind','infographic','text','large','people',false,'plain',true,'crop_safe',false,
     'width',1000,'height',1000,'about','A jar with printed labels','model','gemini-3.5-flash-lite'))
   from public.brand_photo_tags where claim=current_setting('test.claim')::uuid)),2,'both answers are recorded');
select is((select string_agg(state || ':' || kind || ':' || text_amount || ':' || crop_safe, ',') from public.brand_photo_tags where state='tagged'),
  'tagged:infographic:large:false,tagged:infographic:large:false','with their tags');
select is(public.record_brand_photo_tags(gen_random_uuid(),'[{"id":"00000000-0000-4000-8000-000000000999","kind":"moon"}]'),0,'an unknown claim records nothing');
select set_config('test.claim2',(select claim::text from public.claim_brand_photo_tags(8) limit 1),true);
select is(public.release_brand_photo_tags(current_setting('test.claim2')::uuid),1,'a claim can be put back');
select is((select state || ':' || attempts from public.brand_photo_tags where url_key='cdn.shop.example/c.jpg'),'queued:0','without using a try');
select set_config('test.claim3',(select claim::text from public.claim_brand_photo_tags(8) limit 1),true);
select throws_ok(format($$select public.record_brand_photo_tags(%L,'[{"id":"%s","kind":"moon","text":"none","people":false,"plain":true,"crop_safe":true}]')$$,
  current_setting('test.claim3'),(select id from public.brand_photo_tags where url_key='cdn.shop.example/c.jpg')),'23514',null,'only known kinds are recorded');
select is(public.record_brand_photo_tags(current_setting('test.claim3')::uuid,
  jsonb_build_array(jsonb_build_object('id',(select id from public.brand_photo_tags where url_key='cdn.shop.example/c.jpg'),'failure','fetch_failed'))),1,'a failure is recorded');
select is((select state || ':' || failure from public.brand_photo_tags where url_key='cdn.shop.example/c.jpg'),'failed:fetch_failed','as failed');
select is((select count(*)::int from public.claim_brand_photo_tags(8)),0,'nothing is left to claim');

-- A workspace the run put back is passed over; one claim never mixes workspaces.
select public.queue_brand_photo_tags('00000000-0000-4000-8000-000000000101','[{"url":"https://cdn.shop.example/d.jpg","key":"cdn.shop.example/d.jpg","source":"site"}]');
select public.queue_brand_photo_tags('00000000-0000-4000-8000-000000000102','[{"url":"https://cdn.other.example/e.jpg","key":"cdn.other.example/e.jpg","source":"site"},{"url":"https://cdn.other.example/f.jpg","key":"cdn.other.example/f.jpg","source":"site"}]');
select is((select count(distinct tenant_id)::int from public.claim_brand_photo_tags(8,null,array['00000000-0000-4000-8000-000000000101']::uuid[])),1,'one claim holds one workspace');
select is((select string_agg(distinct tenant_id::text, ',') from public.brand_photo_tags where state='tagging'),'00000000-0000-4000-8000-000000000102','and the passed-over workspace waits');

-- A photo claimed three times without an answer fails, and the next
-- workspace is claimed in the same call.
reset role;
update public.brand_photo_tags set claimed_at=now()-interval '11 minutes', attempts=3 where state='tagging';
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
select is((select string_agg(url, ',') from public.claim_brand_photo_tags(8)),'https://cdn.shop.example/d.jpg','stale photos out of tries are skipped');
select is((select count(*)::int from public.claim_brand_photo_tags(8)),0,'nothing else is claimable');
select is((select count(*)::int from public.brand_photo_tags where state='failed' and failure='model_failed'),2,'and the photos out of tries fail');

-- Callers with no job role are refused.
reset role;
select set_config('request.jwt.claims','{}',true);
select throws_ok($$select public.claim_brand_photo_tags(1)$$,'42501','Only jobs tag photos','only jobs claim photos');

-- Members read their own workspace's tags only.
reset role;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000004","role":"authenticated"}',true);
set local role authenticated;
select is((select count(*)::int from public.brand_photo_tags where tenant_id<>'00000000-0000-4000-8000-000000000102'),0,'another workspace sees none of them');
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select is((select count(*)::int from public.brand_photo_tags),4,'the workspace sees its own four, and only those');
select throws_ok($$select public.admin_set_design_allowance(5000000,'More room')$$,'42501',null,'owners cannot change the design allowance');
select throws_ok($$select public.admin_ai_design_settings()$$,'42501',null,'or read the model settings');

-- A platform admin who is not a super admin cannot change them.
reset role;
insert into public.platform_admins(profile_id,role) values ('00000000-0000-4000-8000-000000000005','admin') on conflict (profile_id) do nothing;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000005","role":"authenticated"}',true);
set local role authenticated;
select ok((public.admin_ai_design_settings()->>'allowanceMicro')::bigint=3000000,'plain admins can read the settings');
select throws_ok($$select public.admin_set_ai_step_model('reference_design','gemini-4-neon','high','Better designs')$$,'42501',null,'but not choose models');
select throws_ok($$select public.admin_set_design_allowance(5000000,'More room')$$,'42501',null,'or change the allowance');

-- The super admin chooses models and the allowance.
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select lives_ok($$select public.admin_set_ai_step_model('reference_design','gemini-4-neon','high','Better designs')$$,'the admin picks a design model');
select throws_ok($$select public.admin_set_ai_step_model('reference_design','gpt-anything','high','Better designs')$$,'23514',null,'a Gemini model only (prices are checked in the app)');
select throws_ok($$select public.admin_set_ai_step_model('reference_design','gemini-4-neon','extreme','Better designs')$$,'23514',null,'a known thinking level only');
select throws_ok($$select public.admin_set_ai_step_model('reference_design','gemini-4-neon','high','')$$,'23514','Include a reason','with a reason');
select throws_ok($$select public.admin_set_ai_step_model('nonsense',null,null,'Clear it')$$,'23514',null,'a known step only, also when clearing');
select throws_ok($$select public.admin_set_ai_step_model('reference_design','gemini-4-neon',null,'No level')$$,'23514',null,'and a thinking level with a model');
select is(public.admin_ai_design_settings()->'steps'->0->>'model','gemini-4-neon','the choice is saved');
select lives_ok($$select public.admin_set_ai_step_model('reference_design',null,null,'Back to default')$$,'a choice can be cleared');
select is(jsonb_array_length(public.admin_ai_design_settings()->'steps'),0,'and is gone');
select throws_ok($$select public.admin_set_design_allowance(30000000,'Too much')$$,'23514',null,'the allowance stays at most $20');
select lives_ok($$select public.admin_set_design_allowance(5000000,'Stronger model')$$,'the admin raises the allowance');
select is((public.admin_ai_design_settings()->>'allowanceMicro')::bigint,5000000::bigint,'to five dollars');
reset role;
select ok(exists(select 1 from public.admin_audit_events where action='design_allowance_changed'),'and the change is logged');

select * from finish();
rollback;
