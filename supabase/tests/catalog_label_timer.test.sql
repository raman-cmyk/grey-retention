begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(17);
select ok(not has_function_privilege('anon', 'public.ensure_catalog_label_schedule()', 'execute') and not has_function_privilege('authenticated', 'public.ensure_catalog_label_schedule()', 'execute'), 'clients cannot configure the timer');
select ok(has_function_privilege('service_role', 'public.ensure_catalog_label_schedule()', 'execute'), 'the server can configure the timer');
select ok(not has_function_privilege('anon', 'public.consume_catalog_label_token(text)', 'execute') and not has_function_privilege('authenticated', 'public.consume_catalog_label_token(text)', 'execute'), 'clients cannot consume tokens');
select ok(not has_table_privilege('anon', 'private.catalog_label_tokens', 'select') and not has_table_privilege('authenticated', 'private.catalog_label_tokens', 'select'), 'token hashes are private');
select ok((select relrowsecurity from pg_class where oid='private.catalog_label_tokens'::regclass), 'token table has RLS');
select ok(not has_function_privilege('service_role', 'private.dispatch_catalog_labels()', 'execute'), 'raw dispatcher is not a service API');
select ok(public.ensure_catalog_label_schedule() and public.ensure_catalog_label_schedule(), 'arming is idempotent');
select is((select count(*)::integer from cron.job where jobname='gros-catalog-labels' and active and schedule='* * * * *' and command='select private.dispatch_catalog_labels();'), 1, 'one fixed minute timer without a secret');
delete from public.platform_jobs where kind='admin.email_catalog';
select is(private.dispatch_catalog_labels(), null, 'an empty queue makes no call');
insert into public.platform_jobs(kind,subject_key,idempotency_key,available_at)
  values ('admin.email_catalog','timer-later','timer-later',now()+interval '1 hour');
select ok(not private.catalog_labels_waiting(), 'emails waiting for the AI budget do not start a run');
insert into public.platform_jobs(kind,subject_key,idempotency_key,available_at)
  values ('admin.email_catalog','timer-ready','timer-ready',now()-interval '1 minute');
select ok(private.catalog_labels_waiting(), 'a ready email starts a run');
insert into public.platform_jobs(kind,subject_key,idempotency_key,status,lease_token,lease_expires_at)
  select 'admin.email_catalog','timer-busy-'||n,'timer-busy-'||n,'leased',gen_random_uuid(),now()+interval '2 minutes'
  from generate_series(1,9) n;
select ok(not private.catalog_labels_waiting(), 'three busy runs are enough');
select ok(not public.consume_catalog_label_token('short'), 'invalid token refused');
insert into private.catalog_label_tokens values (encode(extensions.digest(repeat('a',64), 'sha256'), 'hex'), now()+interval '2 minutes');
select ok(not public.consume_inbox_collection_token(repeat('a',64)), 'the token does not open inbox intake');
select ok(public.consume_catalog_label_token(repeat('a',64)), 'live token consumed');
select ok(not public.consume_catalog_label_token(repeat('a',64)), 'token cannot be replayed');
insert into private.catalog_label_tokens values (encode(extensions.digest(repeat('b',64), 'sha256'), 'hex'), now()-interval '1 minute');
select ok(not public.consume_catalog_label_token(repeat('b',64)), 'expired token refused');
select * from finish();
rollback;
