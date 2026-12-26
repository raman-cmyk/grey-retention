-- ADM-EMAIL-CATALOG-010: where each library email was collected (Milled,
-- Really Good Emails, Email Donut, Figma) and live counts per source, niche
-- and type. The source picked at upload is stored in source_data.origin.
-- Without one, the collector's file name decides; anything else stays null
-- ("Not known"), never a guess.

-- Uploads from before the picker whose file names do not say. The first
-- library batch was exported from the owner's Figma files; the numbered
-- batches were saved from Milled; one-word names in the Really Good Emails
-- batch are that site's page names.
update public.admin_email_catalog set source_data = source_data || '{"origin":"figma"}'
  where kind = 'upload' and created_at < '2026-12-21T00:00:00Z' and not source_data ? 'origin';
update public.admin_email_catalog set source_data = source_data || '{"origin":"milled"}'
  where kind = 'upload' and title ~ '^[A-Za-z]+_[0-9]{2}_'
    and created_at >= '2026-12-25T00:00:00Z' and created_at < '2026-12-26T00:00:00Z'
    and not source_data ? 'origin';
update public.admin_email_catalog set source_data = source_data || '{"origin":"email_donut"}'
  where kind = 'upload' and title ~ '^[A-Za-z0-9]+-[0-9]{2}-'
    and created_at >= '2026-12-25T00:00:00Z' and created_at < '2026-12-26T00:00:00Z'
    and not source_data ? 'origin';
update public.admin_email_catalog set source_data = source_data || '{"origin":"really_good_emails"}'
  where kind = 'upload' and title ~ '^[a-z0-9]+\.jpg$'
    and created_at >= '2026-12-26T16:00:00Z' and not source_data ? 'origin';

alter table public.admin_email_catalog add column origin text generated always as (
  case
    when source_data->>'origin' in ('milled','really_good_emails','email_donut','figma','other')
      then source_data->>'origin'
    when kind <> 'upload' then 'figma'
    -- Brand__Subject-words__1a2b3c4d.jpg
    when title ~ '^.+__.+__[0-9a-f]{8}\.jpe?g$' then 'email_donut'
    -- The page name in a reallygoodemails.com link: words-joined-by-hyphens.jpg
    when title ~ '^[a-z0-9+_%-]*-[a-z0-9+_%-]*\.jpe?g$' then 'really_good_emails'
  end) stored;
create index admin_email_catalog_origin on public.admin_email_catalog (origin);

-- Ranked search applies the source before it keeps the closest matches.
drop function public.search_admin_email_catalog(text,text,text,text,integer,jsonb,integer);
create function public.search_admin_email_catalog(query text, industry text default null,
  email_type text default null, stage text default null, max_rows integer default 400,
  label_match jsonb default null, min_quality integer default null, from_origin text default null)
returns table(id uuid) language sql stable set search_path = '' as $$
  select c.id
  from public.admin_email_catalog c, to_tsquery('simple'::regconfig, query) q
  where c.kind in ('upload','figma_frame') and c.labels is not null
    and c.deleted_at is null
    and c.search_words @@ q
    and (industry is null or c.labels->>'industry' = industry)
    and (email_type is null or c.labels->>'emailType' = email_type)
    and (stage is null or c.labels->>'sequenceRole' = stage)
    and (from_origin is null or coalesce(c.origin,'unknown') = from_origin)
    and (label_match is null or jsonb_typeof(label_match) <> 'object' or c.labels @> label_match)
    and (min_quality is null or (jsonb_typeof(c.labels->'designQuality') = 'number'
      and (c.labels->>'designQuality')::numeric >= min_quality))
  order by ts_rank_cd(c.search_words,q) desc,
    case when jsonb_typeof(c.labels->'designQuality') = 'number'
      then (c.labels->>'designQuality')::numeric else 0 end desc,
    c.created_at desc,c.id desc
  limit least(greatest(coalesce(max_rows,400),1),1000)
$$;
revoke all on function public.search_admin_email_catalog(text,text,text,text,integer,jsonb,integer,text)
  from public, anon, authenticated, service_role;
grant execute on function public.search_admin_email_catalog(text,text,text,text,integer,jsonb,integer,text)
  to service_role;

-- Counts for the library under the chosen filters. Each list ignores its own
-- filter, so picking Skincare still shows how many the other niches hold.
-- Emails still waiting for labels are counted under "unlabelled".
create function public.count_admin_email_catalog(query text default null, industry text default null,
  email_type text default null, stage text default null, label_match jsonb default null,
  min_quality integer default null, from_origin text default null)
returns jsonb language sql stable set search_path = '' as $$
  with emails as materialized (
    select coalesce(c.labels->>'industry','unlabelled') as niche,
      coalesce(c.labels->>'emailType','unlabelled') as type,
      coalesce(c.origin,'unknown') as origin,
      nullif(lower(regexp_replace(c.labels->>'brand','[^[:alnum:]]','','g')),'') as brand,
      industry is null or c.labels->>'industry' is not distinct from industry as in_niche,
      email_type is null or c.labels->>'emailType' is not distinct from email_type as in_type,
      from_origin is null or coalesce(c.origin,'unknown') = from_origin as in_origin
    from public.admin_email_catalog c
    where c.kind in ('upload','figma_frame') and c.deleted_at is null
      and coalesce(c.labels->>'isCopyBrief','false') <> 'true'
      and (query is null or (c.labels is not null
        and c.search_words @@ to_tsquery('simple'::regconfig, query)))
      and (stage is null or c.labels->>'sequenceRole' = stage)
      and (label_match is null or c.labels @> label_match)
      and (min_quality is null or (jsonb_typeof(c.labels->'designQuality') = 'number'
        and (c.labels->>'designQuality')::numeric >= min_quality))
  )
  select jsonb_build_object(
    'total', (select count(*) from emails where in_niche and in_type and in_origin),
    'brands', (select count(distinct brand) from emails where in_niche and in_type and in_origin),
    'niches', coalesce((select jsonb_object_agg(niche,n) from
      (select niche,count(*) n from emails where in_type and in_origin group by niche) x),'{}'),
    'types', coalesce((select jsonb_object_agg(type,n) from
      (select type,count(*) n from emails where in_niche and in_origin group by type) x),'{}'),
    'origins', coalesce((select jsonb_object_agg(origin,n) from
      (select origin,count(*) n from emails where in_niche and in_type group by origin) x),'{}'))
$$;
revoke all on function public.count_admin_email_catalog(text,text,text,text,jsonb,integer,text)
  from public, anon, authenticated, service_role;
grant execute on function public.count_admin_email_catalog(text,text,text,text,jsonb,integer,text)
  to service_role;
