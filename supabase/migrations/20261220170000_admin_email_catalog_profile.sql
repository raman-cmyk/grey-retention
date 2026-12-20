-- ADM-EMAIL-CATALOG-002: the email profile is richer than the first labels
-- (niche tags, sequence stage, sections, mechanics, design quality, when to
-- use it), so the stored JSON may be longer and search reads more of it.
alter table public.admin_email_catalog
  drop constraint admin_email_catalog_labels_check,
  add constraint admin_email_catalog_labels_check
    check (jsonb_typeof(labels) = 'object' and length(labels::text) <= 16000);

drop index public.admin_email_catalog_search;
alter table public.admin_email_catalog drop column search_words;
alter table public.admin_email_catalog add column search_words tsvector
  generated always as (to_tsvector('simple'::regconfig,
    title || ' ' ||
    coalesce(labels->>'brand','') || ' ' ||
    coalesce(labels->>'industry','') || ' ' ||
    coalesce(labels->>'niche','') || ' ' ||
    coalesce(labels->>'nicheTags','') || ' ' ||
    coalesce(labels->>'productTypes','') || ' ' ||
    coalesce(labels->>'emailType','') || ' ' ||
    coalesce(labels->>'sequenceRole','') || ' ' ||
    coalesce(labels->>'season','') || ' ' ||
    coalesce(labels->>'occasion','') || ' ' ||
    coalesce(labels->>'offerType','') || ' ' ||
    coalesce(labels->>'offer','') || ' ' ||
    coalesce(labels->>'mechanics','') || ' ' ||
    coalesce(labels->>'headline','') || ' ' ||
    coalesce(labels->>'useWhen','') || ' ' ||
    coalesce(labels->>'keywords',''))) stored;
create index admin_email_catalog_search on public.admin_email_catalog using gin(search_words);
create index admin_email_catalog_stage on public.admin_email_catalog ((labels->>'sequenceRole'));

-- Ranked search reads the closest matches first (any query word, weighted
-- by how many match and how close together), not the newest, so an older
-- exact match is never cut off before the profile ranking runs.
create function public.search_admin_email_catalog(query text, industry text default null,
  email_type text default null, stage text default null, max_rows integer default 400)
returns table(id uuid) language sql stable set search_path = '' as $$
  select c.id
  from public.admin_email_catalog c, to_tsquery('simple'::regconfig, query) q
  where c.kind in ('upload','figma_frame') and c.labels is not null
    and c.search_words @@ q
    and (industry is null or c.labels->>'industry' = industry)
    and (email_type is null or c.labels->>'emailType' = email_type)
    and (stage is null or c.labels->>'sequenceRole' = stage)
  order by ts_rank_cd(c.search_words, q) desc,
    case when jsonb_typeof(c.labels->'designQuality') = 'number'
      then (c.labels->>'designQuality')::numeric else 0 end desc,
    c.created_at desc, c.id desc
  limit least(greatest(coalesce(max_rows, 400), 1), 1000)
$$;
revoke all on function public.search_admin_email_catalog(text,text,text,text,integer)
  from public, anon, authenticated, service_role;
grant execute on function public.search_admin_email_catalog(text,text,text,text,integer) to service_role;
