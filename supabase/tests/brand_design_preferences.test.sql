begin;
select no_plan();

-- BDI-003: design preferences. Tenant 101: owner ...001, admin ...006, staff ...005.
-- Tenant 102: owner ...004. Synthetic seed only.

create function pg_temp.as_user(sub text) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',sub,'role','authenticated')::text,true)
$$;

-- No row yet: nothing to read.
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
set local role authenticated;
select is((select count(*) from public.brand_design_preferences),0::bigint,'no preferences yet');

-- The owner saves from a page that showed none (revision 0); saving again
-- from the page that showed revision 1 changes the same row.
select is(public.set_design_preferences('00000000-0000-4000-8000-000000000101',0,'pictures','framed','never'),1,
  'the owner saves his preferences: revision 1');
select is((select style||'/'||photos||'/'||text_emails from public.brand_design_preferences),
  'pictures/framed/never','all three are kept');
select is((select updated_by from public.brand_design_preferences),
  '00000000-0000-4000-8000-000000000001'::uuid,'with who saved them');
select is(public.set_design_preferences('00000000-0000-4000-8000-000000000101',1,'words','auto','auto'),2,
  'saving again changes them: revision 2');
select is((select count(*) from public.brand_design_preferences),1::bigint,'still one row');
select is((select style from public.brand_design_preferences),'words','the new choice is kept');

-- A save from an older page never undoes a newer one.
select throws_ok($$select public.set_design_preferences('00000000-0000-4000-8000-000000000101',1,'pictures','auto','auto')$$,
  'PT409',null,'a save from an older page is refused');
select throws_ok($$select public.set_design_preferences('00000000-0000-4000-8000-000000000101',null,'pictures','auto','auto')$$,
  'PT409',null,'a save that names no revision is refused');
select is((select style from public.brand_design_preferences),'words','and changes nothing');

-- Values outside the lists, and another workspace, are refused.
select throws_ok($$select public.set_design_preferences('00000000-0000-4000-8000-000000000101',2,'loud','auto','auto')$$,
  '23514',null,'an unknown style is refused');
select throws_ok($$select public.set_design_preferences('00000000-0000-4000-8000-000000000101',2,'auto',null,'auto')$$,
  '23514',null,'a missing choice is refused');
select throws_ok($$select public.set_design_preferences('00000000-0000-4000-8000-000000000102',0,'auto','auto','auto')$$,
  '42501',null,'another workspace is refused');

-- No direct writes, even for the owner.
select throws_ok($$insert into public.brand_design_preferences(tenant_id) values ('00000000-0000-4000-8000-000000000102')$$,
  '42501',null,'no direct insert');
select throws_ok($$update public.brand_design_preferences set style='pictures'$$,'42501',null,'no direct update');
select throws_ok($$delete from public.brand_design_preferences$$,'42501',null,'no direct delete');

-- An admin saves too; staff read but cannot save.
select pg_temp.as_user('00000000-0000-4000-8000-000000000006');
select is(public.set_design_preferences('00000000-0000-4000-8000-000000000101',2,'balanced','full','auto'),3,
  'an admin saves');
select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
select is((select style from public.brand_design_preferences),'balanced','staff read them');
select throws_ok($$select public.set_design_preferences('00000000-0000-4000-8000-000000000101',3,'words','full','auto')$$,
  '42501',null,'staff cannot save');
select is((select style from public.brand_design_preferences),'balanced','and nothing changed');

-- The other workspace keeps its own, and neither sees the other's.
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select is((select count(*) from public.brand_design_preferences),0::bigint,'other workspaces see nothing');
select is(public.set_design_preferences('00000000-0000-4000-8000-000000000102',0,'words','auto','auto'),1,
  'the other owner saves his own');
select throws_ok($$select public.set_design_preferences('00000000-0000-4000-8000-000000000101',3,'words','auto','auto')$$,
  '42501',null,'and cannot save for the first workspace');
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select is((select count(*) from public.brand_design_preferences),1::bigint,'the first owner sees only his own');
select is((select style from public.brand_design_preferences),'balanced','unchanged by the other workspace');

-- Anonymous callers and the worker have no way to write.
reset role;
select ok(not has_function_privilege('anon','public.set_design_preferences(uuid,integer,text,text,text)','execute')
  and not has_function_privilege('service_role','public.set_design_preferences(uuid,integer,text,text,text)','execute'),
  'only signed-in people call the command');
select ok((select prosecdef and 'search_path=""' = any(proconfig) from pg_proc
  where oid = 'public.set_design_preferences(uuid,integer,text,text,text)'::regprocedure),
  'it runs as its owner with an empty search path');
select ok(not has_table_privilege('anon','public.brand_design_preferences','select'),'anon cannot read');
select ok(not bool_or(has_table_privilege(r,'public.brand_design_preferences',p)),'nobody writes directly')
  from unnest(array['anon','authenticated','service_role']) r, unnest(array['insert','update','delete','truncate']) p;
select ok(has_table_privilege('service_role','public.brand_design_preferences','select'),'the worker reads them');
select ok((select relrowsecurity from pg_class where oid = 'public.brand_design_preferences'::regclass),'RLS is on');

select * from finish();
rollback;
