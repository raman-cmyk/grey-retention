begin;
select plan(64);

-- UI-BRAND-12: tone sliders, website colors, undo and own angles. Owner
-- ...01 and staff ...05 are in workspace 101; owner ...04 runs workspace 102.
create function pg_temp.as_user(sub text) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',sub,'role','authenticated')::text,true)
$$;
create function pg_temp.owner() returns void language sql as $$ select pg_temp.as_user('00000000-0000-4000-8000-000000000001') $$;
create function pg_temp.t() returns uuid language sql immutable as $$ select '00000000-0000-4000-8000-000000000101'::uuid $$;
create function pg_temp.change(p text, g text default '') returns bigint language sql as $$
  select id from public.undoable_brand_changes(pg_temp.t()) where part = p and target = g
$$;
create function pg_temp.brand() returns public.brand_profiles language sql security definer as $$
  select * from public.brand_profiles where tenant_id = pg_temp.t()
$$;
create function pg_temp.kit() returns text language sql security definer as $$
  select coalesce(main_color,'none')||':'||array_to_string(colors,',') from public.brand_kits where tenant_id = pg_temp.t()
$$;
create function pg_temp.kit_rev() returns integer language sql security definer as $$
  select coalesce((select revision from public.brand_kits where tenant_id = pg_temp.t()),0)
$$;
create function pg_temp.section_rev(s text) returns integer language sql security definer as $$
  select coalesce((select revision from public.brand_profile_sections where tenant_id = pg_temp.t() and section = s),0)
$$;
create function pg_temp.angle(w text) returns public.brand_angles language sql security definer as $$
  select * from public.brand_angles where words = w and tenant_id = pg_temp.t()
$$;
create function pg_temp.say(v text) returns jsonb language sql as $$
  select public.save_brand_section(pg_temp.t(),'tone',pg_temp.section_rev('tone'),'{}'::jsonb,'{}',
    jsonb_build_object('voice',v,'prohibitions',(pg_temp.brand()).prohibitions),(pg_temp.brand()).revision)
$$;
delete from public.brand_kits where tenant_id = pg_temp.t();
delete from public.brand_angles where tenant_id = pg_temp.t();
select set_config('test.voice',(pg_temp.brand()).voice,true);

-- Grants.
select ok(not bool_or(has_table_privilege(r,'public.'||x,p)),'no role writes '||x||' directly')
  from unnest(array['brand_tone','brand_site_colors','brand_changes']) x, unnest(array['anon','authenticated','service_role']) r,
    unnest(array['insert','update','delete','truncate']) p group by x;
select ok(not bool_or(has_table_privilege(r,'public.brand_changes','select')),'what changed is read only through the command')
  from unnest(array['anon','authenticated','service_role']) r;
select ok(bool_and(relrowsecurity),'row level security is on') from pg_class
  where oid in ('public.brand_tone'::regclass,'public.brand_site_colors'::regclass,'public.brand_changes'::regclass);
select ok(bool_and(has_function_privilege('authenticated',f,'execute') and not has_function_privilege('anon',f,'execute')
    and not has_function_privilege('service_role',f,'execute')),'a signed-in person only')
  from unnest(array['public.set_brand_tone(uuid,text,smallint)','public.undoable_brand_changes(uuid)',
    'public.undo_brand_change(uuid,bigint)','public.add_own_angle(uuid,text,text,text)',
    'public.save_brand_section(uuid,text,integer,jsonb,text[],jsonb,integer)','public.apply_brand_suggestion(uuid,text,integer,jsonb)',
    'public.save_brand_colors(uuid,integer,text[])','public.choose_brand_fonts(uuid,text,text)',
    'public.set_brand_logo(uuid,text,text)','public.decide_brand_angle(uuid,integer,text,text,text,text)']) f;
select ok(not bool_or(has_function_privilege(r,p.oid,'execute')),'the commands'' own bodies are out of reach')
  from pg_proc p, unnest(array['anon','authenticated','service_role']) r
  where p.pronamespace = 'private'::regnamespace and (p.proname like 'write\_brand\_%'
    or p.proname in ('brand_part_state','note_brand_change','latest_brand_changes'));
select ok(has_function_privilege('service_role','public.record_site_colors(uuid,uuid,text[])','execute')
  and not has_function_privilege('authenticated','public.record_site_colors(uuid,uuid,text[])','execute'),'only the worker keeps website colors');

-- Tone sliders.
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
select throws_ok($$select public.set_brand_tone(pg_temp.t(),'energy',2::smallint)$$,'42501',null,'staff cannot move a slider');
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select throws_ok($$select public.set_brand_tone(pg_temp.t(),'energy',2::smallint)$$,'42501',null,'nor another workspace''s owner');
select pg_temp.owner();
select lives_ok($$select public.set_brand_tone(pg_temp.t(),'energy',2::smallint)$$,'the owner moves a slider');
select lives_ok($$select public.set_brand_tone(pg_temp.t(),'warmth',5::smallint)$$,'and another');
select is((select coalesce(formality::text,'-')||energy||warmth from public.brand_tone),'-25','each slider is kept by itself');
select lives_ok($$select public.set_brand_tone(pg_temp.t(),'energy',null)$$,'he takes one back');
select is((select coalesce(energy::text,'-')||warmth from public.brand_tone),'-5','and it says nothing again');
select throws_ok($$select public.set_brand_tone(pg_temp.t(),'energy',6::smallint)$$,'23514',null,'only 1 to 5');
select throws_ok($$select public.set_brand_tone(pg_temp.t(),'humor',3::smallint)$$,'23514',null,'only the three sliders');
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select is((select count(*)::int from public.brand_tone),0,'another workspace sees nothing');

-- Undo: voice, on a brand he had approved.
select pg_temp.owner();
select throws_ok($$select public.undo_brand_change(pg_temp.t(),0)$$,'PT409',null,'nothing to undo');
do $$ begin perform public.approve_brand(pg_temp.t(),(pg_temp.brand()).revision); end $$;
select ok((pg_temp.say('Short and dry.')->>'brand_changed')::boolean,'he changes his voice');
do $$ begin perform public.approve_brand(pg_temp.t(),(pg_temp.brand()).revision); end $$;
select ok((pg_temp.say('Long and warm.')->>'brand_changed')::boolean,'and once more, not approved yet');
select is((select count(*)::int from public.undoable_brand_changes(pg_temp.t()) where part='section'),1,'one Undo for the part');
select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
select throws_ok($$select * from public.undoable_brand_changes(pg_temp.t())$$,'42501',null,'staff cannot see what to undo');
select pg_temp.owner();
select set_config('test.change',pg_temp.change('section','tone')::text,true);
select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
select throws_ok(format('select public.undo_brand_change(pg_temp.t(),%s)',current_setting('test.change')),'42501',null,'nor undo it');
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select throws_ok(format('select public.undo_brand_change(%L,%s)','00000000-0000-4000-8000-000000000102',current_setting('test.change')),'PT409',null,
  'another owner cannot reach it through his own workspace');
select pg_temp.owner();
select ok(public.undo_brand_change(pg_temp.t(),pg_temp.change('section','tone')),'he undoes the last change');
select is((pg_temp.brand()).voice,'Short and dry.','the voice before it is back');
select is((pg_temp.brand()).approved_revision,null,'a version he had not approved still waits for him');
select throws_ok(format('select public.undo_brand_change(pg_temp.t(),%s)',current_setting('test.change')),'PT409',null,'the same change is undone once');
do $$ begin perform public.approve_brand(pg_temp.t(),(pg_temp.brand()).revision); end $$;
select ok(public.undo_brand_change(pg_temp.t(),pg_temp.change('section','tone')),'and the one before it');
select is((pg_temp.brand()).voice,current_setting('test.voice'),'back to the first voice');
select is((pg_temp.brand()).approved_revision,(pg_temp.brand()).revision,'an approved brand stays approved');
select is(pg_temp.change('section','tone'),null,'nothing is left to undo');
-- A change made elsewhere in between.
do $$ begin perform pg_temp.say('One more try.'); end $$;
do $$ begin perform public.save_brand(pg_temp.t(),(pg_temp.brand()).revision,(pg_temp.brand()).brand_name,(pg_temp.brand()).domain,
  (pg_temp.brand()).positioning,'Set in setup.',(pg_temp.brand()).prohibitions); end $$;
select is(pg_temp.change('section','tone'),null,'a later change made elsewhere is never lost by an Undo');

-- Undo: colors.
select is(public.save_brand_colors(pg_temp.t(),pg_temp.kit_rev(),array['#112233','#445566']),1,'he picks his colors');
do $$ begin perform public.save_brand_colors(pg_temp.t(),pg_temp.kit_rev(),array['#445566','#112233']); end $$;
do $$ begin perform public.save_brand_colors(pg_temp.t(),pg_temp.kit_rev(),array['#445566','#112233']); end $$;
do $$ begin perform public.undo_brand_change(pg_temp.t(),pg_temp.change('colors')); end $$;
select is(pg_temp.kit(),'#112233:#112233,#445566','saving the same twice is one change');
do $$ begin perform public.undo_brand_change(pg_temp.t(),pg_temp.change('colors')); end $$;
select is(pg_temp.kit(),'none:','back to before he picked any');

-- Colors read from pasted text, which he never approved.
reset role;
update public.brand_kits set colors=array['#abcdef'],main_color=null,approved_by=null,synthetic=true where tenant_id=pg_temp.t();
set local role authenticated;
do $$ begin perform public.save_brand_colors(pg_temp.t(),pg_temp.kit_rev(),array['#112233']); end $$;
select ok((select approved_by is not null and not synthetic from public.brand_kits where tenant_id=pg_temp.t()),'his own colors are approved');
do $$ begin perform public.undo_brand_change(pg_temp.t(),pg_temp.change('colors')); end $$;
select ok((select approved_by is null and synthetic from public.brand_kits where tenant_id=pg_temp.t()),'an Undo never approves colors for him');
select is(pg_temp.kit(),'none:#abcdef','and they are back');

-- Another workspace's owner, straight at this one.
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select throws_ok($$select * from public.undoable_brand_changes(pg_temp.t())$$,'42501',null,'another owner cannot see what to undo here');
select throws_ok($$select public.undo_brand_change(pg_temp.t(),1)$$,'42501',null,'nor undo it');
select throws_ok($$select public.add_own_angle(pg_temp.t(),'Made to be repaired')$$,'42501',null,'nor add an angle');
select pg_temp.owner();

-- Undo: logo.
do $$ begin perform public.set_brand_logo(pg_temp.t(),'light','https://cdn.example/mine.png'); end $$;
select isnt(pg_temp.change('logo','light'),null,'his logo can be undone');
select is(pg_temp.change('logo','dark'),null,'the other background did not change');
do $$ begin perform public.undo_brand_change(pg_temp.t(),pg_temp.change('logo','light')); end $$;
select is((select own_light from public.brand_logos where tenant_id=pg_temp.t()),null,'the website''s logo is back');

-- An angle in his own words.
select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
select throws_ok($$select public.add_own_angle(pg_temp.t(),'Made to be repaired')$$,'42501',null,'staff cannot add an angle');
select pg_temp.owner();
select lives_ok($$select public.add_own_angle(pg_temp.t(),' Made to be repaired ','hikers','founder')$$,'the owner adds one');
select is((select state||':'||found_in||':'||niche||':'||kind from pg_temp.angle('Made to be repaired')),'approved:owner:hikers:founder',
  'approved because he wrote it');
select is((select label from public.undoable_brand_changes(pg_temp.t()) where part='angle' order by id desc limit 1),'Made to be repaired','adding it is what Undo takes back');
do $$ begin perform public.undo_brand_change(pg_temp.t(),(select max(id) from public.undoable_brand_changes(pg_temp.t()) where part='angle')); end $$;
select is((pg_temp.angle('Made to be repaired')).state,'rejected','then no email uses it');
do $$ begin perform public.add_own_angle(pg_temp.t(),'Made to be repaired','hikers','founder'); end $$;
select is((pg_temp.angle('Made to be repaired')).state,'approved','he can add it again');
select throws_ok($$select public.add_own_angle(pg_temp.t(),'made to be REPAIRED!')$$,'PT409','Already approved','the same reason once');
select throws_ok($$select public.add_own_angle(pg_temp.t(),'Short')$$,'23514',null,'too short to be a reason');
do $$ begin perform public.decide_brand_angle((pg_temp.angle('Made to be repaired')).id,(pg_temp.angle('Made to be repaired')).revision,'reject'); end $$;
select is((select label from public.undoable_brand_changes(pg_temp.t()) where part='angle'),'Made to be repaired','Not us can be undone');
do $$ begin perform public.undo_brand_change(pg_temp.t(),(select id from public.undoable_brand_changes(pg_temp.t()) where part='angle')); end $$;
select is((pg_temp.angle('Made to be repaired')).state,'approved','and it is approved again');
do $$ begin perform public.decide_brand_angle((pg_temp.angle('Made to be repaired')).id,(pg_temp.angle('Made to be repaired')).revision,'reject'); end $$;
do $$ begin for i in 1..6 loop perform public.add_own_angle(pg_temp.t(),'Another good reason number '||i); end loop; end $$;
select throws_ok($$select public.add_own_angle(pg_temp.t(),'Reason seven is too many')$$,'PT409','Six angles are approved','six at most');
select throws_ok($$select public.undo_brand_change(pg_temp.t(),pg_temp.change('angle',(pg_temp.angle('Made to be repaired')).id::text))$$,
  'PT409','Six angles are approved','an Undo does not get around the six');

-- Website colors, kept by the Site reader's job.
reset role;
insert into public.job_runs(id,tenant_id,kind,idempotency_key,input,created_by,created_at,status,lease_token,lease_until)
  select x.id::uuid,pg_temp.t(),'brand.read_site',x.id,'{"domain":"www.cedar-lane.example"}','00000000-0000-4000-8000-000000000001',now()-x.age,
    'running','00000000-0000-4000-8000-00000000aaaa',now()+interval '1 minute'
  from (values ('00000000-0000-4000-8000-00000000c001',interval '1 hour'),('00000000-0000-4000-8000-00000000c002',interval '0')) x(id,age);
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select ok(public.record_site_colors('00000000-0000-4000-8000-00000000c002','00000000-0000-4000-8000-00000000aaaa',array['#1d3b2f','#f4efe6']),'the read keeps its colors');
select ok(not public.record_site_colors('00000000-0000-4000-8000-00000000c001','00000000-0000-4000-8000-00000000aaaa',array['#000000']),'an older read never replaces them');
select throws_ok($$select public.record_site_colors('00000000-0000-4000-8000-00000000c002','00000000-0000-4000-8000-00000000aaaa',array['red'])$$,'23514',null,'only real colors');
select throws_ok($$select public.record_site_colors('00000000-0000-4000-8000-00000000c002',gen_random_uuid(),array['#1d3b2f'])$$,'PT409',null,'only under the job''s own lease');
set local role authenticated;
select pg_temp.owner();
select is((select domain||' '||array_to_string(colors,',') from public.brand_site_colors),'cedar-lane.example #1d3b2f,#f4efe6','the owner sees them');
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select is((select count(*)::int from public.brand_site_colors),0,'another workspace does not');

select * from finish();
rollback;
