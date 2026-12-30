begin;
select no_plan();
-- GROS-PRIV-001. Tenant 101 owner = ...001, admin = ...006; operator = ...002. Synthetic seed only.

-- One private chat each, with the run log rows its reply and its email draft leave behind.
insert into public.conversations (id, tenant_id, creator_id, title) values
  ('00000000-0000-4000-8000-00000000c001', '00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000001', 'Owner private chat'),
  ('00000000-0000-4000-8000-00000000c006', '00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000006', 'Admin private chat');
insert into public.chat_messages (tenant_id, conversation_id, actor_id, role, body) values
  ('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-00000000c001', '00000000-0000-4000-8000-000000000001', 'assistant', 'Private reply to the owner'),
  ('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-00000000c006', '00000000-0000-4000-8000-000000000006', 'assistant', 'Private reply to the admin');
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select public.record_agent_run(jsonb_build_object('tenantId', '00000000-0000-4000-8000-000000000101', 'agent', r.agent, 'version', 'v1',
  'callerKey', r.caller_key, 'promptDigest', repeat('a', 64), 'provider', 'anthropic', 'model', 'test-model', 'verdict', 'ok',
  'output', jsonb_build_object('message', r.body), 'runKey', gen_random_uuid()))
  from (values ('gros-assistant', 'priv:owner:reply', 'Private reply to the owner'),
    ('reference-email-replicator', 'priv:owner:draft', 'Private draft for the owner'),
    ('gros-assistant', 'priv:admin:reply', 'Private reply to the admin')) r(agent, caller_key, body);

-- The server still reads the output: the Figma clone worker resumes a paid call from it.
select is((select output ->> 'message' from public.agent_runs where tenant_id = '00000000-0000-4000-8000-000000000101'
    and agent = 'reference-email-replicator' and version = 'v1' and provider = 'anthropic' and verdict = 'ok' and caller_key = 'priv:owner:draft'),
  'Private draft for the owner', 'the worker reads a recorded output');

select ok(not has_column_privilege(r, 'public.agent_runs', 'output', 'select'), r || ' has no right to the output column')
  from unnest(array['anon', 'authenticated']) r;

-- The admin, on the owner's private chat.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000006","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from public.chat_messages where conversation_id = '00000000-0000-4000-8000-00000000c001'), 0::bigint,
  'an admin cannot open the owner''s private chat');
select is((select count(*) from public.agent_runs where caller_key like 'priv:%' and verdict = 'ok'), 3::bigint,
  'an admin still sees how the workspace''s runs went');
select throws_ok($$select output from public.agent_runs where caller_key = 'priv:owner:reply'$$, '42501', null,
  'an admin cannot read the owner''s private reply in the run log');
select throws_ok($$select output from public.agent_runs where caller_key = 'priv:owner:draft'$$, '42501', null,
  'an admin cannot read an email drafted in the owner''s private chat');
select throws_ok($$select id from public.agent_runs where output ->> 'message' like 'Private%'$$, '42501', null,
  'an admin cannot guess the reply with a filter');

-- The owner, on the admin's private chat.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select is((select count(*) from public.chat_messages where conversation_id = '00000000-0000-4000-8000-00000000c006'), 0::bigint,
  'the owner cannot open an admin''s private chat');
select is((select count(*) from public.agent_runs where caller_key like 'priv:%' and verdict = 'ok'), 3::bigint,
  'the owner still sees how the workspace''s runs went');
select throws_ok($$select output from public.agent_runs where caller_key = 'priv:admin:reply'$$, '42501', null,
  'the owner cannot read an admin''s private reply in the run log');

-- A platform operator signs in with the same database role.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
select throws_ok($$select output from public.agent_runs where caller_key like 'priv:%'$$, '42501', null,
  'an operator cannot read private replies in the run log');

select * from finish();
rollback;
