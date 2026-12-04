begin;
select plan(63);

-- GROS-INS-003. Owner ...01 of workspace 101 (not a platform admin);
-- platform admin ...02. One real brand with an Observer original (and its
-- email), followed by workspace 101; a brand it stopped following and one
-- nobody follows.
insert into public.competitor_captures(domain, synthetic, alias_slug, brand_name, subscription_status)
values ('picks-real.test', false, 'observer-picks-real', 'Picks Real', 'subscribed'),
  ('picks-asked.test', false, 'observer-picks-asked', null, 'pending'),
  ('picks-stopped.test', false, 'observer-picks-stopped', null, 'subscribed'),
  ('picks-lonely.test', false, 'observer-picks-lonely', null, 'subscribed');
insert into public.inbox_mailboxes(key, transport) values ('gmail', 'gmail_imap') on conflict (key) do nothing;
insert into public.inbox_messages(mailbox_id, message_key, uidvalidity, uid, transport_id, raw_path, raw_sha256, raw_bytes,
  received_at, synthetic, state, method, capture_id, from_domain)
select m.id, repeat('c', 64), 998001, 998001, 'observer:picks-email', 'gmail/' || repeat('c', 64) || '.eml', repeat('c', 64), 100,
  '2026-11-20T10:00:00Z', false, 'assigned', 'alias', c.id, 'news.picks-real.test'
from public.inbox_mailboxes m, public.competitor_captures c where m.key = 'gmail' and c.domain = 'picks-real.test';
insert into public.inbox_messages(mailbox_id, message_key, uidvalidity, uid, transport_id, raw_path, raw_sha256, raw_bytes,
  received_at, synthetic, state, method, from_domain)
select m.id, repeat('d', 64), 998001, 998002, '998002', 'gmail/' || repeat('d', 64) || '.eml', repeat('d', 64), 100,
  '2026-11-21T10:00:00Z', false, 'unassigned', null, 'news.picks-real.test'
from public.inbox_mailboxes m where m.key = 'gmail';
-- A sender no brand has claimed yet.
insert into public.inbox_messages(mailbox_id, message_key, uidvalidity, uid, transport_id, raw_path, raw_sha256, raw_bytes,
  received_at, synthetic, state, method, from_domain)
select m.id, repeat('e', 64), 998001, 998003, '998003', 'gmail/' || repeat('e', 64) || '.eml', repeat('e', 64), 100,
  '2026-11-22T10:00:00Z', false, 'unassigned', null, 'mail.picks-nobody.test'
from public.inbox_mailboxes m where m.key = 'gmail';
insert into public.competitor_emails(capture_id, external_id, received_at, subject, text_content, safe_html, micro, synthetic, inbox_message_id,
  screenshot_path, screenshot_width, screenshot_height)
select c.id, 'msg:picks', '2026-11-20T10:00:00Z', 'Thirty percent off', 'Hello', '<p>Hello</p>', '{"strips": ["Hero", "CTA"]}'::jsonb, false, m.id,
  'shot/00000000-0000-4000-8000-00000000c0de.jpg', 600, 900
from public.competitor_captures c, public.inbox_messages m where c.domain = 'picks-real.test' and m.message_key = repeat('c', 64);
select set_config('test.email', (select id::text from public.competitor_emails where external_id = 'msg:picks'), true);
select set_config('test.message', (select id::text from public.inbox_messages where message_key = repeat('c', 64)), true);
select set_config('test.store', (select name from public.tenants where id = '00000000-0000-4000-8000-000000000101'), true);
insert into public.competitor_subscriptions(tenant_id, capture_id, label, created_by)
select '00000000-0000-4000-8000-000000000101', c.id, c.domain, '00000000-0000-4000-8000-000000000001'
from public.competitor_captures c where c.domain in ('picks-real.test', 'picks-asked.test');
insert into public.competitor_subscriptions(tenant_id, capture_id, label, created_by, active)
select '00000000-0000-4000-8000-000000000101', c.id, c.domain, '00000000-0000-4000-8000-000000000001', false
from public.competitor_captures c where c.domain = 'picks-stopped.test';

-- Grants.
select ok(not bool_or(has_function_privilege('anon', f, 'execute')), 'anon cannot run the admin commands')
  from unnest(array['public.admin_set_email_format(uuid,text)', 'public.admin_set_email_removed(uuid,boolean)',
    'public.admin_set_best_pick(uuid,text)', 'public.admin_unset_best_pick(uuid)',
    'public.admin_followed_brands()', 'public.admin_inbox_senders()']) f;
select ok(not bool_or(has_table_privilege(r, 'public.competitor_best_picks', p)), 'nobody writes best picks from the browser')
  from unnest(array['anon', 'authenticated']) r, unnest(array['insert', 'update', 'delete', 'truncate']) p;
select ok(not has_table_privilege('anon', 'public.competitor_best_picks', 'select'), 'anon cannot read best picks');
select ok(not bool_or(has_column_privilege('authenticated', 'public.competitor_emails', c, 'update')), 'nobody corrects or removes an email from the browser')
  from unnest(array['format_override', 'removed_at', 'removed_by']) c;
select ok(has_table_privilege('service_role', 'public.competitor_best_picks', 'select'), 'the server reads best picks for stores');
select ok(not bool_or(has_table_privilege('service_role', 'public.competitor_best_picks', p)), 'but never writes them (only the admin commands do)')
  from unnest(array['insert', 'update', 'delete', 'truncate']) p;

-- A workspace owner is not a platform admin.
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
-- Before any removal, the owner's GROS chat proposes the email as a reference.
select set_config('test.chat', public.create_conversation('00000000-0000-4000-8000-000000000101', 'Picks chat', 'shared')::text, true);
select set_config('test.refproposal', public.ask_fixture_gros('00000000-0000-4000-8000-000000000101', current_setting('test.chat')::uuid,
  '00000000-0000-4000-8000-000000000601', 'Use this one', 'select_reference', current_setting('test.email'))::text, true);
select set_config('test.refhash', (select payload_hash from public.chat_proposals where id = current_setting('test.refproposal')::uuid), true);
select throws_ok($$select public.admin_set_best_pick(current_setting('test.email')::uuid, 'Clear offer')$$, '42501', null, 'an owner cannot pick');
select throws_ok($$select public.admin_unset_best_pick(current_setting('test.email')::uuid)$$, '42501', null, 'or unpick');
select throws_ok($$select public.admin_set_email_format(current_setting('test.email')::uuid, 'text')$$, '42501', null, 'or correct Design or Text');
select throws_ok($$select public.admin_set_email_removed(current_setting('test.email')::uuid, true)$$, '42501', null, 'or remove an email');
select throws_ok($$select * from public.admin_followed_brands()$$, '42501', null, 'or list the brands stores follow');
select throws_ok($$select * from public.admin_inbox_senders()$$, '42501', null, 'or the sender registry');

-- The platform admin.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', true);
select lives_ok($$select public.admin_set_email_format(current_setting('test.email')::uuid, 'text')$$, 'the admin marks an email Text');
select is((select format_override from public.competitor_emails where id = current_setting('test.email')::uuid), 'text', 'and it is kept');
select lives_ok($$select public.admin_set_email_format(current_setting('test.email')::uuid, null)$$, 'and puts it back to the rule');
select is((select format_override from public.competitor_emails where id = current_setting('test.email')::uuid), null, 'with no correction left');
select throws_ok($$select public.admin_set_email_format(current_setting('test.email')::uuid, 'banner')$$, '23514', null, 'only Design or Text');
select throws_ok($$select public.admin_set_email_format(gen_random_uuid(), 'text')$$, 'PT409', null, 'only a stored email');

select throws_ok($$select public.admin_set_best_pick(current_setting('test.email')::uuid, '   ')$$, '23514', null, 'a pick says why');
select throws_ok($$select public.admin_set_best_pick(current_setting('test.email')::uuid, repeat('x', 201))$$, '23514', null, 'in at most 200 characters');
select lives_ok($$select public.admin_set_best_pick(current_setting('test.email')::uuid, '  One offer, one button  ')$$, 'the admin picks an email');
select is((select note || '/' || picked_by from public.competitor_best_picks where email_id = current_setting('test.email')::uuid),
  'One offer, one button/00000000-0000-4000-8000-000000000002', 'with its reason, trimmed, and who picked it');
select lives_ok($$select public.admin_set_best_pick(current_setting('test.email')::uuid, 'Clear hero')$$, 'picking again changes the reason');
select is((select count(*)::int from public.competitor_best_picks where email_id = current_setting('test.email')::uuid), 1, 'and is still one pick');
select lives_ok($$select public.admin_set_best_pick(current_setting('test.email')::uuid, E'One\tline,\n  please ')$$, 'a reason with tabs and line breaks is taken');
select is((select note from public.competitor_best_picks where email_id = current_setting('test.email')::uuid), 'One line, please', 'on one line');
select throws_ok($$select public.admin_set_best_pick(gen_random_uuid(), 'Clear hero')$$, 'PT409', null, 'only a stored email is picked');
select lives_ok($$select public.admin_unset_best_pick(current_setting('test.email')::uuid)$$, 'the admin unpicks it');
select is((select count(*)::int from public.competitor_best_picks where email_id = current_setting('test.email')::uuid), 0, 'and the pick is gone');
select lives_ok($$select public.admin_unset_best_pick(current_setting('test.email')::uuid)$$, 'unpicking again does nothing');
select lives_ok($$select public.admin_set_best_pick(current_setting('test.email')::uuid, 'Clear hero')$$, 'and it can be picked again');

select lives_ok($$select public.admin_set_email_removed(current_setting('test.email')::uuid, true)$$, 'the admin removes the email');
select is((select (removed_at is not null)::text || '/' || removed_by from public.competitor_emails where id = current_setting('test.email')::uuid),
  'true/00000000-0000-4000-8000-000000000002', 'it records when and who');
select is((select count(*)::int from public.competitor_best_picks where email_id = current_setting('test.email')::uuid), 0, 'and drops its pick');
select throws_ok($$select public.admin_set_best_pick(current_setting('test.email')::uuid, 'Clear hero')$$, 'PT409', null, 'a removed email is never picked');
select throws_ok($$select public.admin_set_email_removed(current_setting('test.email')::uuid, null)$$, '23514', null, 'remove or restore is said');
select throws_ok($$select public.admin_set_email_removed(gen_random_uuid(), true)$$, 'PT409', null, 'only a stored email is removed');
reset role;
update public.competitor_emails set removed_at = '2026-11-01T00:00:00Z' where id = current_setting('test.email')::uuid;
set local role authenticated;
select lives_ok($$select public.admin_set_email_removed(current_setting('test.email')::uuid, true)$$, 'removing again is fine');
select is((select removed_at from public.competitor_emails where id = current_setting('test.email')::uuid), '2026-11-01T00:00:00Z'::timestamptz,
  'and keeps the first time');

-- A store that follows the brand: the removed email is out of its reach.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
select is((select count(*)::int from public.competitor_emails where id = current_setting('test.email')::uuid), 0, 'the store no longer reads a removed email');
select ok(not private.inbox_asset_access('shot/00000000-0000-4000-8000-00000000c0de.jpg'), 'or its screenshot');
select throws_ok($$select public.create_email_build('00000000-0000-4000-8000-000000000101', gen_random_uuid(), 0, 'copy', current_setting('test.email')::uuid)$$,
  '22023', 'This inspiration email is not one you can use', 'Create email does not follow a removed email');
reset role;
select ok(not private.email_usable('00000000-0000-4000-8000-000000000101', current_setting('test.message')::uuid), 'no library block is offered from it');
select throws_ok($$select public.draft_from_structure('00000000-0000-4000-8000-000000000101', 'reference_structure', current_setting('test.email')::uuid, '{"planned_at": "2020-01-01T00:00:00Z"}'::jsonb)$$,
  '42501', 'Structure unavailable in this tenant', 'and an older draft command refuses it');
set local role authenticated;
select throws_ok($$select public.ask_fixture_gros('00000000-0000-4000-8000-000000000101', current_setting('test.chat')::uuid,
  '00000000-0000-4000-8000-000000000601', 'Use this one', 'select_reference', current_setting('test.email'))$$,
  '42501', 'Subscribed reference required', 'the GROS chat does not propose it');
select throws_ok($$select public.decide_chat_proposal('00000000-0000-4000-8000-000000000101', current_setting('test.refproposal')::uuid,
  current_setting('test.refhash'), 'confirmed')$$,
  '42501', 'Reference visibility changed', 'or confirm a proposal made before the removal');
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', true);
select lives_ok($$select public.admin_set_email_removed(current_setting('test.email')::uuid, false)$$, 'the admin restores it');
select is((select removed_at from public.competitor_emails where id = current_setting('test.email')::uuid), null, 'and it is back');

-- Restored, the store has it again.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
select is((select count(*)::int from public.competitor_emails where id = current_setting('test.email')::uuid), 1, 'the store reads a restored email');
select ok(private.inbox_asset_access('shot/00000000-0000-4000-8000-00000000c0de.jpg'), 'and its screenshot');
select throws_ok($$select public.create_email_build('00000000-0000-4000-8000-000000000101', gen_random_uuid(), 0, 'copy', current_setting('test.email')::uuid)$$,
  '42501', 'Plan unavailable', 'Create email accepts it (and stops at the unknown plan)');
reset role;
select ok(private.email_usable('00000000-0000-4000-8000-000000000101', current_setting('test.message')::uuid), 'library blocks may come from it');
select throws_ok($$select public.draft_from_structure('00000000-0000-4000-8000-000000000101', 'reference_structure', current_setting('test.email')::uuid, '{"planned_at": "2020-01-01T00:00:00Z"}'::jsonb)$$,
  '23514', null, 'and the older draft command takes its structure (and stops at the past date)');
set local role authenticated;
select lives_ok($$select public.ask_fixture_gros('00000000-0000-4000-8000-000000000101', current_setting('test.chat')::uuid,
  '00000000-0000-4000-8000-000000000601', 'Use this one', 'select_reference', current_setting('test.email'))$$,
  'the GROS chat proposes it again');
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', true);

select is((select subscription_status || '/' || approved || '/' || (workspaces -> 0 ->> 'name') from public.admin_followed_brands() where domain = 'picks-real.test'),
  'subscribed/1/' || current_setting('test.store'), 'the admin sees which store follows a brand and its approved emails');
select is((select domain from public.admin_followed_brands() where domain like 'picks-%.test' limit 1), 'picks-asked.test', 'requests come first');
select ok(not exists (select 1 from public.admin_followed_brands()
    where domain in ('picks-stopped.test', 'picks-lonely.test') or domain like '%.example'),
  'brands no store follows now and sample brands are not listed');
select is((select emails || '/' || waiting || '/' || array_to_string(brands, ',') from public.admin_inbox_senders() where sender = 'news.picks-real.test'),
  '2/1/Picks Real', 'the registry counts a sender''s emails, those waiting and their brands');
select is((select (brands = '{}')::text || '/' || synthetic from public.admin_inbox_senders() where sender = 'mail.picks-nobody.test'),
  'true/false', 'and lists a real sender no brand has claimed');

-- A member reads no pick (stores get them from the server only).
reset role;
insert into public.competitor_best_picks(email_id, note, picked_by)
  values (current_setting('test.email')::uuid, 'Clear hero', '00000000-0000-4000-8000-000000000002');
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
select is((select count(*)::int from public.competitor_best_picks), 0, 'a workspace member cannot read best picks directly');
reset role;

-- Removed is recorded with who removed it, and an email's pick goes with it.
select throws_ok($$update public.competitor_emails set removed_at = now() where id = current_setting('test.email')::uuid$$,
  '23514', null, 'a removal records who');
select lives_ok($$delete from public.competitor_emails where id = current_setting('test.email')::uuid$$,
  'the inbox can delete a picked email (a flagged message)');
select is((select count(*)::int from public.competitor_best_picks where email_id = current_setting('test.email')::uuid), 0, 'and its pick goes with it');

select * from finish();
rollback;
