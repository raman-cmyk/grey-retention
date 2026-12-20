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
