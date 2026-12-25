-- INB-BACKFILL-TIMER: an independent intake timer; same authenticated endpoint,
-- same lease, same Sheet approval, no AI and no outbound email.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- pg_net's older versions grant PUBLIC access. Request headers contain the
-- internal token while queued, so browser roles must not access this schema.
revoke all on schema net from public, anon, authenticated;
revoke all on all tables in schema net from public, anon, authenticated;
revoke all on all sequences in schema net from public, anon, authenticated;
revoke all on all functions in schema net from public, anon, authenticated;

create or replace function private.dispatch_inbox_collection()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  token text;
begin
  select decrypted_secret into token
  from vault.decrypted_secrets
  where name = 'inbox_collection_cron_secret';
  if token is null then
    raise exception 'Inbox timer authorization unavailable';
  end if;
  return net.http_get(
    url := 'https://grey-retention-app.vercel.app/api/internal/inbox/collect',
    headers := jsonb_build_object('Authorization', 'Bearer ' || token),
    timeout_milliseconds := 65000
  );
end;
$$;
revoke all on function private.dispatch_inbox_collection() from public, anon, authenticated, service_role;

-- The application supplies its existing token only after cron authorization.
-- No user-provided destination, SQL command, interval or secret is returned.
create or replace function public.ensure_inbox_collection_schedule(shared_secret text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  secret_id uuid;
  previous_secret text;
begin
  if shared_secret is null or length(shared_secret) < 32
     or length(shared_secret) > 512 or shared_secret ~ E'[\r\n]' then
    raise exception 'Invalid inbox timer authorization';
  end if;
  perform pg_advisory_xact_lock(hashtext('inbox_collection_schedule'));
  select id, decrypted_secret into secret_id, previous_secret
    from vault.decrypted_secrets where name = 'inbox_collection_cron_secret';
  if secret_id is null then
    perform vault.create_secret(shared_secret, 'inbox_collection_cron_secret', 'Internal inbox collection authorization');
  elsif previous_secret is distinct from shared_secret then
    perform vault.update_secret(secret_id, shared_secret);
  end if;
  if not exists (
    select 1 from cron.job where jobname = 'gros-inbox-collection'
      and active and schedule = '*/5 * * * *'
      and command = 'select private.dispatch_inbox_collection();'
      and username = current_user
  ) then
    perform cron.schedule('gros-inbox-collection', '*/5 * * * *',
      'select private.dispatch_inbox_collection();');
  end if;
  return true;
end;
$$;
revoke all on function public.ensure_inbox_collection_schedule(text) from public, anon, authenticated;
grant execute on function public.ensure_inbox_collection_schedule(text) to service_role;
