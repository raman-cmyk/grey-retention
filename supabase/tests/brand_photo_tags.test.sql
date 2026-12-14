begin;
select no_plan();

-- PHOTO-TAG-001: design models and the design allowance (the photo tags
-- moved into brand_photo_checks in PHOTO-TAG-002).
-- Workspace 101: owner ...01; workspace 102: owner ...04; super admin ...02.

select ok(not bool_or(has_function_privilege(r, f, 'execute')),'browser roles cannot queue, claim, record or release photo tags')
  from unnest(array['anon','authenticated']) r,
       unnest(array['public.queue_brand_photo_tags(uuid,jsonb)','public.claim_brand_photo_tags(integer,uuid,uuid[])',
                    'public.record_brand_photo_tags(uuid,jsonb)','public.release_brand_photo_tags(uuid)']) f;
-- PHOTO-TAG-002: this pipeline is retired; brand_photo_checks is the one photo check.
select ok(not bool_or(has_function_privilege('service_role', f, 'execute')),'nobody runs the retired photo tag commands')
  from unnest(array['public.queue_brand_photo_tags(uuid,jsonb)','public.claim_brand_photo_tags(integer,uuid,uuid[])',
                    'public.record_brand_photo_tags(uuid,jsonb)','public.release_brand_photo_tags(uuid)']) f;
select ok(not bool_or(has_table_privilege(r, 'public.brand_photo_tags', p)),'nobody writes the retired photo tags table')
  from unnest(array['anon','authenticated','service_role']) r, unnest(array['insert','update','delete','truncate']) p;
select ok(not bool_or(has_table_privilege(r, t, 'select')),'members cannot read the model settings directly')
  from unnest(array['anon','authenticated']) r, unnest(array['public.ai_step_models','public.ai_design_settings']) t;
select ok(not bool_or(has_function_privilege(r, f, 'execute')),'jobs cannot change model settings')
  from unnest(array['anon','service_role']) r,
       unnest(array['public.admin_set_ai_step_model(text,text,text,text)','public.admin_set_design_allowance(bigint,text)']) f;
select is((select design_allowance_micro from public.ai_design_settings where id),3000000::bigint,'a design may spend $3 by default');

-- Members cannot reach the model settings.
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
set local role authenticated;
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
