-- EMAIL-SET-001: GROS really emails its notices, where the owner turned
-- email on (off by default), and for every kind of notice. Until now a claim
-- was only recorded, and only a ready plan and drafts were claimed.

alter table public.notification_deliveries
  drop constraint notification_deliveries_state_check,
  drop constraint notification_deliveries_provider_check,
  add constraint notification_deliveries_state_check check (state in ('simulated', 'sent')),
  add constraint notification_deliveries_provider_check check (provider in ('fixture', 'resend'));

-- As before for a plan and drafts. The others go only while unread: results
-- at most once a day per store, the newest ones.
create or replace function public.claim_notification_emails(lim integer default 50)
returns table (notification_id uuid, tenant_id uuid, recipient_id uuid, kind text, message text, href text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only the sweep sends notices' using errcode = '42501';
  end if;
  return query
  with due as (
    select n.id, n.tenant_id from public.notifications n
      join public.notification_settings s on s.tenant_id = n.tenant_id and s.email_on
      join public.tenants w on w.id = n.tenant_id and w.status = 'active'
    where n.event_key is not null
      and n.kind in ('plan_ready', 'drafts_ready', 'results_in', 'popup_alert', 'need_stopped', 'credits')
      and (n.kind in ('plan_ready', 'drafts_ready') or n.read_at is null)
      and n.created_at >= s.email_since and n.created_at > now() - interval '2 days'
      and (n.kind <> 'drafts_ready' or n.updated_at <= now() - interval '1 hour')
      and (n.kind <> 'results_in' or (
        not exists (select 1 from public.notifications x
                    where x.recipient_id = n.recipient_id and x.tenant_id = n.tenant_id and x.kind = 'results_in'
                      and x.event_key is not null and (x.created_at, x.id) > (n.created_at, n.id))
        and not exists (select 1 from public.notification_deliveries d
                          join public.notifications x on x.id = d.notification_id
                        where d.tenant_id = n.tenant_id and x.kind = 'results_in'
                          and d.created_at > now() - interval '20 hours')))
      and exists (select 1 from public.tenant_memberships m join public.profiles p on p.id = m.profile_id
                  where m.tenant_id = n.tenant_id and m.profile_id = n.recipient_id
                    and m.role = 'owner' and m.status = 'active' and p.status = 'active')
      and not exists (select 1 from public.notification_deliveries d where d.notification_id = n.id)
    order by n.updated_at
    limit greatest(1, least(coalesce(lim, 50), 200))
    for update of n skip locked
  ), claimed as (
    insert into public.notification_deliveries (notification_id, tenant_id, channel, state, provider)
      select due.id, due.tenant_id, 'email', 'simulated', 'fixture' from due
      on conflict (notification_id) do nothing
      returning notification_deliveries.notification_id
  )
  select n.id, n.tenant_id, n.recipient_id, n.kind, n.message, n.href
    from public.notifications n join claimed c on c.notification_id = n.id;
end $$;

-- After a real send: the claim becomes a sent email, or, when the email did
-- not go out, is given back for the next sweep (a notice is emailed for two
-- days at most, so this ends by itself).
create function public.settle_notification_email(notice uuid, sent boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only the sweep sends notices' using errcode = '42501';
  end if;
  if sent then
    update public.notification_deliveries d set state = 'sent', provider = 'resend' where d.notification_id = notice;
  else
    delete from public.notification_deliveries d where d.notification_id = notice and d.state = 'simulated';
  end if;
end $$;

revoke all on function public.claim_notification_emails(integer), public.settle_notification_email(uuid, boolean)
  from public, anon, authenticated;
grant execute on function public.claim_notification_emails(integer), public.settle_notification_email(uuid, boolean)
  to service_role;
