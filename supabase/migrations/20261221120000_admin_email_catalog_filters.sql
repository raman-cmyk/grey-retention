-- ADM-EMAIL-CATALOG-004: more email library filters (season, offer, send
-- type, format, style, mechanic, hero, tone, background, price, urgency and a
-- minimum design quality). Ranked search must apply them before it keeps the
-- closest 400, or a filtered search would lose matches past that cut.
-- Filters other than niche/type/stage arrive as one JSON containment match:
-- {"season":"halloween","mechanics":["countdown"]} matches any email whose
-- labels hold those values (a list field matches when it includes the value).
create index admin_email_catalog_labels on public.admin_email_catalog
  using gin (labels jsonb_path_ops);

drop function public.search_admin_email_catalog(text,text,text,text,integer);
create function public.search_admin_email_catalog(query text, industry text default null,
  email_type text default null, stage text default null, max_rows integer default 400,
  label_match jsonb default null, min_quality integer default null)
returns table(id uuid) language sql stable set search_path = '' as $$
  select c.id
  from public.admin_email_catalog c, to_tsquery('simple'::regconfig, query) q
  where c.kind in ('upload','figma_frame') and c.labels is not null
    and c.search_words @@ q
    and (industry is null or c.labels->>'industry' = industry)
    and (email_type is null or c.labels->>'emailType' = email_type)
    and (stage is null or c.labels->>'sequenceRole' = stage)
    and (label_match is null or jsonb_typeof(label_match) <> 'object'
      or c.labels @> label_match)
    and (min_quality is null or (jsonb_typeof(c.labels->'designQuality') = 'number'
      and (c.labels->>'designQuality')::numeric >= min_quality))
  order by ts_rank_cd(c.search_words, q) desc,
    case when jsonb_typeof(c.labels->'designQuality') = 'number'
      then (c.labels->>'designQuality')::numeric else 0 end desc,
    c.created_at desc, c.id desc
  limit least(greatest(coalesce(max_rows, 400), 1), 1000)
$$;
revoke all on function public.search_admin_email_catalog(text,text,text,text,integer,jsonb,integer)
  from public, anon, authenticated, service_role;
grant execute on function public.search_admin_email_catalog(text,text,text,text,integer,jsonb,integer)
  to service_role;
