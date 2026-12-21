-- Browser-free deployment configuration. Only service_role can read worker hashes.
alter table public.figma_brand_workspaces add column enabled boolean not null default false;
create table public.figma_backend_settings (
 id boolean primary key default true check(id),
 enabled boolean not null default false,
 worker_secret_hash text not null check(worker_secret_hash ~ '^[0-9a-f]{64}$'),
 updated_at timestamptz not null default now()
);
alter table public.figma_backend_settings enable row level security;
revoke all on public.figma_backend_settings from public,anon,authenticated;
grant all on public.figma_backend_settings to service_role;
