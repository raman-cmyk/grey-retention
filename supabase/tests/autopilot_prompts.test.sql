begin;
select no_plan();

-- AUTO-PROMPT-001: the admin team (...02 super, ...05 plain) and the server
-- read what Autopilot is told; only a super admin changes it; a store's
-- owner (...01) sees nothing.
create function pg_temp.as_user(sub text) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',sub,'role','authenticated')::text,true)
$$;
create function pg_temp.card(name text,words text default 'Send useful emails.') returns jsonb language sql as $$
  select jsonb_build_object('kind','strategy','name',name,'when','Always','text',words,'industries','[]'::jsonb,'off',false)
$$;
insert into public.platform_admins(profile_id,role) values ('00000000-0000-4000-8000-000000000005','admin') on conflict (profile_id) do nothing;

select ok(not bool_or(has_table_privilege(r,'public.autopilot_prompts',p)),'nobody writes the table directly')
  from unnest(array['anon','authenticated','service_role']) r, unnest(array['insert','update','delete','truncate']) p;
select ok(not bool_or(has_table_privilege(r,'public.autopilot_prompt_versions',p)),'nor the earlier versions')
  from unnest(array['anon','authenticated','service_role']) r, unnest(array['insert','update','delete','truncate']) p;
select ok(not has_column_privilege('authenticated','public.autopilot_prompts','updated_by','select')
  and not has_column_privilege('authenticated','public.autopilot_prompt_versions','saved_by','select'),'who changed a prompt stays in the admin log');
select ok(not bool_or(has_function_privilege(r, f, 'execute')),'visitors and jobs cannot run the commands')
  from unnest(array['anon','service_role']) r, unnest(array['public.admin_save_autopilot_prompt(text,jsonb,integer)',
    'public.admin_reset_autopilot_prompt(text,integer)']) f;
select ok(not has_any_column_privilege('anon','public.autopilot_prompts','select'),'visitors read nothing');
select ok(has_column_privilege('service_role','public.autopilot_prompts','card','select'),'the server reads the prompts');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select throws_ok($$select public.admin_save_autopilot_prompt('strategy-story',pg_temp.card('Mine'),0)$$,'42501',null,'an owner cannot change a prompt');
select throws_ok($$select public.admin_reset_autopilot_prompt('strategy-story',1)$$,'42501',null,'or reset one');
select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
select throws_ok($$select public.admin_save_autopilot_prompt('strategy-story',pg_temp.card('Mine'),0)$$,'42501','Super admin required','a plain admin cannot either');
select throws_ok($$select public.admin_reset_autopilot_prompt('strategy-story',1)$$,'42501','Super admin required','nor reset one');

select pg_temp.as_user('00000000-0000-4000-8000-000000000002');
select is(public.admin_save_autopilot_prompt('strategy-story',pg_temp.card('Story, mine'),0),1,'a super admin changes one of the originals');
select throws_ok($$select public.admin_save_autopilot_prompt('strategy-story',pg_temp.card('Late'),0)$$,'PT409','Autopilot prompt changed','not over a version he has not seen');
select is(public.admin_save_autopilot_prompt('own-1',pg_temp.card('New one'),0),1,'and makes a new one');
select throws_ok($$select public.admin_save_autopilot_prompt('Bad Key',pg_temp.card('x'),0)$$,'23514',null,'a known kind of key only');
select throws_ok($$select public.admin_save_autopilot_prompt('own-2',pg_temp.card('x',''),0)$$,'23514',null,'a prompt has words');
select throws_ok($$select public.admin_save_autopilot_prompt('own-2',pg_temp.card('x',repeat('a',3001)),0)$$,'23514',null,'and not too many');
select throws_ok($$select public.admin_save_autopilot_prompt('own-2',pg_temp.card('x')||'{"kind":"other"}',0)$$,'23514',null,'and a kind GROS knows');

select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
select is((select count(*) from public.autopilot_prompts),2::bigint,'a plain admin reads them');
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select is((select count(*) from public.autopilot_prompts),0::bigint,'a store reads none of them');
select is((select count(*) from public.autopilot_prompt_versions),0::bigint,'nor an earlier version');

select pg_temp.as_user('00000000-0000-4000-8000-000000000002');
select throws_ok($$select public.admin_reset_autopilot_prompt('strategy-story',9)$$,'PT409','Autopilot prompt changed','a reset needs the version seen');
select lives_ok($$select public.admin_reset_autopilot_prompt('strategy-story',1)$$,'an original goes back');
select is(public.admin_save_autopilot_prompt('strategy-story',pg_temp.card('Again'),2),3,'and can be changed again');
select results_eq($$select revision,card->>'name' from public.autopilot_prompt_versions where key='strategy-story' order by revision$$,
  $$values (1,'Story, mine'),(3,'Again')$$,'every saved text stays');
select lives_ok($$select public.admin_reset_autopilot_prompt('own-1',1)$$,'a new one is deleted');
select throws_ok($$select public.admin_save_autopilot_prompt('own-1',pg_temp.card('Back'),2)$$,'PT409','Autopilot prompt changed','and does not come back from an old window');
reset role;
select is((select count(*) from public.admin_audit_events where action like 'autopilot_prompt%'),5::bigint,'every change is logged');
select * from finish();
rollback;
