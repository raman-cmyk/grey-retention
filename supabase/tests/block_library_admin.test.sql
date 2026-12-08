begin;
select plan(33);

-- ADM-TEMPLATES. Super admin ...02 (seed); ...b4 is a plain platform admin;
-- owner ...01 owns workspace ...101, which follows brand A.
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-4000-8000-0000000000b4', 'blocks-admin@grey-retention.test', now(), '{}');
insert into public.platform_admins (profile_id, role) values ('00000000-0000-4000-8000-0000000000b4', 'admin');

create function pg_temp.bp() returns jsonb language sql as $$
  select jsonb_build_object('version', 1, 'width', 600, 'page', '#f2f2f2', 'body', '#ffffff', 'bottom', 0,
    'margin', jsonb_build_object('top', 0, 'bottom', 0),
    'sections', jsonb_build_array(jsonb_build_object('ordinal', 1, 'kind', 'hero', 'unsupported', null, 'background', null,
      'items', '[]'::jsonb)))
$$;
create function pg_temp.k(n int) returns text language sql as $$ select encode(extensions.digest('bla-' || n, 'sha256'), 'hex') $$;
create function pg_temp.email(n int) returns uuid language plpgsql as $$
declare m uuid;
begin
  insert into public.inbox_messages(mailbox_id, message_key, uidvalidity, uid, raw_bytes, subject, received_at, synthetic, state)
    select id, pg_temp.k(n), 1, 9500 + n, 10, 'Email ' || n, now(), true, 'too_large'
    from public.inbox_mailboxes where key = 'fake' returning id into m;
  insert into public.competitor_emails(capture_id, external_id, received_at, subject, text_content, safe_html, micro, synthetic, inbox_message_id)
    select id, 'msg:bla' || n, now(), 'Email', 'x', '<p>x</p>', '{}', false, m
    from public.competitor_captures where domain = 'bla-a.example';
  return m;
end $$;
create function pg_temp.block(n int, kind text, message uuid, t uuid default null, quality text default 'passed')
returns uuid language plpgsql as $$
declare b uuid;
begin
  insert into public.library_blocks(tenant_id, source, version, fingerprint, kind, roles, facts, blueprint, quality, failure, uses,
      brands, geometry_message)
    values (t, case when t is null then 'inbox' else 'upload' end, 1,
      left(encode(extensions.digest('blb-' || n, 'sha256'), 'hex'), 32), kind, '{headline}', '{}', pg_temp.bp(), quality,
      case when quality = 'failed' then 'not_alike' end, n, 1, message)
    returning id into b;
  if message is not null then
    insert into public.library_block_sources(block_id, inbox_message_id, ordinal) values (b, message, n);
  end if;
  return b;
end $$;
create function pg_temp.shown(b uuid) returns timestamptz language sql security definer as $$
  select updated_at from public.library_blocks where id = b
$$;
create function pg_temp.usable(b uuid) returns boolean language sql security definer as $$
  select exists (select 1 from public.library_blocks_for('00000000-0000-4000-8000-000000000101') x where x.id = b)
$$;
grant execute on all functions in schema pg_temp to authenticated;

select public.enqueue_inbox_poll('fake');
insert into public.competitor_captures(domain) values ('bla-a.example');
insert into public.competitor_subscriptions(tenant_id, capture_id, label, created_by)
  select '00000000-0000-4000-8000-000000000101', id, 'Brand A', '00000000-0000-4000-8000-000000000001'
  from public.competitor_captures where domain = 'bla-a.example';
select set_config('test.m', pg_temp.email(1)::text, true);
select set_config('test.hero', pg_temp.block(1, 'hero', current_setting('test.m')::uuid)::text, true);
select set_config('test.text', pg_temp.block(2, 'text', current_setting('test.m')::uuid)::text, true);
select set_config('test.bad', pg_temp.block(3, 'hero', current_setting('test.m')::uuid, null, 'failed')::text, true);
select set_config('test.mine', pg_temp.block(4, 'text', null, '00000000-0000-4000-8000-000000000101')::text, true);

select ok(not bool_or(has_function_privilege(r, f, 'execute')), 'anon and service_role cannot run the block commands')
  from unnest(array['anon', 'service_role']) r,
    unnest(array['public.admin_library_blocks(text,text,integer)',
      'public.admin_retire_block(uuid,boolean,text,timestamptz)',
      'public.admin_fix_block(uuid,text,timestamptz)']) f;
select ok(not bool_or(has_table_privilege(r, 'public.library_block_retired', p)), 'no browser access to retired blocks')
  from unnest(array['anon', 'authenticated']) r, unnest(array['select', 'insert', 'update', 'delete']) p;

-- The job sees both passed blocks before anything is retired.
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select ok(pg_temp.usable(current_setting('test.hero')::uuid), 'the planner may use the hero block');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-8000-000000000001',
  'role', 'authenticated')::text, true);
select throws_ok($$select public.admin_library_blocks()$$, '42501', null, 'an owner cannot read the library admin');

-- A plain admin reads, but cannot change.
select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-8000-0000000000b4',
  'role', 'authenticated')::text, true);
select is((public.admin_library_blocks()->>'super')::boolean, false, 'a plain admin is told it is not a super admin');
select is((public.admin_library_blocks()->'counts'->>'inUse')::int, 2, 'two shared blocks are in use');
select is((public.admin_library_blocks()->'counts'->>'failed')::int, 1, 'one failed its check');
select is((public.admin_library_blocks('hero')->>'total')::int, 1, 'one hero block in use');
select is((public.admin_library_blocks(null, 'failed')->'blocks'->0->>'failure'), 'not_alike', 'a failed block shows why');
select throws_ok($$select public.admin_library_blocks('poster')$$, '23514', null, 'an unknown kind is refused');
select throws_ok($$select public.admin_library_blocks(null, 'gone')$$, '23514', null, 'an unknown state is refused');
select throws_ok(format($$select public.admin_retire_block(%L, true, 'Too busy', %L)$$, current_setting('test.hero'),
  pg_temp.shown(current_setting('test.hero')::uuid)), '42501', null, 'a plain admin cannot retire a block');
select throws_ok(format($$select public.admin_fix_block(%L, 'hero_image', %L)$$, current_setting('test.hero'),
  pg_temp.shown(current_setting('test.hero')::uuid)), '42501', null, 'a plain admin cannot fix a block');

-- The super admin retires the hero block.
select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-8000-000000000002',
  'role', 'authenticated')::text, true);
select throws_ok(format($$select public.admin_retire_block(%L, true, 'x', %L)$$, current_setting('test.hero'),
  pg_temp.shown(current_setting('test.hero')::uuid)), '23514', null, 'a reason is needed');
select throws_ok(format($$select public.admin_retire_block(%L, true, 'Too busy', %L)$$, current_setting('test.hero'),
  '2001-01-01'), 'PT409', 'Block changed elsewhere', 'a stale page is refused');
select lives_ok(format($$select public.admin_retire_block(%L, true, ' Too busy for small stores ', %L)$$,
  current_setting('test.hero'), pg_temp.shown(current_setting('test.hero')::uuid)), 'the super admin retires it');
select throws_ok(format($$select public.admin_retire_block(%L, true, 'Again', %L)$$, current_setting('test.hero'),
  pg_temp.shown(current_setting('test.hero')::uuid)), 'PT409', 'Block already retired', 'retiring twice is refused');
select is(public.admin_library_blocks(null, 'retired')->'blocks'->0->>'retiredReason', 'Too busy for small stores',
  'the retired list shows the reason');
select is(public.admin_library_blocks(null, 'retired')->'blocks'->0->>'retiredBy', 'admin@grey-retention.test',
  'and who retired it');
reset role;
select is((select a.detail->>'reason' from public.admin_audit_events a where a.action = 'block_retired'),
  'Too busy for small stores', 'the admin log has it');

-- No store builds with it any more; the other block stays.
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select ok(not pg_temp.usable(current_setting('test.hero')::uuid), 'the planner no longer gets the retired block');
select ok(pg_temp.usable(current_setting('test.text')::uuid), 'the other block stays');
select is((select array_agg(c.id) from public.library_blocks_check('00000000-0000-4000-8000-000000000101',
  array[current_setting('test.hero')::uuid]) c ), null, 'the copy check refuses it too');
reset role;

-- Bring it back, and fix the text block's labels.
set local role authenticated;
select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-8000-000000000002',
  'role', 'authenticated')::text, true);
select lives_ok(format($$select public.admin_retire_block(%L, false, null, %L)$$, current_setting('test.hero'),
  pg_temp.shown(current_setting('test.hero')::uuid)), 'the super admin brings it back');
select throws_ok(format($$select public.admin_retire_block(%L, true, 'Busy', %L)$$, current_setting('test.bad'),
  pg_temp.shown(current_setting('test.bad')::uuid)), 'PT409', 'Block unavailable', 'a failed block cannot be retired');
select throws_ok(format($$select public.admin_fix_block(%L, 'text', %L)$$, current_setting('test.mine'),
  pg_temp.shown(current_setting('test.mine')::uuid)), 'PT409', 'Block unavailable', 'a store''s own block is never changed here');
select set_config('test.before', pg_temp.shown(current_setting('test.text')::uuid)::text, true);
select throws_ok(format($$select public.admin_fix_block(%L, null, %L)$$, current_setting('test.text'),
  current_setting('test.before')), '23514', null, 'a section type is needed');
select throws_ok(format($$select public.admin_fix_block(%L, 'poster', %L)$$, current_setting('test.text'),
  current_setting('test.before')), '23514', null, 'an unknown section type is refused');
select lives_ok(format($$select public.admin_fix_block(%L, 'offer_banner', %L)$$, current_setting('test.text'),
  current_setting('test.before')), 'the super admin fixes the section type');
select throws_ok(format($$select public.admin_fix_block(%L, 'faq', %L)$$, current_setting('test.text'),
  current_setting('test.before')), 'PT409', 'Block changed elsewhere', 'the page from before the fix is now stale');
select throws_ok(format($$select public.admin_fix_block(%L, 'offer_banner', %L)$$, current_setting('test.text'),
  pg_temp.shown(current_setting('test.text')::uuid)), 'PT409', 'Block labels unchanged', 'no change is refused');
select is((public.admin_library_blocks('text')->'blocks'->0->>'family'), 'offer_banner',
  'the block keeps its kind with the new section type');
reset role;

select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select ok(pg_temp.usable(current_setting('test.hero')::uuid), 'a block brought back is picked again');
reset role;

select * from finish();
rollback;
