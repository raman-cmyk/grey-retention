-- POP-AUTO-101 (owner decision, 15 Dec 2026): one live popup per store.
-- "Go live" publishes a brand popup and pauses exactly the other live
-- popups the owner agreed to replace ("Replace your current popup?"), in
-- the same transaction. When the store's live popups are not exactly that
-- set (none agreed, or one changed in between) it refuses (PT409), so two
-- popups never end up live by accident and nothing the owner did not see
-- is paused. The older publish command keeps the same rule. Resuming a
-- paused popup is refused while another one is live, and when its saved
-- offer is no longer valid (an ended code never goes back live). Stores
-- that already have more than one live popup keep them until the owner
-- next goes live.
--
-- Also the store's "Popup sign-ups" list: a claim, so two Go live clicks
-- can never make two lists in Klaviyo.

create function private.other_live_popups(t uuid, popup uuid) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(b.id order by b.id), '{}')
  from public.brand_popups b where b.tenant_id = t and b.id <> popup and b.status = 'published';
$$;

create function public.go_live_brand_popup(t uuid, popup uuid, expected integer, payload jsonb, replace_ids uuid[] default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare p public.brand_popups; others uuid[]; agreed uuid[]; paused jsonb;
begin
  perform private.require_popup_editor(t);
  select * into p from public.brand_popups where tenant_id = t and id = popup for update;
  if not found then raise exception 'Popup not found' using errcode = 'P0002'; end if;
  if p.status = 'archived' then raise exception 'Restore this popup before publishing it' using errcode = 'PT409'; end if;
  if p.revision is distinct from expected then raise exception 'This popup changed since you opened it. Reload to see the latest version.' using errcode = 'PT409'; end if;
  if not private.popup_payload_ok(t, payload) then
    raise exception 'This popup cannot be published: check the offer, the allowed websites and the content' using errcode = '23514';
  end if;
  -- The other live popups, locked in a stable order (tenant first, by require_popup_editor).
  perform 1 from public.brand_popups b where b.tenant_id = t and b.id <> p.id and b.status = 'published' order by b.id for update;
  others := private.other_live_popups(t, p.id);
  select coalesce(array_agg(distinct x order by x), '{}') into agreed from unnest(coalesce(replace_ids, '{}'::uuid[])) x;
  if others <> agreed then
    if cardinality(others) > 0 then
      raise exception 'Another popup is live on your store. Choose Replace to switch to this one.' using errcode = 'PT409';
    end if;
    raise exception 'Your live popups changed. Check again before going live.' using errcode = 'PT409';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name) order by b.id), '[]'::jsonb) into paused
  from public.brand_popups b where b.id = any(others);
  update public.brand_popups set status = 'paused', updated_at = now() where id = any(others);
  update public.brand_popups set status = 'published', published_revision = revision, published_payload = payload,
    published_at = now(), updated_at = now() where id = p.id;
  return jsonb_build_object('paused', paused);
end $$;

-- As 20260914090137, with the one-live-popup rule.
create or replace function public.publish_brand_popup(t uuid, popup uuid, expected integer, payload jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.brand_popups;
begin
  perform private.require_popup_editor(t);
  select * into p from public.brand_popups where tenant_id = t and id = popup for update;
  if not found then raise exception 'Popup not found' using errcode = 'P0002'; end if;
  if p.status = 'archived' then raise exception 'Restore this popup before publishing it' using errcode = 'PT409'; end if;
  if p.revision is distinct from expected then raise exception 'This popup changed since you opened it. Reload to see the latest version.' using errcode = 'PT409'; end if;
  if not private.popup_payload_ok(t, payload) then
    raise exception 'This popup cannot be published: check the offer, the allowed websites and the content' using errcode = '23514';
  end if;
  if cardinality(private.other_live_popups(t, p.id)) > 0 then
    raise exception 'Another popup is live on your store. Go live from this popup''s page to replace it.' using errcode = 'PT409';
  end if;
  update public.brand_popups set status = 'published', published_revision = revision, published_payload = payload,
    published_at = now(), updated_at = now() where id = p.id;
end $$;

-- pause, resume, archive, restore (as 20260914090137), except that a
-- resume is refused while another popup of the store is live, and when the
-- popup's saved offer is no longer valid.
create or replace function public.set_brand_popup_status(t uuid, popup uuid, action text) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.brand_popups;
begin
  perform private.require_popup_editor(t);
  select * into p from public.brand_popups where tenant_id = t and id = popup for update;
  if not found then raise exception 'Popup not found' using errcode = 'P0002'; end if;
  if action = 'pause' and p.status = 'published' then
    update public.brand_popups set status = 'paused', updated_at = now() where id = p.id;
  elsif action = 'resume' and p.status = 'paused' then
    if cardinality(private.other_live_popups(t, p.id)) > 0 then
      raise exception 'Another popup is live on your store. Open this one and choose Go live to replace it.' using errcode = 'PT409';
    end if;
    if not private.popup_payload_ok(t, p.published_payload) then
      raise exception 'This popup''s offer is no longer available. Open it and choose Go live to set it up again.' using errcode = 'PT409';
    end if;
    update public.brand_popups set status = 'published', updated_at = now() where id = p.id;
  elsif action = 'archive' and p.status <> 'archived' then
    update public.brand_popups set status = 'archived', updated_at = now() where id = p.id;
  elsif action = 'restore' and p.status = 'archived' then
    -- Comes back paused when it was published before, so it never goes live by itself.
    update public.brand_popups set status = case when published_payload is null then 'draft' else 'paused' end, updated_at = now() where id = p.id;
  elsif action not in ('pause', 'resume', 'archive', 'restore') then
    raise exception 'Unknown action' using errcode = '22023';
  else
    raise exception 'This popup is already %', p.status using errcode = 'PT409';
  end if;
end $$;

-- The store's "Popup sign-ups" list (made by GROS in Klaviyo at Go live).
create table public.popup_signup_lists (
  tenant_id uuid primary key references public.tenants(id),
  state text not null check (state in ('creating', 'made')),
  list_id text check (list_id is null or list_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  token uuid not null,
  updated_at timestamptz not null default now(),
  check ((state = 'made') = (list_id is not null))
);
alter table public.popup_signup_lists enable row level security;
revoke all on public.popup_signup_lists from anon, authenticated;
grant select on public.popup_signup_lists to authenticated;
create policy member_reads on public.popup_signup_lists for select to authenticated using (private.is_active_member(tenant_id));

-- A token when this caller should make the list now: no list yet, a try
-- that stopped two minutes ago, or a list made earlier that the caller's
-- name lookup no longer finds in Klaviyo (deleted there; made at least two
-- minutes ago, so a click racing the one that just made it never makes a
-- second). Null while another click is making it.
create function public.claim_popup_signup_list(t uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare r public.popup_signup_lists; k uuid := gen_random_uuid();
begin
  perform private.require_popup_editor(t);
  select * into r from public.popup_signup_lists where tenant_id = t for update;
  if not found then
    insert into public.popup_signup_lists(tenant_id, state, token) values (t, 'creating', k);
    return k;
  end if;
  if r.updated_at < now() - interval '2 minutes' then
    update public.popup_signup_lists set state = 'creating', list_id = null, token = k, updated_at = now() where tenant_id = t;
    return k;
  end if;
  return null;
end $$;

create function public.finish_popup_signup_list(t uuid, token uuid, list text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_popup_editor(t);
  if list is null or list !~ '^[A-Za-z0-9_-]{1,64}$' then raise exception 'Invalid list' using errcode = '22023'; end if;
  update public.popup_signup_lists s set state = 'made', list_id = list, updated_at = now()
  where s.tenant_id = t and s.state = 'creating' and s.token = finish_popup_signup_list.token;
  return found;
end $$;

revoke all on function private.other_live_popups(uuid, uuid) from public, anon, authenticated;
revoke all on function public.go_live_brand_popup(uuid, uuid, integer, jsonb, uuid[]),
  public.claim_popup_signup_list(uuid), public.finish_popup_signup_list(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.go_live_brand_popup(uuid, uuid, integer, jsonb, uuid[]),
  public.claim_popup_signup_list(uuid), public.finish_popup_signup_list(uuid, uuid, text) to authenticated;
