begin;
select plan(76);

-- ADM-CONSOLE. Super admin ...02 (seed); owner ...01 of store 101 with
-- staff ...05 and team admin ...06; owner ...04 of store 102. New
-- accounts: ...a1 (verified, becomes an admin), ...a2 (verified, gets a
-- store) and ...a3 (not verified).
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-4000-8000-0000000000a1', 'new-admin@grey-retention.test', now(), '{"full_name":"New Admin"}'),
  ('00000000-0000-4000-8000-0000000000a2', 'helper@grey-retention.test', now(), '{"full_name":"Helper"}'),
  ('00000000-0000-4000-8000-0000000000a3', 'unverified@grey-retention.test', null, '{}');
select set_config('test.owner101', (select id::text from public.tenant_memberships
  where tenant_id = '00000000-0000-4000-8000-000000000101' and role = 'owner'), true);
select set_config('test.staff101', (select id::text from public.tenant_memberships
  where tenant_id = '00000000-0000-4000-8000-000000000101' and profile_id = '00000000-0000-4000-8000-000000000005'), true);

-- Grants: nothing for anon, no table reads or writes from the browser.
select ok(not bool_or(has_function_privilege('anon', f, 'execute')), 'anon cannot run the admin console commands')
  from unnest(array['public.admin_team()', 'public.invite_platform_admin(text,public.platform_admin_role)',
    'public.change_platform_admin(uuid,public.platform_admin_role,boolean)', 'public.accept_platform_admin_invite()',
    'public.admin_audit_log(uuid,bigint,integer)', 'public.admin_stores()', 'public.admin_store(uuid)',
    'public.admin_create_store(text,text,text,text)', 'public.admin_users(text,integer)',
    'public.admin_add_member(uuid,text,public.tenant_role)', 'public.admin_set_user_status(uuid,public.profile_status)']) f;
select ok(not bool_or(has_table_privilege(r, t, p)), 'no browser access to the admin tables')
  from unnest(array['anon', 'authenticated']) r,
    unnest(array['public.admin_audit_events', 'public.platform_admin_invites']) t,
    unnest(array['select', 'insert', 'update', 'delete']) p;
select ok(not has_function_privilege('authenticated', 'private.admin_log(text,uuid,text,jsonb)', 'execute'),
  'members cannot write the admin log directly');

-- A store owner is refused everything.
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
select throws_ok($$select public.admin_team()$$, '42501', null, 'an owner cannot read the admin team');
select throws_ok($$select public.admin_stores()$$, '42501', null, 'an owner cannot list stores');
select throws_ok($$select public.admin_users()$$, '42501', null, 'an owner cannot list users');
select throws_ok($$select public.admin_audit_log()$$, '42501', null, 'an owner cannot read the admin log');
select throws_ok($$select public.admin_add_member('00000000-0000-4000-8000-000000000102', 'x@y.test', 'staff')$$,
  '42501', null, 'an owner cannot add people to another store');
select throws_ok($$select public.invite_platform_admin('x@y.test', 'super_admin')$$, '42501', null,
  'an owner cannot invite an admin');
select is(public.accept_platform_admin_invite(), null, 'with no invite, accepting does nothing');

-- The super admin invites an admin.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', true);
select isnt(public.invite_platform_admin('  New-Admin@Grey-Retention.test ', 'admin'), null, 'a super admin invites an admin');
select throws_ok($$select public.invite_platform_admin('new-admin@grey-retention.test', 'admin')$$, 'PT409',
  'Already invited', 'a second open invite is refused');
select throws_ok($$select public.invite_platform_admin('admin@grey-retention.test', 'admin')$$, 'PT409',
  'Already an admin', 'an active admin is not invited again');
select throws_ok($$select public.invite_platform_admin('not an email', 'admin')$$, '23514', null, 'a bad address is refused');
select is((public.admin_team()->'invites'->0->>'email'), 'new-admin@grey-retention.test', 'the team lists the open invite');
select is((public.admin_team()->>'super')::boolean, true, 'the team says who is a super admin');
select throws_ok($$select public.change_platform_admin('00000000-0000-4000-8000-000000000002', 'admin', true)$$,
  '42501', 'You cannot change your own access', 'nobody changes their own access');

-- The invited person signs in and accepts.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000a1', true);
select throws_ok($$select public.admin_team()$$, '42501', null, 'before accepting they are not an admin');
select is(public.accept_platform_admin_invite()::text, 'admin', 'the verified invitee becomes an admin');
select is(jsonb_array_length(public.admin_team()->'admins'), 2, 'the new admin reads the team');
select is(public.accept_platform_admin_invite(), null, 'accepting twice does nothing');
select throws_ok($$select public.invite_platform_admin('x@y.test', 'admin')$$, '42501', 'Super admin required',
  'an admin cannot invite admins');
select throws_ok($$select public.change_platform_admin('00000000-0000-4000-8000-000000000002', 'admin', false)$$,
  '42501', 'Super admin required', 'an admin cannot switch a super admin off');

-- An unverified account never accepts an invite for its address.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', true);
select isnt(set_config('test.unverified',
  public.invite_platform_admin('unverified@grey-retention.test', 'super_admin')::text, true), null,
  'an invite for an unverified address');
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000a3', true);
select is(public.accept_platform_admin_invite(), null, 'an unverified email cannot accept');
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', true);
select lives_ok($$select public.revoke_platform_admin_invite(current_setting('test.unverified')::uuid)$$,
  'a super admin cancels an invite');
select throws_ok($$select public.revoke_platform_admin_invite(current_setting('test.unverified')::uuid)$$, 'PT409', null,
  'cancelling twice is refused');

-- The last super admin stays.
select lives_ok($$select public.change_platform_admin('00000000-0000-4000-8000-0000000000a1', 'super_admin', true)$$,
  'a super admin promotes an admin');
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000a1', true);
select lives_ok($$select public.change_platform_admin('00000000-0000-4000-8000-000000000002', 'admin', true)$$,
  'one of two super admins can be made an admin');
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', true);
select throws_ok($$select public.change_platform_admin('00000000-0000-4000-8000-0000000000a1', 'super_admin', false)$$,
  '42501', 'Super admin required', 'a plain admin cannot switch anyone off');
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000a1', true);
select throws_ok($$select public.admin_set_user_status('00000000-0000-4000-8000-0000000000a1', 'inactive')$$,
  '42501', null, 'nobody switches their own account off');
reset role;
update public.platform_admins set role = 'super_admin' where profile_id = '00000000-0000-4000-8000-000000000002';
update public.platform_admins set role = 'admin' where profile_id = '00000000-0000-4000-8000-0000000000a1';
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000a1', true);
select throws_ok($$select public.admin_set_user_status('00000000-0000-4000-8000-000000000005', 'inactive')$$,
  '42501', 'Super admin required', 'an admin cannot switch accounts off');

-- Stores.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', true);
select ok(jsonb_array_length(public.admin_stores()) >= 2, 'an admin lists every store');
select is((select s->>'owner' from jsonb_array_elements(public.admin_stores()) s
  where s->>'id' = '00000000-0000-4000-8000-000000000102'), 'other-owner@grey-retention.test', 'with its owner');
select isnt(set_config('test.fresh', public.admin_create_store('Fresh Store', 'fresh-store', 'Europe/London',
  'helper@grey-retention.test')::text, true), null, 'an admin creates a store for someone with an account');
select is((select (m->>'role') || '/' || (m->>'status') from jsonb_array_elements(
  public.admin_store(current_setting('test.fresh')::uuid)->'members') m), 'owner/active', 'whose owner is added at once');
select isnt(set_config('test.invited', public.admin_create_store('Invite Store', 'invite-store', 'UTC',
  'brand-new@grey-retention.test')::text, true), null, 'an admin creates a store for someone with no account');
select is((public.admin_store(current_setting('test.invited')::uuid)->'invites'->0->>'role'), 'owner',
  'whose owner is invited');
select throws_ok($$select public.admin_create_store('Again', 'fresh-store', 'UTC', 'a@b.test')$$, 'PT409', null,
  'a taken store address is refused');
select throws_ok($$select public.admin_create_store('Bad', 'fresh store', 'Mars/Base', 'a@b.test')$$, '23514', null,
  'bad store details are refused');
select lives_ok($$select public.admin_update_store('00000000-0000-4000-8000-000000000102', 'Isolation Fixture', 'UTC', 'paused')$$,
  'an admin pauses a store');
select is((public.admin_store('00000000-0000-4000-8000-000000000102')->>'status'), 'paused', 'the store is paused');

-- Users.
select is((select jsonb_array_length(public.admin_users('helper'))), 1, 'an admin finds a person by email');
select is(public.admin_add_member('00000000-0000-4000-8000-000000000101', 'helper@grey-retention.test', 'staff'), 'added',
  'someone with an account is added at once');
select throws_ok($$select public.admin_add_member('00000000-0000-4000-8000-000000000101', 'helper@grey-retention.test', 'staff')$$,
  'PT409', 'Already a member', 'adding them twice is refused');
select is(public.admin_add_member('00000000-0000-4000-8000-000000000101', 'nobody-yet@grey-retention.test', 'admin'), 'invited',
  'someone with no account is invited');
select lives_ok($$select public.admin_change_invite((select (i->>'id')::uuid from jsonb_array_elements(
  public.admin_store('00000000-0000-4000-8000-000000000101')->'invites') i
  where i->>'email' = 'nobody-yet@grey-retention.test'), true)$$, 'an admin renews a store invite');
select throws_ok($$select public.admin_change_member(current_setting('test.owner101')::uuid, 'owner', 'inactive')$$,
  'PT409', 'Every store needs an active owner', 'the last owner of a store stays');
select lives_ok($$select public.admin_change_member(current_setting('test.staff101')::uuid, 'admin', 'active')$$,
  'an admin changes a role');
select lives_ok($$select public.admin_set_user_status('00000000-0000-4000-8000-000000000005', 'inactive')$$,
  'a super admin switches an account off');

-- The log has every action, newest first, with who did it.
select is((public.admin_audit_log()->0->>'action'), 'user_switched_off', 'the newest action is first');
select is((public.admin_audit_log()->0->>'actor'), 'admin@grey-retention.test', 'with who did it');
select ok(jsonb_array_length(public.admin_audit_log('00000000-0000-4000-8000-000000000101')) = 4
  and not exists (select 1 from jsonb_array_elements(public.admin_audit_log('00000000-0000-4000-8000-000000000101')) e
    where e->>'storeId' <> '00000000-0000-4000-8000-000000000101'), 'the log filters by store');

-- Review fixes. A plain admin (...a1 is an admin again) cannot grant
-- owner access, nobody adds themselves, an unconfirmed account is invited
-- rather than added, and a store manager cannot touch an owner invite.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000a1', true);
select throws_ok($$select public.admin_add_member('00000000-0000-4000-8000-000000000102', 'helper@grey-retention.test', 'owner')$$,
  '42501', 'Super admin required', 'a plain admin cannot add an owner');
select throws_ok($$select public.admin_change_member(current_setting('test.staff101')::uuid, 'owner', 'active')$$,
  '42501', 'Super admin required', 'a plain admin cannot make someone an owner');
select throws_ok($$select public.admin_create_store('Plain', 'plain-store', 'UTC', 'p@x.test')$$,
  '42501', 'Super admin required', 'a plain admin cannot create a store with an owner');
select throws_ok($$select public.admin_add_member('00000000-0000-4000-8000-000000000102', 'new-admin@grey-retention.test', 'staff')$$,
  '42501', 'You cannot add yourself to a store', 'an admin cannot add themselves to a store');
select lives_ok($$select public.admin_update_store('00000000-0000-4000-8000-000000000102', 'Isolation Fixture', 'UTC', 'active')$$,
  'a plain admin reopens a store');
select is(public.admin_add_member('00000000-0000-4000-8000-000000000102', 'unverified@grey-retention.test', 'staff'), 'invited',
  'an unconfirmed account is invited, not added');
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
select throws_ok($$select public.admin_update_store('00000000-0000-4000-8000-000000000101', 'Mine', 'UTC', 'active')$$,
  '42501', null, 'an owner cannot use the admin store command');
select throws_ok($$select public.admin_change_member(current_setting('test.staff101')::uuid, 'staff', 'active')$$,
  '42501', null, 'an owner cannot use the admin member command');
select throws_ok($$select public.revoke_platform_admin_invite(gen_random_uuid())$$, '42501', null,
  'an owner cannot cancel admin invites');
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', true);
select is(public.admin_add_member('00000000-0000-4000-8000-000000000101', 'next-owner@grey-retention.test', 'owner'), 'invited',
  'a super admin invites a second owner');
select set_config('test.ownerinvite', (select (i->>'id') from jsonb_array_elements(
  public.admin_store('00000000-0000-4000-8000-000000000101')->'invites') i
  where i->>'email' = 'next-owner@grey-retention.test'), true);
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000006', true);
select throws_ok($$select public.revoke_team_invite('00000000-0000-4000-8000-000000000101', current_setting('test.ownerinvite')::uuid)$$,
  '42501', null, 'a store manager cannot cancel an owner invite');
select throws_ok($$select public.invite_team('00000000-0000-4000-8000-000000000101', 'x-owner@grey-retention.test', 'owner')$$,
  '23514', null, 'a store team still cannot invite an owner');
reset role;
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-4000-8000-0000000000a4', 'next-owner@grey-retention.test', now());
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000a4', true);
select is(public.accept_team_invite(current_setting('test.ownerinvite')::uuid), '00000000-0000-4000-8000-000000000101'::uuid,
  'the invited owner accepts');
reset role;
select is((select role::text from public.tenant_memberships where profile_id = '00000000-0000-4000-8000-0000000000a4'),
  'owner', 'and owns the store');
select ok(exists (select 1 from public.workspace_events where tenant_id = '00000000-0000-4000-8000-000000000101'
  and kind = 'invitation_simulated' and detail->>'byPlatformAdmin' = 'true'), 'the store history shows the admin''s invite');
set local role authenticated;

-- The last super admin stays, also when it is asked of another account.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', true);
reset role;
update public.platform_admins set role = 'super_admin' where profile_id = '00000000-0000-4000-8000-0000000000a1';
set local role authenticated;
select lives_ok($$select public.change_platform_admin('00000000-0000-4000-8000-0000000000a1', 'admin', true)$$,
  'a super admin demotes the other super admin');
reset role;
update public.platform_admins set role = 'super_admin', active = false where profile_id = '00000000-0000-4000-8000-000000000002';
update public.platform_admins set role = 'super_admin' where profile_id = '00000000-0000-4000-8000-0000000000a1';
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000a1', true);
select lives_ok($$select public.change_platform_admin('00000000-0000-4000-8000-000000000002', 'super_admin', true)$$,
  'a super admin switches another back on');
select lives_ok($$select public.change_platform_admin('00000000-0000-4000-8000-000000000002', 'admin', true)$$,
  'and makes them an admin');
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', true);
select throws_ok($$select public.change_platform_admin('00000000-0000-4000-8000-0000000000a1', 'admin', true)$$,
  '42501', 'Super admin required', 'the plain admin cannot demote the last super admin');
reset role;
update public.platform_admins set role = 'super_admin' where profile_id = '00000000-0000-4000-8000-000000000002';
set local role authenticated;
select lives_ok($$select public.change_platform_admin('00000000-0000-4000-8000-0000000000a1', 'admin', true)$$,
  'one of two super admins demotes the other');
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000a1', true);
reset role;
update public.platform_admins set role = 'super_admin' where profile_id = '00000000-0000-4000-8000-0000000000a1';
update public.platform_admins set active = false where profile_id = '00000000-0000-4000-8000-000000000002';
set local role authenticated;
select throws_ok($$select public.change_platform_admin('00000000-0000-4000-8000-0000000000a1', 'admin', true)$$,
  '42501', 'You cannot change your own access', 'the only super admin cannot demote themselves');

-- An owner who is a store's only working owner is not switched off.
select throws_ok($$select public.admin_set_user_status('00000000-0000-4000-8000-000000000004', 'inactive')$$,
  'PT409', 'Only owner of a store', 'the only owner of a store keeps their account');

-- An invite never demotes an active admin.
reset role;
update public.platform_admins set active = true where profile_id = '00000000-0000-4000-8000-000000000002';
insert into public.platform_admin_invites (email, role) values ('admin@grey-retention.test', 'admin');
update auth.users set email_confirmed_at = now() where id = '00000000-0000-4000-8000-000000000002';
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', true);
select is(public.accept_platform_admin_invite()::text, 'super_admin', 'an active super admin keeps their role');

select * from finish();
rollback;
