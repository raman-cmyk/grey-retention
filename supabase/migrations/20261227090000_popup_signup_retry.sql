-- POP-UX-201: sign-ups that did not reach Klaviyo go by themselves later.
-- Every sign-up is saved in GROS first (`popup_signups`); one that Klaviyo
-- did not take (no connection, an old key, no answer) stays `held` or
-- `failed`. The scheduled popup run claims the due ones and sends them
-- again, for 14 days, waiting longer after each try (5 minutes, then
-- double, at most 6 hours). A sign-up Klaviyo refused for good is not sent
-- again. While some wait, the store's team gets one alert.

alter table public.popup_alerts drop constraint popup_alerts_kind_check;
alter table public.popup_alerts add constraint popup_alerts_kind_check
  check (kind in ('not_showing', 'no_signups', 'offer_ended', 'welcome_off', 'photo_text', 'signups_waiting'));

create index popup_signups_waiting on public.popup_signups(updated_at)
  where state in ('received', 'held', 'failed');

-- Claims sign-ups due for another try (service only). A claim moves
-- `updated_at`, so a second run at the same time never takes the same one.
create function public.claim_popup_signups(max integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare found_rows jsonb;
begin
  perform private.require_service();
  with due as (
    select s.id from public.popup_signups s
    join public.tenants n on n.id = s.tenant_id and n.status = 'active'
    join public.workspace_connections c on c.tenant_id = s.tenant_id and c.provider = 'klaviyo'
      and c.status = 'connected' and c.mode = 'live'
    where s.state in ('received', 'held', 'failed') and s.list_id is not null
      and s.created_at > now() - interval '14 days'
      and s.state_detail not like 'Not sent: Klaviyo refused%'
      and s.updated_at < now() - least(interval '6 hours', interval '5 minutes' * power(2, least(s.attempts, 8)))
    order by s.created_at
    limit least(greatest(coalesce(max, 50), 1), 200)
    for update of s skip locked
  ), taken as (
    update public.popup_signups s set updated_at = now() from due where s.id = due.id
    returning s.id, s.tenant_id, s.popup_id, s.email, s.phone, s.sms_consent, s.list_id, s.answers, s.created_at
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'tenantId', t.tenant_id, 'popupId', t.popup_id,
    'email', t.email, 'phone', t.phone, 'smsConsent', t.sms_consent, 'listId', t.list_id, 'answers', t.answers)
    order by t.created_at), '[]'::jsonb) into found_rows from taken t;
  return found_rows;
end $$;

-- Live popups and how many of their recent sign-ups still wait (service
-- only): zero for a popup whose alert can close.
create function public.popup_signups_waiting() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_service();
  return (select coalesce(jsonb_agg(jsonb_build_object('tenantId', b.tenant_id, 'popupId', b.id, 'waiting', w.n,
      'connected', exists (select 1 from public.workspace_connections c where c.tenant_id = b.tenant_id
        and c.provider = 'klaviyo' and c.status = 'connected' and c.mode = 'live'))), '[]'::jsonb)
    from public.brand_popups b
    join public.tenants n on n.id = b.tenant_id and n.status = 'active'
    cross join lateral (select count(*) as n from public.popup_signups s
      where s.tenant_id = b.tenant_id and s.popup_id = b.id and s.state in ('held', 'failed') and s.list_id is not null
        and s.created_at > now() - interval '14 days') w
    where b.status = 'published'
      and (w.n > 0 or exists (select 1 from public.popup_alerts a where a.popup_id = b.id and a.open and a.kind = 'signups_waiting')));
end $$;

revoke all on function public.claim_popup_signups(integer), public.popup_signups_waiting() from public, anon, authenticated;
grant execute on function public.claim_popup_signups(integer), public.popup_signups_waiting() to service_role;
