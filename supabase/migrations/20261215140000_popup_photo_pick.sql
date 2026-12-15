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
--    found words on gets the next photo: `swap_popup_photo` publishes a new
--    version with only the picture changed (the same offer, list, websites,
--    consent and delivery), only while it is live as saved, only for a
--    picture GROS chose (never the owner's own). A running test stops (its
--    first version just changed).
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

create function public.swap_popup_photo(t uuid, popup uuid, expected integer, content jsonb, payload jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
declare p public.brand_popups;
begin
  perform private.require_service();
  perform 1 from public.tenants where id = t for update;
  select * into p from public.brand_popups b where b.tenant_id = t and b.id = popup for update;
  if not found or p.status <> 'published' or p.revision <> expected or p.published_revision is distinct from expected then
    return false;
  end if;
  -- Only GROS's own unchecked picture, never the owner's.
  if coalesce(p.content->'sources'->>'image', '') <> 'photo_library'
    or coalesce(p.content->'imageUnchecked'->>'url', '') <> coalesce(p.content->'values'->>'image', '-') then
    return false;
  end if;
  if content is null or jsonb_typeof(content) <> 'object' or octet_length(content::text) > 60000
    or not private.popup_payload_ok(t, payload) then
    raise exception 'Invalid photo change' using errcode = '23514';
  end if;
  -- Only the picture (and its crop and check marks) may change.
  if ((content - 'imageFocus' - 'imageUnchecked') #- '{values,image}' #- '{sources,image}')
      is distinct from ((p.content - 'imageFocus' - 'imageUnchecked') #- '{values,image}' #- '{sources,image}')
    or coalesce(content->'sources'->>'image', 'photo_library') <> 'photo_library'
    or not private.popup_same_terms(payload, p.published_payload) then
    raise exception 'Only the photo may change' using errcode = '23514';
  end if;
  update public.brand_popups set content = swap_popup_photo.content, revision = revision + 1,
    published_revision = revision + 1, published_payload = swap_popup_photo.payload, published_at = now(), updated_at = now()
  where id = p.id returning * into p;
  insert into public.brand_popup_revisions values (t, p.id, p.revision, p.template_version, p.content, null, now());
  perform private.stop_running_popup_test(p.id, 'The popup’s photo changed, so GROS stopped the test.');
  return true;
end $$;
revoke all on function public.swap_popup_photo(uuid, uuid, integer, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.swap_popup_photo(uuid, uuid, integer, jsonb, jsonb) to service_role;
