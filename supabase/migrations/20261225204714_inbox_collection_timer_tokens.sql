-- Older hosted pg_net versions retain supabase_admin-owned queue grants.
-- Never put the shared CRON_SECRET there. A scoped two-minute, one-use token
-- authenticates only inbox intake and is consumed before Gmail access.
drop function if exists public.ensure_inbox_collection_schedule(text);

create table private.inbox_collection_tokens (
  token_hash text primary key,
  expires_at timestamptz not null
);
alter table private.inbox_collection_tokens enable row level security;
revoke all on private.inbox_collection_tokens from public, anon, authenticated, service_role;

create or replace function private.dispatch_inbox_collection()
returns bigint language plpgsql security definer set search_path = ''
as $$
declare token text;
begin
  delete from private.inbox_collection_tokens where expires_at <= now();
  token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into private.inbox_collection_tokens(token_hash, expires_at)
  values (encode(extensions.digest(token, 'sha256'), 'hex'), now() + interval '2 minutes');
  return net.http_get(
    url := 'https://grey-retention-app.vercel.app/api/internal/inbox/collect',
    headers := jsonb_build_object('Authorization', 'Bearer ' || token),
    timeout_milliseconds := 65000
  );
end;
$$;
revoke all on function private.dispatch_inbox_collection() from public, anon, authenticated, service_role;

create or replace function public.consume_inbox_collection_token(token text)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  if token is null or token !~ '^[a-f0-9]{64}$' then return false; end if;
  delete from private.inbox_collection_tokens
  where token_hash = encode(extensions.digest(token, 'sha256'), 'hex') and expires_at > now();
  return found;
end;
$$;
revoke all on function public.consume_inbox_collection_token(text) from public, anon, authenticated;
grant execute on function public.consume_inbox_collection_token(text) to service_role;

create or replace function public.ensure_inbox_collection_schedule()
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtext('inbox_collection_schedule'));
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
revoke all on function public.ensure_inbox_collection_schedule() from public, anon, authenticated;
grant execute on function public.ensure_inbox_collection_schedule() to service_role;
