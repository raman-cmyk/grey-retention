-- ADM-EMAIL-CATALOG-009: keep labelling uploaded emails until the queue is
-- empty. A worker run hands over to the next by calling the app, and that
-- chain stops after a few minutes. This minute timer starts a new run only
-- while emails are ready and few are in progress, so an idle queue costs
-- nothing. The platform's daily AI cap still applies (waiting jobs have a
-- later available_at). Same one-use token pattern as the inbox timer, with
-- its own table so neither token opens the other lane.
create table private.catalog_label_tokens (
  token_hash text primary key,
  expires_at timestamptz not null
);
alter table private.catalog_label_tokens enable row level security;
revoke all on private.catalog_label_tokens from public, anon, authenticated, service_role;

create or replace function private.catalog_labels_waiting()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.platform_jobs p
    where p.kind = 'admin.email_catalog'
      and ((p.status in ('queued','retry_wait') and p.available_at <= now())
        or (p.status = 'leased' and p.lease_expires_at < now()))
  ) and (
    -- Each run works three emails at once: at most three runs together.
    select count(*) < 9 from public.platform_jobs p
    where p.kind = 'admin.email_catalog' and p.status = 'leased'
      and p.lease_expires_at >= now()
  );
$$;
revoke all on function private.catalog_labels_waiting() from public, anon, authenticated, service_role;

create or replace function private.dispatch_catalog_labels()
returns bigint language plpgsql security definer set search_path = ''
as $$
declare token text;
begin
  delete from private.catalog_label_tokens where expires_at <= now();
  if not private.catalog_labels_waiting() then return null; end if;
  token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into private.catalog_label_tokens(token_hash, expires_at)
  values (encode(extensions.digest(token, 'sha256'), 'hex'), now() + interval '2 minutes');
  return net.http_get(
    url := 'https://grey-retention-app.vercel.app/api/internal/library-crawl?feature=email-library',
    headers := jsonb_build_object('Authorization', 'Bearer ' || token),
    timeout_milliseconds := 30000
  );
end;
$$;
revoke all on function private.dispatch_catalog_labels() from public, anon, authenticated, service_role;

create or replace function public.consume_catalog_label_token(token text)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  if token is null or token !~ '^[a-f0-9]{64}$' then return false; end if;
  delete from private.catalog_label_tokens
  where token_hash = encode(extensions.digest(token, 'sha256'), 'hex') and expires_at > now();
  return found;
end;
$$;
revoke all on function public.consume_catalog_label_token(text) from public, anon, authenticated;
grant execute on function public.consume_catalog_label_token(text) to service_role;

-- Armed by the production app, so local and preview databases never call it.
create or replace function public.ensure_catalog_label_schedule()
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtext('catalog_label_schedule'));
  if not exists (
    select 1 from cron.job where jobname = 'gros-catalog-labels'
      and active and schedule = '* * * * *'
      and command = 'select private.dispatch_catalog_labels();'
      and username = current_user
  ) then
    perform cron.schedule('gros-catalog-labels', '* * * * *',
      'select private.dispatch_catalog_labels();');
  end if;
  return true;
end;
$$;
revoke all on function public.ensure_catalog_label_schedule() from public, anon, authenticated;
grant execute on function public.ensure_catalog_label_schedule() to service_role;
