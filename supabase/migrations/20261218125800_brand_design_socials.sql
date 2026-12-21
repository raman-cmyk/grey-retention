create table public.brand_design_socials (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  platform text not null check (platform in ('instagram','facebook','tiktok','youtube','pinterest','x','linkedin','threads')),
  url text not null check (length(url)<=1500 and url ~ '^https://[[:alnum:]][[:alnum:].-]+([/?#]|$)'),
  icon_light_path text,
  icon_dark_path text,
  unique (tenant_id,platform)
);
alter table public.brand_design_socials enable row level security;
revoke all on public.brand_design_socials from anon,authenticated,service_role;
grant select on public.brand_design_socials to authenticated,service_role;
create policy design_social_member_read on public.brand_design_socials
  for select to authenticated using (private.is_active_member(tenant_id));
grant delete on public.brand_design_socials to authenticated;
create policy design_social_owner_remove on public.brand_design_socials
  for delete to authenticated using (private.is_active_member(tenant_id,array['owner']::public.tenant_role[]));

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('brand-design-icons','brand-design-icons',false,3000000,array['image/png']) on conflict(id) do nothing;

create function public.save_brand_design_social(t uuid,p_platform text,p_url text,p_light text,p_dark text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not private.is_active_member(t,array['owner']::public.tenant_role[]) then
    raise exception 'Workspace owner required' using errcode='42501';
  end if;
  if (p_light is not null and p_light not like t::text||'/%') or
     (p_dark is not null and p_dark not like t::text||'/%') then
    raise exception 'Icon does not belong to the workspace' using errcode='42501';
  end if;
  insert into public.brand_design_socials as s(tenant_id,platform,url,icon_light_path,icon_dark_path)
    values(t,p_platform,p_url,p_light,p_dark)
    on conflict(tenant_id,platform) do update set url=excluded.url,
      icon_light_path=coalesce(excluded.icon_light_path,s.icon_light_path),
      icon_dark_path=coalesce(excluded.icon_dark_path,s.icon_dark_path);
end $$;
revoke all on function public.save_brand_design_social(uuid,text,text,text,text) from public,anon,service_role;
grant execute on function public.save_brand_design_social(uuid,text,text,text,text) to authenticated;
