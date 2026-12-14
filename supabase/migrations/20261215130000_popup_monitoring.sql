-- POP-AUTO-104: live monitoring of popups. The scheduled run looks at each
-- live popup and, when something is wrong, tells the store's team (a notice
-- in GROS) and takes the safe action:
--   not_showing: no views for 24 hours → notice with fix steps;
--   no_signups: views but no sign-ups → the running test stops, and a
--     change GROS made is put back to the version before it;
--   offer_ended: its code is no longer approved → the popup is paused;
--   welcome_off: the welcome email that sends the code is not on → notice.
-- One open alert per popup and kind: it is not raised again until the
-- problem has cleared (resolved) and comes back.

create table public.popup_alerts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  popup_id uuid not null,
  kind text not null check (kind in ('not_showing', 'no_signups', 'offer_ended', 'welcome_off')),
  action text not null default 'none' check (action in ('none', 'test_stopped', 'reverted', 'paused')),
  message text not null check (length(message) between 1 and 300),
  open boolean not null default true,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  foreign key (tenant_id, popup_id) references public.brand_popups(tenant_id, id),
  check (open = (resolved_at is null))
);
create unique index popup_alerts_one_open on public.popup_alerts(popup_id, kind) where open;
create index popup_alerts_tenant on public.popup_alerts(tenant_id, popup_id, created_at desc);
alter table public.popup_alerts enable row level security;
revoke all on public.popup_alerts from anon, authenticated;
grant select on public.popup_alerts to authenticated;
create policy member_reads on public.popup_alerts for select to authenticated using (private.is_active_member(tenant_id));

-- What the monitor reads for a live popup (service only).
create function public.popup_monitor_signals(popup uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p public.brand_popups;
begin
  perform private.require_service();
  select * into p from public.brand_popups where id = popup;
  if not found then return null; end if;
  return jsonb_build_object(
    'publishedAt', p.published_at,
    'viewsDay', (select count(*) from public.popup_events e where e.popup_id = p.id and e.kind = 'view'
      and e.created_at > now() - interval '24 hours'),
    'viewsRevision', (select count(*) from public.popup_events e where e.popup_id = p.id and e.kind = 'view'
      and e.revision = p.published_revision),
    'signupsRevision', (select count(*) from public.popup_events e where e.popup_id = p.id and e.kind = 'submit'
      and e.revision = p.published_revision),
    'storeSeenAt', (select s.last_seen_at from public.popup_store_embeds s where s.tenant_id = p.tenant_id));
end $$;

-- Raises an alert (service only): once while it is open, with a notice to
-- every member of the store. True when it is new.
create function public.raise_popup_alert(t uuid, popup uuid, alert_kind text, alert_action text, words text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare a uuid;
begin
  perform private.require_service();
  insert into public.popup_alerts(tenant_id, popup_id, kind, action, message)
  values (t, popup, alert_kind, alert_action, left(words, 300))
  on conflict (popup_id, kind) where open do nothing
  returning id into a;
  if a is null then return false; end if;
  begin
    perform private.post_notice(t, 'popup_alert:' || a, 'popup_alert:' || a, 'popup_alert', popup,
      left(words, 300), '/popups/' || popup || '/ready');
  exception when others then
    raise warning 'Popup notice not recorded (%)', sqlstate;
  end;
  return true;
end $$;

-- Closes a popup's open alerts of these kinds (service only): the problem cleared.
create function public.resolve_popup_alerts(popup uuid, kinds text[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  perform private.require_service();
  update public.popup_alerts set open = false, resolved_at = now()
  where popup_id = popup and open and kind = any(kinds);
  get diagnostics n = row_count;
  return n;
end $$;

-- The safe action for an offer that ended (service only): a live popup is
-- paused, so it never promises a code that no longer works.
create function public.pause_popup_for_safety(t uuid, popup uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  perform private.require_service();
  perform 1 from public.tenants where id = t for update;
  update public.brand_popups set status = 'paused', updated_at = now()
  where tenant_id = t and id = popup and status = 'published';
  get diagnostics n = row_count;
  return n > 0;
end $$;

-- Puts back the version before a change GROS made (service only): the
-- popup must still be live at `expected` with no edits since, and
-- `to_revision` must be the version a GROS test promoted from.
create function public.revert_popup_revision(t uuid, popup uuid, expected integer, to_revision integer, payload jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
declare p public.brand_popups; r public.brand_popup_revisions;
begin
  perform private.require_service();
  perform 1 from public.tenants where id = t for update;
  select * into p from public.brand_popups b where b.tenant_id = t and b.id = popup for update;
  if not found or p.status <> 'published' or p.revision <> expected or p.published_revision <> expected then return false; end if;
  if not exists (select 1 from public.popup_tests x where x.popup_id = p.id and x.status = 'won' and x.base_revision = to_revision
      and to_revision = expected - 1) then
    return false;
  end if;
  select * into r from public.brand_popup_revisions v where v.popup_id = p.id and v.revision = to_revision;
  if not found or r.template_version <> p.template_version then return false; end if;
  if not private.popup_payload_ok(t, payload) then raise exception 'Invalid payload' using errcode = '23514'; end if;
  update public.brand_popups set content = r.content, revision = revision + 1, published_revision = revision + 1,
    published_payload = payload, published_at = now(), updated_at = now()
  where id = p.id returning * into p;
  insert into public.brand_popup_revisions values (t, p.id, p.revision, p.template_version, p.content, null, now());
  return true;
end $$;

revoke all on function public.popup_monitor_signals(uuid), public.raise_popup_alert(uuid, uuid, text, text, text),
  public.resolve_popup_alerts(uuid, text[]), public.pause_popup_for_safety(uuid, uuid),
  public.revert_popup_revision(uuid, uuid, integer, integer, jsonb) from public, anon, authenticated;
grant execute on function public.popup_monitor_signals(uuid), public.raise_popup_alert(uuid, uuid, text, text, text),
  public.resolve_popup_alerts(uuid, text[]), public.pause_popup_for_safety(uuid, uuid),
  public.revert_popup_revision(uuid, uuid, integer, integer, jsonb) to service_role;
