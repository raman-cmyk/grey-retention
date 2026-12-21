-- ADM-EMAIL-CATALOG-003: one niche per brand in the admin email library.
-- The labeller sees one email at a time, so the same brand can get many
-- niches ("pink sliding digicam", "y2k digital cameras"). After each label the
-- worker asks this function to give every email of that brand the brand's
-- most common niche. Brand names are compared without case, accents, spaces
-- or punctuation (HeavenTallow = Heaven Tallow, khàia = khaia).

create function private.catalog_brand_key(brand text)
returns text language sql immutable set search_path = '' as $$
  select regexp_replace(
    translate(lower(coalesce(brand, '')),
      'àáâäãåāèéêëēìíîïīòóôöõøōùúûüūñçýÿ',
      'aaaaaaaeeeeeiiiiiooooooouuuuuncyy'),
    '[^a-z0-9]', '', 'g')
$$;

create function public.align_admin_email_catalog_niche(brand text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  key text := private.catalog_brand_key(brand);
  top text;
  changed integer;
begin
  perform private.require_service();
  if length(key) < 2 then return 0; end if;
  -- A brand needs three labelled emails before its niche is settled.
  select e.labels->>'niche' into top
  from public.admin_email_catalog e
  where e.labels is not null
    and coalesce(e.labels->>'niche', '') <> ''
    and coalesce(e.labels->>'isCopyBrief', 'false') <> 'true'
    and private.catalog_brand_key(e.labels->>'brand') = key
  group by e.labels->>'niche'
  having (select count(*) from public.admin_email_catalog b
          where b.labels is not null
            and coalesce(b.labels->>'niche', '') <> ''
            and private.catalog_brand_key(b.labels->>'brand') = key) >= 3
  order by count(*) desc, length(e.labels->>'niche'), e.labels->>'niche'
  limit 1;
  if top is null then return 0; end if;
  -- jsonb_set touches only the niche, so a label saved at the same moment
  -- for another email of the brand keeps every other field.
  update public.admin_email_catalog e
    set labels = jsonb_set(e.labels, '{niche}', to_jsonb(top))
  where e.labels is not null
    and coalesce(e.labels->>'niche', '') <> ''
    and private.catalog_brand_key(e.labels->>'brand') = key
    and e.labels->>'niche' is distinct from top;
  get diagnostics changed = row_count;
  return changed;
end $$;

revoke all on function private.catalog_brand_key(text) from public, anon, authenticated;
revoke all on function public.align_admin_email_catalog_niche(text)
  from public, anon, authenticated, service_role;
grant execute on function public.align_admin_email_catalog_niche(text) to service_role;
