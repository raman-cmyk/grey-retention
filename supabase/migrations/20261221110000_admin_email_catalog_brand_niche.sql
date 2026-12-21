-- ADM-EMAIL-CATALOG-003: one niche per brand in the admin email library.
-- The labeller sees one email at a time, so the same brand can get several
-- niches for the same shop. After each label the worker asks this function to
-- give every email of that brand the brand's most common niche. Brand names
-- are compared without case, accents, spaces or punctuation
-- (Meadow Balm = MeadowBalm = méadow balm).

create function private.catalog_brand_key(brand text)
returns text language sql immutable set search_path = '' as $$
  select regexp_replace(
    translate(lower(coalesce(brand, '')),
      'àáâäãåāèéêëēìíîïīòóôöõøōùúûüūñçýÿ',
      'aaaaaaaeeeeeiiiiiooooooouuuuuncyy'),
    '[^a-z0-9]', '', 'g')
$$;

create index admin_email_catalog_brand_key
  on public.admin_email_catalog (private.catalog_brand_key(labels->>'brand'))
  where labels is not null;

create function public.align_admin_email_catalog_niche(brand text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  key text := private.catalog_brand_key(brand);
  total integer := 0;
  top text;
  votes integer := 0;
  changed integer;
begin
  perform private.require_service();
  if length(key) < 2 then return 0; end if;
  -- Copy briefs neither vote nor change. A brand needs three labelled
  -- emails, and the winning niche at least two of them, before it is settled.
  with brand_niches as (
    select lower(trim(e.labels->>'niche')) as niche
    from public.admin_email_catalog e
    where e.labels is not null
      and private.catalog_brand_key(e.labels->>'brand') = key
      and coalesce(trim(e.labels->>'niche'), '') <> ''
      and coalesce(e.labels->>'isCopyBrief', 'false') <> 'true'
  ), ranked as (
    select n.niche, count(*)::integer as hits
    from brand_niches n
    group by n.niche
    order by count(*) desc, length(n.niche), n.niche
    limit 1
  )
  select (select count(*)::integer from brand_niches), r.niche, r.hits
    into total, top, votes
  from ranked r;
  if top is null or coalesce(total, 0) < 3 or coalesce(votes, 0) < 2 then
    return 0;
  end if;
  -- jsonb_set touches only the niche and the most specific niche tag, so a
  -- label saved at the same moment for another email keeps every other field.
  update public.admin_email_catalog e
    set labels = jsonb_set(
      jsonb_set(e.labels, '{niche}', to_jsonb(top)),
      '{nicheTags}',
      case
        when jsonb_typeof(e.labels->'nicheTags') is distinct from 'array'
          then jsonb_build_array(top)
        when e.labels->'nicheTags'->>-1 = top then e.labels->'nicheTags'
        -- Keep the broad tag: a single tag gets the niche added after it.
        when jsonb_array_length(e.labels->'nicheTags') < 2
          then e.labels->'nicheTags' || jsonb_build_array(top)
        else jsonb_set(e.labels->'nicheTags',
          array[(jsonb_array_length(e.labels->'nicheTags') - 1)::text], to_jsonb(top))
      end)
  where e.labels is not null
    and private.catalog_brand_key(e.labels->>'brand') = key
    and coalesce(trim(e.labels->>'niche'), '') <> ''
    and coalesce(e.labels->>'isCopyBrief', 'false') <> 'true'
    and (e.labels->>'niche' is distinct from top
      or e.labels->'nicheTags'->>-1 is distinct from top);
  get diagnostics changed = row_count;
  return changed;
end $$;

revoke all on function private.catalog_brand_key(text) from public, anon, authenticated;
revoke all on function public.align_admin_email_catalog_niche(text)
  from public, anon, authenticated, service_role;
grant execute on function public.align_admin_email_catalog_niche(text) to service_role;
