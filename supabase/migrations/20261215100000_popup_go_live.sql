-- POP-AUTO-101 (owner decision, 15 Dec 2026): one live popup per store.
-- "Go live" publishes a brand popup and, only when the owner confirmed
-- "Replace your current popup?", pauses the store's other live popups in
-- the same transaction. Without that confirmation it refuses (PT409), so
-- two popups never end up live by accident. Resuming a paused popup is
-- refused while another one is live: the owner goes live with it from its
-- page instead, which asks to replace. Existing stores that already have
-- more than one live popup keep them until the owner next goes live.

create function public.go_live_brand_popup(t uuid, popup uuid, expected integer, payload jsonb, replace_live boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare p public.brand_popups; others jsonb;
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
  select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name) order by o.id), '[]'::jsonb) into others
  from (select b.id, b.name from public.brand_popups b
        where b.tenant_id = t and b.id <> p.id and b.status = 'published' order by b.id for update) o;
  if jsonb_array_length(others) > 0 and not coalesce(replace_live, false) then
    raise exception 'Another popup is live on your store. Choose Replace to switch to this one.' using errcode = 'PT409';
  end if;
  update public.brand_popups set status = 'paused', updated_at = now()
  where tenant_id = t and id <> p.id and status = 'published';
  update public.brand_popups set status = 'published', published_revision = revision, published_payload = payload,
    published_at = now(), updated_at = now() where id = p.id;
  return jsonb_build_object('paused', others);
end $$;

-- pause, resume, archive, restore (as 20260914090137), except that a
-- resume is refused while another popup of the store is live.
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
    if exists (select 1 from public.brand_popups b where b.tenant_id = t and b.id <> p.id and b.status = 'published') then
      raise exception 'Another popup is live on your store. Open this one and choose Go live to replace it.' using errcode = 'PT409';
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

revoke all on function public.go_live_brand_popup(uuid, uuid, integer, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.go_live_brand_popup(uuid, uuid, integer, jsonb, boolean) to authenticated;
