create table public.brand_design_facts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  fact text not null check (length(btrim(fact)) between 2 and 300 and fact !~ '[<>{}]'),
  source_url text not null check (length(source_url)<=1500 and source_url ~ '^https://[[:alnum:]][[:alnum:].-]+([/?#]|$)'),
  approved_by uuid not null default auth.uid() references public.profiles(id),
  approved_at timestamptz not null default now()
);
create unique index brand_design_facts_unique on public.brand_design_facts(tenant_id,lower(btrim(fact)));
alter table public.brand_design_facts enable row level security;
revoke all on public.brand_design_facts from anon,authenticated,service_role;
grant select on public.brand_design_facts to authenticated,service_role;
grant insert(tenant_id,fact,source_url),delete on public.brand_design_facts to authenticated;
create policy design_facts_member_read on public.brand_design_facts
  for select to authenticated using (private.is_active_member(tenant_id));
create policy design_facts_owner_add on public.brand_design_facts
  for insert to authenticated with check (
    approved_by=auth.uid() and private.is_active_member(tenant_id,array['owner']::public.tenant_role[])
  );
create policy design_facts_owner_remove on public.brand_design_facts
  for delete to authenticated using (private.is_active_member(tenant_id,array['owner']::public.tenant_role[]));
