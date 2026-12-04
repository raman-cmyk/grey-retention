begin;
select plan(32);

-- GROS-INS-003. Owner ...01 of workspace 101 (not a platform admin);
-- platform admin ...02. One real brand with an Observer original (and its
-- email), followed by workspace 101.
insert into public.competitor_captures(domain, synthetic, alias_slug, brand_name, subscription_status)
values ('picks-real.test', false, 'observer-picks-real', 'Picks Real', 'subscribed'),
  ('picks-asked.test', false, 'observer-picks-asked', null, 'pending');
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
insert into public.competitor_emails(capture_id, external_id, received_at, subject, text_content, safe_html, micro, synthetic, inbox_message_id)
select c.id, 'msg:picks', '2026-11-20T10:00:00Z', 'Thirty percent off', 'Hello', '<p>Hello</p>', '{}'::jsonb, false, m.id
from public.competitor_captures c, public.inbox_messages m where c.domain = 'picks-real.test' and m.message_key = repeat('c', 64);
select set_config('test.email', (select id::text from public.competitor_emails where external_id = 'msg:picks'), true);
select set_config('test.store', (select name from public.tenants where id = '00000000-0000-4000-8000-000000000101'), true);
insert into public.competitor_subscriptions(tenant_id, capture_id, label, created_by)
select '00000000-0000-4000-8000-000000000101', c.id, c.domain, '00000000-0000-4000-8000-000000000001'
from public.competitor_captures c where c.domain in ('picks-real.test', 'picks-asked.test');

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

-- A workspace owner is not a platform admin.
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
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

select lives_ok($$select public.admin_set_email_removed(current_setting('test.email')::uuid, true)$$, 'the admin removes the email');
select is((select (removed_at is not null)::text || '/' || removed_by from public.competitor_emails where id = current_setting('test.email')::uuid),
  'true/00000000-0000-4000-8000-000000000002', 'it records when and who');
select is((select count(*)::int from public.competitor_best_picks where email_id = current_setting('test.email')::uuid), 0, 'and drops its pick');
select throws_ok($$select public.admin_set_best_pick(current_setting('test.email')::uuid, 'Clear hero')$$, 'PT409', null, 'a removed email is never picked');
select lives_ok($$select public.admin_set_email_removed(current_setting('test.email')::uuid, false)$$, 'the admin restores it');
select is((select removed_at from public.competitor_emails where id = current_setting('test.email')::uuid), null, 'and it is back');

select is((select subscription_status || '/' || approved || '/' || (workspaces -> 0 ->> 'name') from public.admin_followed_brands() where domain = 'picks-real.test'),
  'subscribed/1/' || current_setting('test.store'), 'the admin sees which store follows a brand and its approved emails');
select is((select domain from public.admin_followed_brands() limit 1), 'picks-asked.test', 'requests come first');
select is((select emails || '/' || waiting || '/' || array_to_string(brands, ',') from public.admin_inbox_senders() where sender = 'news.picks-real.test'),
  '2/1/Picks Real', 'the registry counts a sender''s emails, those waiting and their brands');

-- A member reads no pick (stores get them from the server only).
reset role;
insert into public.competitor_best_picks(email_id, note, picked_by)
  values (current_setting('test.email')::uuid, 'Clear hero', '00000000-0000-4000-8000-000000000002');
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
select is((select count(*)::int from public.competitor_best_picks), 0, 'a workspace member cannot read best picks directly');
reset role;

select * from finish();
rollback;
