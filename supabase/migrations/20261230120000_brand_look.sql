-- UI-BRAND-6: the owner edits his brand's look on the Brand page: his own
-- logo (for light and for dark backgrounds), his colors, and which of his
-- website's fonts is for headings and which is for text. His choice always
-- wins over what the Site reader finds, and stays through every later read.
-- Every reader keeps reading the same columns (brand_logos.on_light and
-- on_dark, brand_kits.colors, brand_fonts.fonts), so emails, popups and
-- designs follow the choice with no change of their own.

-- 1. Logos. `own_*` is the owner's upload, `site_*` what his website shows;
--    `on_*` stays the one in use.
alter table public.brand_logos
  add column own_light text check (own_light is null or (length(own_light) <= 1000 and private.https_host(own_light) is not null)),
  add column own_dark text check (own_dark is null or (length(own_dark) <= 1000 and private.https_host(own_dark) is not null)),
  add column site_light text check (site_light is null or (length(site_light) <= 1000 and private.https_host(site_light) is not null)),
  add column site_dark text check (site_dark is null or (length(site_dark) <= 1000 and private.https_host(site_dark) is not null)),
  -- A logo the owner uploads before any website read has no read behind it.
  alter column run_id drop not null;
update public.brand_logos set site_light = on_light, site_dark = on_dark;

-- Uploaded logos: written by the server only, each under its own random
-- name, and served by the app (an email needs a picture that opens).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('brand-logos', 'brand-logos', false, 3000000, array['image/png'])
  on conflict (id) do nothing;

-- As 20260914090074, and the owner's own logos stay in use.
create or replace function public.record_site_logos(job uuid, lease uuid, on_light text default null, on_dark text default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare j public.job_runs; d text;
begin
  j := private.onboarding_lease(job, lease);
  if j.kind <> 'brand.read_site' then raise exception 'Not a site reading job' using errcode = '23514'; end if;
  d := private.site_domain(j.input->>'domain');
  if d is null
    or (on_light is not null and (length(on_light) > 1000 or private.https_host(on_light) is null))
    or (on_dark is not null and (length(on_dark) > 1000 or private.https_host(on_dark) is null))
    or on_light = on_dark then
    raise exception 'Invalid logos' using errcode = '23514';
  end if;
  if exists (select 1 from public.brand_logos b join public.job_runs r on r.tenant_id = b.tenant_id and r.id = b.run_id
      where b.tenant_id = j.tenant_id and r.created_at > j.created_at) then
    return false;
  end if;
  -- A late read of an earlier website never takes the owner's logo with it.
  if exists (select 1 from public.brand_logos b join public.brand_profiles p on p.tenant_id = b.tenant_id
      where b.tenant_id = j.tenant_id and (b.own_light is not null or b.own_dark is not null)
        and private.site_domain(p.domain) is distinct from d) then
    return false;
  end if;
  insert into public.brand_logos as b (tenant_id, run_id, domain, on_light, on_dark, site_light, site_dark)
    values (j.tenant_id, j.id, d, on_light, on_dark, on_light, on_dark)
    on conflict (tenant_id) do update
      set run_id = excluded.run_id, domain = excluded.domain,
          site_light = excluded.site_light, site_dark = excluded.site_dark,
          on_light = coalesce(b.own_light, excluded.site_light),
          on_dark = coalesce(b.own_dark, excluded.site_dark), read_at = now();
  return true;
end $$;
revoke all on function public.record_site_logos(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.record_site_logos(uuid, uuid, text, text) to service_role;

-- The owner's own logo for one background; without `url`, back to the
-- website's.
create function public.set_brand_logo(t uuid, appearance text, url text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare d text;
begin
  perform private.require_member(t, true);
  if appearance is null or appearance not in ('light', 'dark')
    or (url is not null and (length(url) > 1000 or private.https_host(url) is null)) then
    raise exception 'Invalid logo' using errcode = '23514';
  end if;
  select private.site_domain(b.domain) into d from public.brand_profiles b where b.tenant_id = t;
  if d is null then raise exception 'Add your website first' using errcode = '23514'; end if;
  -- What was read from an earlier website is not this brand's; his own is.
  insert into public.brand_logos as b (tenant_id, domain) values (t, d)
    on conflict (tenant_id) do update
      set domain = excluded.domain,
          site_light = case when b.domain = excluded.domain then b.site_light end,
          site_dark = case when b.domain = excluded.domain then b.site_dark end;
  update public.brand_logos b set
      own_light = case when appearance = 'light' then url else b.own_light end,
      own_dark = case when appearance = 'dark' then url else b.own_dark end
    where b.tenant_id = t;
  update public.brand_logos b set
      on_light = coalesce(b.own_light, b.site_light),
      on_dark = coalesce(b.own_dark, b.site_dark)
    where b.tenant_id = t;
end $$;
revoke all on function public.set_brand_logo(uuid, text, text) from public, anon, service_role;
grant execute on function public.set_brand_logo(uuid, text, text) to authenticated;

-- A new website: the owner's logos move with him, and what was read from
-- the old one (its logos, and his choice among its fonts) stays behind.
create function private.keep_own_look() returns trigger
language plpgsql security definer set search_path = '' as $$
declare d text := private.site_domain(new.domain);
begin
  if d is null or d is not distinct from private.site_domain(old.domain) then return null; end if;
  update public.brand_logos b set domain = d, site_light = null, site_dark = null,
      on_light = b.own_light, on_dark = b.own_dark
    where b.tenant_id = new.tenant_id and b.domain <> d and (b.own_light is not null or b.own_dark is not null);
  update public.brand_fonts b set own_heading = null, own_body = null, fonts = coalesce(b.site_fonts, b.fonts)
    where b.tenant_id = new.tenant_id and b.domain <> d and (b.own_heading is not null or b.own_body is not null);
  return null;
end $$;
revoke all on function private.keep_own_look() from public, anon, authenticated, service_role;
create trigger brand_look_follows_website after update of domain on public.brand_profiles
  for each row execute function private.keep_own_look();

-- 2. Colors: the owner's list against the version he saw. `main_color` is
--    the one he put first: emails use it for buttons. Null while the list
--    is only what was found, which has no order. The kit's own trigger still protects emails already on their way.
--    Browser roles only ever read a kit (no row rule lets them write).
revoke insert, update, delete, truncate on public.brand_kits from anon, authenticated;
alter table public.brand_kits add column main_color text
  check (main_color is null or main_color ~ '^#[0-9a-f]{6}$');
create function public.save_brand_colors(t uuid, expected_revision integer, colors text[])
returns integer language plpgsql security definer set search_path = '' as $$
declare k public.brand_kits; clean text[]; r integer;
begin
  perform private.require_member(t, true);
  if colors is null or cardinality(colors) > 10
    or exists (select 1 from unnest(colors) c where c is null or c !~ '^#[0-9A-Fa-f]{6}$') then
    raise exception 'Check the colors' using errcode = '23514';
  end if;
  select coalesce(array_agg(x.c order by x.n), '{}') into clean
    from (select lower(c) as c, min(n) as n from unnest(colors) with ordinality u(c, n) group by lower(c)) x;
  select * into k from public.brand_kits where tenant_id = t for update;
  if coalesce(k.revision, 0) is distinct from expected_revision then
    raise exception 'Colors changed in another window' using errcode = 'PT409';
  end if;
  if k.tenant_id is not null and k.colors = clean and k.main_color is not distinct from clean[1] then return k.revision; end if;
  insert into public.brand_kits as b (tenant_id, colors, main_color, synthetic, approved_by)
    values (t, clean, clean[1], false, auth.uid())
    on conflict (tenant_id) do update
      set colors = excluded.colors, main_color = excluded.main_color, synthetic = false, approved_by = excluded.approved_by,
          revision = b.revision + 1, updated_at = now()
    returning b.revision into r;
  return r;
end $$;
revoke all on function public.save_brand_colors(uuid, integer, text[]) from public, anon, service_role;
grant execute on function public.save_brand_colors(uuid, integer, text[]) to authenticated;

-- 3. Fonts: `site_fonts` is the list as read; `fonts`, which every email
--    and popup reads, is the same list with the owner's choice of roles.
alter table public.brand_fonts
  add column site_fonts jsonb,
  add column own_heading text,
  add column own_body text;
update public.brand_fonts set site_fonts = fonts;
alter table public.brand_fonts add constraint brand_fonts_site_fonts_ok
  check (site_fonts is null or private.site_fonts_ok(site_fonts));

-- The list with the owner's fonts for headings and text, heading fonts
-- first. A choice no longer on the website is passed over.
create function private.fonts_chosen(fonts jsonb, heading text, body text)
returns jsonb language sql immutable set search_path = '' as $$
  with f as (
    select value as font, ordinality as n, lower(value->>'family') as name
    from jsonb_array_elements(fonts) with ordinality
  ), pick as (
    select (select name from f where name = lower(heading)) as heading,
           (select name from f where name = lower(body)) as body
  ), given as (
    select f.font, f.n,
      case when p.heading is null then f.font->'roles' ? 'heading' else f.name = p.heading end as h,
      case when p.body is null then f.font->'roles' ? 'body' else f.name = p.body end as b
    from f cross join pick p
  )
  select coalesce(jsonb_agg(
    jsonb_set(font, '{roles}', to_jsonb(array_remove(array[case when h then 'heading' end, case when b then 'body' end], null)))
    order by h desc, b desc, n), '[]'::jsonb)
  from given
$$;
revoke all on function private.fonts_chosen(jsonb, text, text) from public, anon, authenticated, service_role;

-- As 20260914090084, and the owner's choice of fonts stays in use.
create or replace function public.record_site_fonts(job uuid, lease uuid, fonts jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
declare j public.job_runs; d text;
begin
  j := private.onboarding_lease(job, lease);
  if j.kind <> 'brand.read_site' then raise exception 'Not a site reading job' using errcode = '23514'; end if;
  d := private.site_domain(j.input->>'domain');
  if d is null then raise exception 'Invalid site reading' using errcode = '23514'; end if;
  if not coalesce(private.site_fonts_ok(fonts), false) then raise exception 'Invalid fonts' using errcode = '23514'; end if;
  if exists (select 1 from public.brand_fonts b join public.job_runs r on r.tenant_id = b.tenant_id and r.id = b.run_id
      where b.tenant_id = j.tenant_id and r.created_at > j.created_at) then
    return false;
  end if;
  insert into public.brand_fonts as b (tenant_id, run_id, domain, fonts, site_fonts)
    values (j.tenant_id, j.id, d, fonts, fonts)
    on conflict (tenant_id) do update
      set run_id = excluded.run_id, domain = excluded.domain, site_fonts = excluded.site_fonts,
          fonts = case when b.own_heading is null and b.own_body is null then excluded.site_fonts
            else private.fonts_chosen(excluded.site_fonts, b.own_heading, b.own_body) end,
          read_at = now();
  return true;
end $$;
revoke all on function public.record_site_fonts(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.record_site_fonts(uuid, uuid, jsonb) to service_role;

-- The owner's fonts for headings and for text, from the ones on his
-- website; without a name, the website's own.
create function public.choose_brand_fonts(t uuid, heading text default null, body text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare f public.brand_fonts; found_fonts jsonb;
begin
  perform private.require_member(t, true);
  select * into f from public.brand_fonts where tenant_id = t for update;
  found_fonts := coalesce(f.site_fonts, f.fonts, '[]'::jsonb);
  if exists (select 1 from unnest(array[heading, body]) x where x is not null and not exists (
      select 1 from jsonb_array_elements(found_fonts) e where lower(e->>'family') = lower(x))) then
    raise exception 'Choose a font from your website' using errcode = '23514';
  end if;
  update public.brand_fonts b set own_heading = heading, own_body = body, site_fonts = found_fonts,
      fonts = case when heading is null and body is null then found_fonts
        else private.fonts_chosen(found_fonts, heading, body) end
    where b.tenant_id = t;
end $$;
revoke all on function public.choose_brand_fonts(uuid, text, text) from public, anon, service_role;
grant execute on function public.choose_brand_fonts(uuid, text, text) to authenticated;
