-- Reuse the privacy-policy link the store actually publishes in its
-- visible website navigation. Only the site reader's leased worker may
-- write; workspace members may read. Absence of a link does not fabricate
-- a conventional route or erase a previously captured destination.
create or replace function private.site_policy_url_ok(address text, domain text)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(length(address) between 1 and 500
    and address !~ '[[:space:]\\<>"'']'
    and address !~* '%(0[0-9a-f]|1[0-9a-f]|7f)'
    and private.site_domain(private.https_host(address)) is not null
    and private.on_site(private.https_host(address), domain), false)
$$;
revoke all on function private.site_policy_url_ok(text, text) from public, anon, authenticated, service_role;

create table public.brand_privacy_links (
  tenant_id uuid primary key references public.tenants(id),
  run_id uuid not null,
  domain text not null check (coalesce(domain = private.site_domain(domain), false)),
  url text not null check (private.site_policy_url_ok(url, domain)),
  source_page text not null check (private.site_policy_url_ok(source_page, domain)),
  label text not null check (length(label) between 1 and 80),
  read_at timestamptz not null default now(),
  foreign key (tenant_id, run_id) references public.job_runs(tenant_id, id)
);
alter table public.brand_privacy_links enable row level security;
create policy member_read on public.brand_privacy_links for select to authenticated
  using ((select private.is_active_member(tenant_id)));
revoke all on public.brand_privacy_links from public, anon;
revoke insert, update, delete, truncate, references, trigger on public.brand_privacy_links from authenticated, service_role;
grant select on public.brand_privacy_links to authenticated, service_role;
do $$ begin
  if current_setting('server_version_num')::integer >= 170000 then
    execute 'revoke maintain on public.brand_privacy_links from public, anon, authenticated, service_role';
  end if;
end $$;

create or replace function public.record_site_privacy(
  job uuid, lease uuid, policy_url text, source_page text, link_label text
)
returns boolean language plpgsql security definer set search_path = '' as $$
declare j public.job_runs; d text; saved text;
begin
  j := private.onboarding_lease(job, lease);
  if j.kind <> 'brand.read_site' then raise exception 'Not a site reading job' using errcode = '23514'; end if;
  d := private.site_domain(j.input->>'domain');
  if d is null then raise exception 'Invalid site reading' using errcode = '23514'; end if;
  if not private.site_policy_url_ok(policy_url, d) or not private.site_policy_url_ok(source_page, d)
    or link_label is null or length(link_label) not between 1 and 80 then
    raise exception 'Invalid privacy policy source' using errcode = '23514';
  end if;
  -- The lease holds the tenant lock, which saving its website takes too.
  select private.site_domain(b.domain) into saved from public.brand_profiles b where b.tenant_id = j.tenant_id;
  if saved is distinct from d then return false; end if;
  if exists (
    select 1 from public.brand_privacy_links b
      join public.job_runs r on r.tenant_id = b.tenant_id and r.id = b.run_id
    where b.tenant_id = j.tenant_id and r.created_at > j.created_at
  ) then return false; end if;
  insert into public.brand_privacy_links(tenant_id, run_id, domain, url, source_page, label)
    values (j.tenant_id, j.id, d, policy_url, source_page, link_label)
    on conflict (tenant_id) do update
      set run_id = excluded.run_id, domain = excluded.domain, url = excluded.url,
        source_page = excluded.source_page, label = excluded.label, read_at = now();
  return true;
end $$;
revoke all on function public.record_site_privacy(uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.record_site_privacy(uuid, uuid, text, text, text) to service_role;
