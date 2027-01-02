begin;
select plan(13);

-- EMAIL-SET-001. Workspace 101: owner ...01, manager ...06.
create function pg_temp.as_job() returns void language sql as $$
  select set_config('request.jwt.claims', '{"role":"service_role"}', true) $$;
create function pg_temp.post(n integer, k text, who integer default 1, age interval default '0') returns void language sql as $$
  insert into public.notifications (id, tenant_id, recipient_id, kind, entity_id, message, event_key, href, created_at, updated_at)
    values (('00000000-0000-4000-8000-00000000f9' || lpad(n::text, 2, '0'))::uuid, '00000000-0000-4000-8000-000000000101',
      ('00000000-0000-4000-8000-0000000000' || lpad(who::text, 2, '0'))::uuid, k, gen_random_uuid(), 'Words ' || n, 'test:00000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'),
      '/plan', now() - age, now() - age) $$;
create function pg_temp.claimed() returns text language sql as $$
  select coalesce(string_agg(message, ',' order by message), '') from public.claim_notification_emails(50) $$;

select ok(not has_function_privilege('authenticated', 'public.settle_notification_email(uuid, boolean)', 'execute'),
  'members cannot settle an email');
select ok(has_function_privilege('service_role', 'public.settle_notification_email(uuid, boolean)', 'execute'), 'the sweep can');

select pg_temp.as_job();
select pg_temp.post(1, 'credits');
select is(pg_temp.claimed(), '', 'nothing is emailed while the owner has email off');

insert into public.notification_settings (tenant_id, email_on, email_since, updated_by)
  values ('00000000-0000-4000-8000-000000000101', true, now() - interval '1 day', '00000000-0000-4000-8000-000000000001')
  on conflict (tenant_id) do update set email_on = true, email_since = excluded.email_since;
select pg_temp.post(2, 'popup_alert');
select pg_temp.post(3, 'need_stopped');
select pg_temp.post(4, 'credits', 6);
select pg_temp.post(5, 'popup_alert');
update public.notifications set read_at = now() where message = 'Words 5';
select is(pg_temp.claimed(), 'Words 1,Words 2,Words 3', 'the owner gets every kind, not what he already read, and no manager');
select is(pg_temp.claimed(), '', 'each goes once');

select lives_ok($$select public.settle_notification_email('00000000-0000-4000-8000-00000000f901', true)$$, 'a sent one is settled');
select is((select state || ':' || provider from public.notification_deliveries
  where notification_id = '00000000-0000-4000-8000-00000000f901'), 'sent:resend', 'and kept as sent');
select lives_ok($$select public.settle_notification_email('00000000-0000-4000-8000-00000000f902', false)$$, 'a failed one is given back');
select is(pg_temp.claimed(), 'Words 2', 'and goes at the next sweep');
select public.settle_notification_email('00000000-0000-4000-8000-00000000f901', false);
select is(pg_temp.claimed(), '', 'a sent one is never given back');

select pg_temp.post(6, 'results_in', 1, '3 hours');
select pg_temp.post(7, 'results_in', 1, '1 hour');
select is(pg_temp.claimed(), 'Words 7', 'only the newest results are emailed');
select pg_temp.post(8, 'results_in');
select is(pg_temp.claimed(), '', 'and no second results email the same day');

select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select throws_ok($$select public.settle_notification_email('00000000-0000-4000-8000-00000000f901', true)$$, '42501', null,
  'only the sweep settles');
select * from finish();
rollback;
