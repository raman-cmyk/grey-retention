begin;
select plan(40);

-- ADM-SUPPORT. Admin ...b1 (plain platform admin, in no store) visits
-- store 102 (owner ...04) and store 101 (owner ...01, Manager ...06,
-- Staff ...05). The API runs reads in read-only transactions and writes
-- in read-write ones; this file is read-write until its last part.
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-4000-8000-0000000000b1', 'support@grey-retention.test', now(), '{"full_name":"Sam Support"}');
insert into public.platform_admins (profile_id, role) values ('00000000-0000-4000-8000-0000000000b1', 'admin');

select ok(not bool_or(has_function_privilege(r, f, 'execute')), 'anon and service_role cannot run the support commands')
  from unnest(array['anon', 'service_role']) r,
    unnest(array['public.admin_start_support(uuid,integer,text)', 'public.admin_end_support(uuid)',
      'public.admin_support_visits(uuid)', 'public.support_status(uuid)', 'public.end_store_support(uuid)']) f;
select ok(not bool_or(has_table_privilege(r, 'public.support_access', p)), 'no browser access to support visits')
  from unnest(array['anon', 'authenticated']) r, unnest(array['select', 'insert', 'update', 'delete']) p;
select ok(not has_function_privilege('authenticated', 'private.support_open(uuid)', 'execute'),
  'members cannot call the visit check directly');

set local role authenticated;

-- A store owner cannot open another store.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
select throws_ok($$select public.admin_start_support('00000000-0000-4000-8000-000000000102', 1, 'Look at drafts')$$,
  '42501', null, 'an owner cannot start a support visit');
select throws_ok($$select public.admin_support_visits('00000000-0000-4000-8000-000000000102')$$,
  '42501', null, 'an owner cannot list support visits');

-- The admin, before a visit.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000b1', true);
select is((select count(*)::int from public.resolve_client_context()), 0, 'with no visit the admin opens no store');
select throws_ok($$select public.admin_start_support('00000000-0000-4000-8000-000000000102', 0, 'Look at drafts')$$,
  '23514', null, 'zero hours is refused');
select throws_ok($$select public.admin_start_support('00000000-0000-4000-8000-000000000102', 25, 'Look at drafts')$$,
  '23514', null, 'more than a day is refused');
select throws_ok($$select public.admin_start_support('00000000-0000-4000-8000-000000000102', 1, ' ')$$,
  '23514', 'Reason required', 'a reason is required');
select throws_ok($$select public.admin_start_support('00000000-0000-4000-8000-000000000999', 1, 'Look at drafts')$$,
  'PT409', 'Store unavailable', 'an unknown store is refused');

-- The visit opens the app, as Staff, and changes nothing.
select ok(public.admin_start_support('00000000-0000-4000-8000-000000000102', 1, 'Look at drafts') > now(),
  'the admin opens store 102 for an hour');
select is((select tenant_role::text from public.resolve_client_context('00000000-0000-4000-8000-000000000102')),
  'staff', 'the app opens the store as Staff');
select is((select tenant_id from public.resolve_client_context()), '00000000-0000-4000-8000-000000000102'::uuid,
  'with no store chosen it opens the visited store');
select is(private.is_active_member('00000000-0000-4000-8000-000000000102'), false,
  'in a writing transaction the visit counts for nothing');
select is((select count(*)::int from public.tenants), 0, 'so nothing can be read to change');
select ok(public.admin_start_support('00000000-0000-4000-8000-000000000102', 4, 'Longer look') > now() + interval '3 hours',
  'starting again replaces the visit');
select is((select count(*)::int from jsonb_array_elements(public.admin_support_visits('00000000-0000-4000-8000-000000000102')) e
  where (e->>'open')::boolean), 1, 'only one visit is open');

-- A real membership always wins over a visit.
reset role;
insert into public.tenant_memberships (tenant_id, profile_id, role, status)
  values ('00000000-0000-4000-8000-000000000102', '00000000-0000-4000-8000-0000000000b1', 'admin', 'active');
set local role authenticated;
select is((select tenant_role::text from public.resolve_client_context('00000000-0000-4000-8000-000000000102')),
  'admin', 'a member who also visits keeps their own role');
select is(private.is_active_member('00000000-0000-4000-8000-000000000102', array['owner', 'admin']::public.tenant_role[]),
  true, 'and their own rights');
reset role;
delete from public.tenant_memberships where profile_id = '00000000-0000-4000-8000-0000000000b1';
set local role authenticated;

-- The store's owner and managers see it and end it; staff cannot.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000004', true);
select is(public.support_status('00000000-0000-4000-8000-000000000102')->'open'->0->>'name', 'Sam Support',
  'the owner sees who is visiting');
select is(public.support_status('00000000-0000-4000-8000-000000000102')->'open'->0->>'reason', 'Longer look',
  'and why');
select is(public.support_status('00000000-0000-4000-8000-000000000102')->'mine', 'null'::jsonb,
  'the owner is not visiting');
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000b1', true);
select ok(public.admin_start_support('00000000-0000-4000-8000-000000000101', 1, 'Store 101 too') > now(), 'a visit to store 101');
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000005', true);
select throws_ok($$select public.end_store_support('00000000-0000-4000-8000-000000000101')$$, '42501', null,
  'staff of the store cannot end the visit');
select is(public.support_status('00000000-0000-4000-8000-000000000101')->'open', '[]'::jsonb, 'and are not shown it');
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000006', true);
select is(public.end_store_support('00000000-0000-4000-8000-000000000101'), 1, 'a manager ends the visit');
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000004', true);
select is(public.end_store_support('00000000-0000-4000-8000-000000000102'), 1, 'the owner ends the visit');

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000b1', true);
select is((select count(*)::int from public.resolve_client_context()), 0, 'once ended the stores are closed again');

-- A visit ends by itself at its time, when the admin is switched off and
-- while the store is paused.
select ok(public.admin_start_support('00000000-0000-4000-8000-000000000102', 2, 'Second look') > now(), 'a new visit');
reset role;
update public.support_access set starts_at = now() - interval '3 hours', ends_at = now() - interval '1 hour'
  where reason = 'Second look';
set local role authenticated;
select is((select count(*)::int from public.resolve_client_context()), 0, 'a visit past its time opens nothing');
select ok(public.admin_start_support('00000000-0000-4000-8000-000000000102', 1, 'Third look') > now(), 'a third visit');
reset role;
update public.platform_admins set active = false where profile_id = '00000000-0000-4000-8000-0000000000b1';
set local role authenticated;
select is((select count(*)::int from public.resolve_client_context()), 0, 'an admin switched off loses the visit');
reset role;
update public.platform_admins set active = true where profile_id = '00000000-0000-4000-8000-0000000000b1';
update public.tenants set status = 'paused' where id = '00000000-0000-4000-8000-000000000102';
set local role authenticated;
select is((select count(*)::int from public.resolve_client_context()), 0, 'a paused store opens nothing');
reset role;
update public.tenants set status = 'active' where id = '00000000-0000-4000-8000-000000000102';
set local role authenticated;
select lives_ok($$select public.admin_end_support('00000000-0000-4000-8000-000000000102')$$, 'the admin ends their visit');
select is((select string_agg(e->>'action', ',' order by (e->>'id')::bigint)
  from jsonb_array_elements(public.admin_audit_log('00000000-0000-4000-8000-000000000102')) e),
  'support_started,support_started,support_ended_by_store,support_started,support_started,support_ended',
  'every start and end is in the admin log');

-- Reads, as the API makes them: read-only. The visit sees store 102 as
-- Staff does, nothing more, and cannot write.
reset role;
insert into public.support_access (tenant_id, profile_id, reason, ends_at)
  values ('00000000-0000-4000-8000-000000000102', '00000000-0000-4000-8000-0000000000b1', 'Read check', now() + interval '1 hour');
set local role authenticated;
set transaction read only;
select is((select count(*)::int from public.tenants), 1, 'a read sees the visited store');
select is((select id from public.tenants), '00000000-0000-4000-8000-000000000102'::uuid, 'and no other');
select is(private.is_active_member('00000000-0000-4000-8000-000000000102', array['owner', 'admin']::public.tenant_role[]),
  false, 'owner and manager rights are never part of a visit');
select is(public.support_status('00000000-0000-4000-8000-000000000102')->'mine'->>'reason', 'Read check',
  'the bar knows the admin is visiting');
select throws_ok($$update public.tenants set name = 'Renamed' where id = '00000000-0000-4000-8000-000000000102'$$,
  '25006', null, 'a read-only visit cannot write');

select * from finish();
rollback;
