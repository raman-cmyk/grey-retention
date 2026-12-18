-- Each row opts one workspace into the existing paid decorative image tool.
create table public.client_design_gemini_backgrounds (
  tenant_id uuid primary key references public.tenants(id) on delete cascade
);

alter table public.client_design_gemini_backgrounds enable row level security;
revoke all on public.client_design_gemini_backgrounds from public, anon, authenticated, service_role;
grant select on public.client_design_gemini_backgrounds to service_role;
