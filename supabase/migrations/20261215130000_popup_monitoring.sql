-- POP-AUTO-104: live monitoring of popups. The scheduled run looks at each
-- live popup and, when something is wrong, tells the store's team (a notice
-- in GROS) and takes the safe action:
--   not_showing: no views for a day (and the day before, or on a store that
--     normally has views) → notice with fix steps, saying whether the
--     store's website loads the GROS line at all;
--   no_signups: views but no sign-ups → the running test stops, and a
--     change GROS made is put back to the version before it;
--   offer_ended: its code is no longer approved → the popup is paused;
--   welcome_off: GROS's welcome email was turned off or deleted in Klaviyo
--     → the popup shows the code on screen again, and a notice.
-- One open alert per popup and kind: it is not raised again until the
-- problem has cleared (resolved) and comes back. The owner going live
-- again, publishing a new version, pausing or archiving closes the popup's
-- open alerts; GROS's own changes do not. Switching the live popup back to
-- the code on screen also stops its running test (POP-AUTO-103 trigger).

create table public.popup_alerts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  popup_id uuid not null,
  kind text not null check (kind in ('not_showing', 'no_signups', 'offer_ended', 'welcome_off')),
  action text not null default 'none' check (action in ('none', 'test_stopped', 'reverted', 'paused', 'code_on_screen')),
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

-- The monitor counts a popup's views and sign-ups by time.
create index popup_events_kind_time on public.popup_events(popup_id, kind, created_at);

-- A popup's open alerts close when the owner (or a member) changes what
-- is live: going live again, a new live version, pausing or archiving.
-- Changes GROS's own workers make (a promoted test, a put-back version, a
-- safety pause) do not close them: a problem still open is not told again.
create function private.popup_alerts_follow_status() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.role(), '') = 'service_role' then return null; end if;
  if new.status is distinct from old.status or new.published_revision is distinct from old.published_revision then
    update public.popup_alerts set open = false, resolved_at = now() where popup_id = new.id and open;
  end if;
  return null;
end $$;
revoke all on function private.popup_alerts_follow_status() from public, anon, authenticated;
create trigger popup_alerts_follow_status after update of status, published_revision on public.brand_popups
  for each row execute function private.popup_alerts_follow_status();

-- What the monitor reads for a live popup (service only), bounded in time:
-- views in the last day, the day before and the week before; views and
-- sign-ups of the live version in its last 30 days; whether the popup was
-- ever seen; when the store's website last loaded the GROS line.
create function public.popup_monitor_signals(t uuid, popup uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p public.brand_popups; since timestamptz;
begin
  perform private.require_service();
  select * into p from public.brand_popups b where b.tenant_id = t and b.id = popup;
  if not found then return null; end if;
  since := greatest(coalesce(p.published_at, now() - interval '30 days'), now() - interval '30 days');
  return jsonb_build_object(
    'publishedAt', p.published_at,
    'viewsDay', (select count(*) from public.popup_events e where e.popup_id = p.id and e.kind = 'view'
      and e.created_at > now() - interval '24 hours'),
    'viewsPrevDay', (select count(*) from public.popup_events e where e.popup_id = p.id and e.kind = 'view'
      and e.created_at > now() - interval '48 hours' and e.created_at <= now() - interval '24 hours'),
    'viewsWeek', (select count(*) from public.popup_events e where e.popup_id = p.id and e.kind = 'view'
      and e.created_at > now() - interval '8 days' and e.created_at <= now() - interval '24 hours'),
    'everSeen', p.installed_seen_at is not null
      or exists (select 1 from public.popup_events e where e.popup_id = p.id and e.kind = 'view'),
    'viewsRevision', (select count(*) from public.popup_events e where e.popup_id = p.id and e.kind = 'view'
      and e.revision = p.published_revision and e.created_at >= since),
    'signupsRevision', (select count(*) from public.popup_events e where e.popup_id = p.id and e.kind = 'submit'
      and e.revision = p.published_revision and e.created_at >= since),
    'storeSeenAt', (select s.last_seen_at from public.popup_store_embeds s where s.tenant_id = p.tenant_id));
end $$;

-- An earlier version of a popup (service only), for putting it back.
create function public.popup_worker_revision(t uuid, popup uuid, revision integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.brand_popup_revisions;
begin
  perform private.require_service();
  select * into r from public.brand_popup_revisions v where v.tenant_id = t and v.popup_id = popup
    and v.revision = popup_worker_revision.revision;
  if not found then return null; end if;
  return jsonb_build_object('content', r.content, 'templateVersion', r.template_version);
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
  -- Putting back never changes the offer, list, websites, consent or delivery.
  if not private.popup_same_terms(payload, p.published_payload) or not private.popup_same_content_terms(r.content, p.content) then
    raise exception 'Putting back never changes the offer, list, websites or consent' using errcode = '23514';
  end if;
  update public.brand_popups set content = r.content, revision = revision + 1, published_revision = revision + 1,
    published_payload = payload, published_at = now(), updated_at = now()
  where id = p.id returning * into p;
  insert into public.brand_popup_revisions values (t, p.id, p.revision, p.template_version, p.content, null, now());
  return true;
end $$;

-- GROS's welcome email was found off or deleted in Klaviyo (service only):
-- the live popup shows its code on screen again, the same version with
-- only its delivery changed (and only from "by email").
create function public.show_popup_code_on_screen(t uuid, popup uuid, expected integer, payload jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
declare p public.brand_popups;
begin
  perform private.require_service();
  perform 1 from public.tenants where id = t for update;
  select * into p from public.brand_popups b where b.tenant_id = t and b.id = popup for update;
  if not found or p.status <> 'published' or p.published_revision is distinct from expected then return false; end if;
  if coalesce(p.published_payload->'success'->>'showCode', 'true') <> 'false' then return false; end if;
  if coalesce(payload->'success'->>'showCode', '') <> 'true' or not private.popup_payload_ok(t, payload)
    or not private.popup_same_terms(payload || jsonb_build_object('success', p.published_payload->'success'), p.published_payload) then
    raise exception 'Only the code delivery may change' using errcode = '23514';
  end if;
  update public.brand_popups set published_payload = payload, updated_at = now() where id = p.id;
  return true;
end $$;

revoke all on function public.popup_monitor_signals(uuid, uuid), public.raise_popup_alert(uuid, uuid, text, text, text),
  public.resolve_popup_alerts(uuid, text[]), public.pause_popup_for_safety(uuid, uuid),
  public.revert_popup_revision(uuid, uuid, integer, integer, jsonb), public.popup_worker_revision(uuid, uuid, integer),
  public.show_popup_code_on_screen(uuid, uuid, integer, jsonb) from public, anon, authenticated;
grant execute on function public.popup_monitor_signals(uuid, uuid), public.raise_popup_alert(uuid, uuid, text, text, text),
  public.resolve_popup_alerts(uuid, text[]), public.pause_popup_for_safety(uuid, uuid),
  public.revert_popup_revision(uuid, uuid, integer, integer, jsonb), public.popup_worker_revision(uuid, uuid, integer),
  public.show_popup_code_on_screen(uuid, uuid, integer, jsonb) to service_role;
