-- POP-IMG-101: every popup gets a picture, and the right one.
--
-- 1. Checks on the spot: when the owner chooses a popup style (or opens its
--    Ready screen), the server checks the popup's top candidate photos right
--    then, with the same leases, tries and stored answers as the scheduled
--    sweep (`brand_photo_checks`). `claim_named_photo_checks` claims only
--    those photos of that one workspace that are due (pending, or failed
--    with tries left, and not waiting after a budget or rate-limit release),
--    at most 12. A claim is a try, exactly as in `claim_photo_checks`.
-- 2. A live popup showing GROS's unchecked fallback photo that a check then
--    found words on gets the next photo: `swap_popup_photo` changes only the
--    picture (the same offer, list, websites, consent and delivery), only
--    for a picture GROS chose (never the owner's own), and stops a running
--    test (its first version just changed). When the popup is live as saved,
--    it is a new published version. When the owner has unsaved edits, only
--    what visitors see changes (the live payload), and the owner's draft
--    takes the new photo too only while it still shows that same fallback;
--    his edits stay as they are.
-- 3. A new alert kind `photo_text`: a live popup shows a photo with words on
--    it that GROS may not swap (the owner's own pick, or a version GROS
--    cannot rebuild safely); the owner is told to choose another.
-- The number is chosen at merge time (D24): it must sort after the newest
-- migration on main.

create function public.claim_named_photo_checks(t uuid, addresses text[])
returns table (tenant_id uuid, url text, lease_token uuid, attempts integer)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform private.require_service();
  if t is null or addresses is null or cardinality(addresses) not between 1 and 12 then
    raise exception 'Claim between 1 and 12 photos' using errcode = '22023';
  end if;
  if not exists (select 1 from public.tenants w where w.id = t and w.status = 'active') then
    return;
  end if;
  return query
  with picked as (
    select c.tenant_id, c.url from public.brand_photo_checks c
    where c.tenant_id = t and c.url = any (addresses)
      and c.status in ('pending', 'failed') and c.attempts < 4 and c.available_at <= now()
    order by c.priority, c.url
    for update of c skip locked
  )
  update public.brand_photo_checks c
    set status = 'checking', lease_token = gen_random_uuid(), lease_until = now() + interval '2 minutes',
      attempts = c.attempts + 1, error_code = null
    from picked where c.tenant_id = picked.tenant_id and c.url = picked.url
    returning c.tenant_id, c.url, c.lease_token, c.attempts;
end $$;
revoke all on function public.claim_named_photo_checks(uuid, text[]) from public, anon, authenticated;
grant execute on function public.claim_named_photo_checks(uuid, text[]) to service_role;

-- `content` is the live version's content with only its picture changed;
-- `expected` is the live (published) version.
create function public.swap_popup_photo(t uuid, popup uuid, expected integer, content jsonb, payload jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
declare p public.brand_popups; live jsonb; old_image text;
begin
  perform private.require_service();
  perform 1 from public.tenants where id = t for update;
  select * into p from public.brand_popups b where b.tenant_id = t and b.id = popup for update;
  if not found or p.status <> 'published' or p.published_revision is distinct from expected then
    return false;
  end if;
  select r.content into live from public.brand_popup_revisions r
    where r.tenant_id = t and r.popup_id = p.id and r.revision = p.published_revision
      and r.template_version = p.template_version;
  if live is null then return false; end if;
  old_image := live->'values'->>'image';
  -- Only GROS's own unchecked picture, never the owner's; and only while
  -- visitors still see it.
  if coalesce(live->'sources'->>'image', '') <> 'photo_library'
    or coalesce(live->'imageUnchecked'->>'url', '') <> coalesce(old_image, '-')
    or position(old_image in coalesce(p.published_payload->>'markup', '')) = 0 then
    return false;
  end if;
  if content is null or jsonb_typeof(content) <> 'object' or octet_length(content::text) > 60000
    or not private.popup_payload_ok(t, payload) then
    raise exception 'Invalid photo change' using errcode = '23514';
  end if;
  -- Only the picture (and its crop and check marks) may change.
  if ((content - 'imageFocus' - 'imageUnchecked') #- '{values,image}' #- '{sources,image}')
      is distinct from ((live - 'imageFocus' - 'imageUnchecked') #- '{values,image}' #- '{sources,image}')
    or coalesce(content->'sources'->>'image', 'photo_library') <> 'photo_library'
    or not private.popup_same_terms(payload, p.published_payload) then
    raise exception 'Only the photo may change' using errcode = '23514';
  end if;
  if p.revision = p.published_revision then
    update public.brand_popups set content = swap_popup_photo.content, revision = revision + 1,
      published_revision = revision + 1, published_payload = swap_popup_photo.payload, published_at = now(), updated_at = now()
    where id = p.id returning * into p;
    insert into public.brand_popup_revisions values (t, p.id, p.revision, p.template_version, p.content, null, now());
  else
    -- The owner has unsaved edits: only what visitors see changes; his
    -- draft takes the new photo only while it still shows that fallback.
    update public.brand_popups set published_payload = swap_popup_photo.payload, updated_at = now(),
      content = case
        when p.content->'values'->>'image' = old_image
          and coalesce(p.content->'sources'->>'image', '') = 'photo_library'
          and coalesce(p.content->'imageUnchecked'->>'url', '') = old_image
        then (jsonb_set(jsonb_set(p.content - 'imageFocus' - 'imageUnchecked', '{values,image}',
            coalesce(swap_popup_photo.content->'values'->'image', '""'::jsonb)), '{sources,image}', '"photo_library"'::jsonb)
          || jsonb_strip_nulls(jsonb_build_object('imageFocus', swap_popup_photo.content->'imageFocus',
            'imageUnchecked', swap_popup_photo.content->'imageUnchecked')))
        else p.content end
    where id = p.id;
  end if;
  perform private.stop_running_popup_test(p.id, 'The popup’s photo changed, so GROS stopped the test.');
  return true;
end $$;
revoke all on function public.swap_popup_photo(uuid, uuid, integer, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.swap_popup_photo(uuid, uuid, integer, jsonb, jsonb) to service_role;

-- A live popup's photo has words on it and GROS may not swap it.
alter table public.popup_alerts drop constraint popup_alerts_kind_check;
alter table public.popup_alerts add constraint popup_alerts_kind_check
  check (kind in ('not_showing', 'no_signups', 'offer_ended', 'welcome_off', 'photo_text'));
