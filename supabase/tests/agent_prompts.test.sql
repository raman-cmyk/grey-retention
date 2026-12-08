begin;
select plan(35);

-- ADM-PROMPTS. Super admin ...02 (seed); ...b2 is a plain platform admin;
-- owner ...01 is a store owner.
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-4000-8000-0000000000b2', 'helper-admin@grey-retention.test', now(), '{}');
insert into public.platform_admins (profile_id, role) values ('00000000-0000-4000-8000-0000000000b2', 'admin');

select ok(not bool_or(has_function_privilege(r, f, 'execute')), 'anon and service_role cannot run the admin prompt commands')
  from unnest(array['anon', 'service_role']) r,
    unnest(array['public.admin_prompts()', 'public.admin_prompt(text)',
      'public.admin_save_prompt(text,text,text,text,text,uuid)', 'public.admin_use_prompt(text,uuid,uuid)']) f;
select ok(has_function_privilege('service_role', 'public.active_agent_prompts()', 'execute')
  and not has_function_privilege('authenticated', 'public.active_agent_prompts()', 'execute'),
  'only the worker reads the active prompts');
select ok(not bool_or(has_table_privilege(r, t, p)), 'no browser access to the prompt tables')
  from unnest(array['anon', 'authenticated']) r,
    unnest(array['public.agent_prompt_versions', 'public.agent_prompt_active']) t,
    unnest(array['select', 'insert', 'update', 'delete']) p;
select throws_ok($$select * from public.active_agent_prompts()$$, '42501', null,
  'the worker read refuses a session without the service role');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
select throws_ok($$select public.admin_prompts()$$, '42501', null, 'an owner cannot read prompts');
select throws_ok($$select public.admin_prompt('section-tagger')$$, '42501', null, 'an owner cannot read an agent');
select throws_ok($$select public.admin_save_prompt('section-tagger', '1', repeat('x', 30), null, null, null)$$,
  '42501', null, 'an owner cannot edit prompts');
select throws_ok($$select public.admin_use_prompt('section-tagger', null, null)$$, '42501', null,
  'an owner cannot reset prompts');

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000b2', true);
select is((public.admin_prompts()->>'super')::boolean, false, 'a plain admin reads prompts');
select throws_ok($$select public.admin_save_prompt('section-tagger', '1', repeat('x', 30), null, null, null)$$,
  '42501', null, 'a plain admin cannot edit prompts');
select throws_ok($$select public.admin_use_prompt('section-tagger', null, null)$$, '42501', null,
  'a plain admin cannot reset prompts');

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', true);
select throws_ok($$select public.admin_save_prompt('section-tagger', '1', 'too short', null, null, null)$$, '23514', null,
  'instructions too short are refused');
select throws_ok($$select public.admin_save_prompt('Bad Name', '1', repeat('x', 30), null, null, null)$$, '23514', null,
  'a bad agent name is refused');
select throws_ok($$select public.admin_save_prompt('section-tagger', '1', repeat('x', 30), 'huge', null, null)$$,
  '23514', null, 'an unknown tier is refused');
select throws_ok($$select public.admin_save_prompt('section-tagger', '1', repeat('x', 30), null, repeat('n', 301), null)$$,
  '23514', null, 'a note over 300 characters is refused');
select throws_ok($$select public.admin_save_prompt('section-tagger', ' ', repeat('x', 30), null, null, null)$$,
  '23514', null, 'an empty code version is refused');
select throws_ok($$select public.admin_save_prompt('section-tagger', repeat('1', 31), repeat('x', 30), null, null, null)$$,
  '23514', null, 'a code version over 30 characters is refused');
select is(public.admin_save_prompt('section-tagger', '2026-11-11.1', '  Tag each section of the email carefully.  ',
  'review', 'Stricter tags', null), 1, 'the first edit is version 1');
select throws_ok($$select public.admin_save_prompt('section-tagger', '2026-11-11.1', repeat('x', 30), null, null, null)$$,
  'PT409', 'Prompt changed elsewhere', 'a page that still shows the code cannot overwrite version 1');
select is(public.admin_save_prompt('section-tagger', '2026-11-11.1', 'Tag each section, and say why each tag fits.',
  '', '', (public.admin_prompt('section-tagger')->>'activeId')::uuid), 2, 'the next edit is version 2');
select is((public.admin_prompts()->'active'->0->>'n')::int, 2, 'the newest edit is in use');
select is((public.admin_prompts()->'counts'->>'section-tagger')::int, 2, 'both versions are kept');
select is(public.admin_prompt('section-tagger')->'versions'->1->>'instructions',
  'Tag each section of the email carefully.', 'a version keeps its words, trimmed');
select is(public.admin_prompt('section-tagger')->'versions'->1->>'purpose', 'review', 'and its model tier');
select is(public.admin_prompt('section-tagger')->'versions'->0->>'purpose', null, 'an empty tier keeps the agent''s own');

-- Roll back to version 1, save again, then go back to the code.
create temp table ids as select
  (public.admin_prompt('section-tagger')->'versions'->0->>'id')::uuid as v2,
  (public.admin_prompt('section-tagger')->'versions'->1->>'id')::uuid as v1;
select throws_ok($$select public.admin_use_prompt('copywriter', (select v1 from ids), null)$$, 'PT409',
  'Version unavailable', 'a version of another agent cannot be used');
select throws_ok($$select public.admin_use_prompt('section-tagger', (select v1 from ids), (select v1 from ids))$$,
  'PT409', 'Prompt changed elsewhere', 'a page showing an older version in use is refused');
select lives_ok($$select public.admin_use_prompt('section-tagger', (select v1 from ids), (select v2 from ids))$$,
  'the super admin rolls back to version 1');
select lives_ok($$select public.admin_use_prompt('section-tagger', (select v1 from ids), (select v1 from ids))$$,
  'using the version in use again changes nothing');
select is(public.admin_save_prompt('section-tagger', '2026-11-11.1', 'Tag each section once more, carefully.',
  null, null, (select v1 from ids)), 3, 'a save after a roll back takes the next number');
select lives_ok($$select public.admin_use_prompt('section-tagger', null,
  (public.admin_prompt('section-tagger')->>'activeId')::uuid)$$, 'back to the instructions in code');
select lives_ok($$select public.admin_use_prompt('section-tagger', null, null)$$,
  'going back to code twice changes nothing');
select is((select string_agg(e->>'action', ',' order by (e->>'id')::bigint)
  from jsonb_array_elements(public.admin_audit_log()) e where e->>'target' = 'section-tagger'),
  'prompt_saved,prompt_saved,prompt_used,prompt_saved,prompt_reset', 'every real change is in the admin log');

-- The worker reads the edit in use.
select public.admin_use_prompt('section-tagger', (select v2 from ids), null);
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select is((select string_agg(agent || ':' || n || ':' || coalesce(purpose, '-'), ',') from public.active_agent_prompts()),
  'section-tagger:2:-', 'the worker reads the edit in use');
reset role;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-4000-8000-000000000002"}', true);
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', true);
set local role authenticated;
select public.admin_use_prompt('section-tagger', null, (select v2 from ids));
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select is((select count(*)::int from public.active_agent_prompts()), 0, 'and nothing after going back to code');

select * from finish();
rollback;
