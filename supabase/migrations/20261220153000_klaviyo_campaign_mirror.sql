-- KLV-MIRROR: a fresh copy of the brand's Klaviyo campaigns.
--
-- The history read (brand.read_history) is heavy (a year of sends,
-- orders, refunds and flows) and runs weekly, so a campaign the owner sent
-- or drafted in Klaviyo yesterday was missing from the calendar for days.
-- The mirror is the light read beside it:
--
-- * klaviyo_campaigns: one row per Klaviyo campaign message of any status
--   (draft, scheduled, sending, sent, cancelled), with its latest results
--   once the daily report has read them. Read on demand (opening Campaigns,
--   "Sync now"), every hour, and fully once a day.
-- * klaviyo_campaign_syncs: per workspace, when it was last pulled, a
--   short lease so two pulls never run at once, and the day's count of
--   report questions (Klaviyo allows 225 a day per account; GROS keeps
--   well under it).
--
-- Only the service role writes (the pull runs on the server with the
-- workspace's stored key); active members read their own workspace.

create table public.klaviyo_campaigns (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  message_id text not null check (message_id ~ '^[A-Za-z0-9]{1,64}$'),
  campaign_id text check (campaign_id ~ '^[A-Za-z0-9]{1,64}$'),
  status text not null check (status in ('draft','scheduled','sending','sent','cancelled')),
  name text check (length(name) <= 200),
  campaign_name text check (length(campaign_name) <= 200),
  subject text check (length(subject) <= 300),
  preview text check (length(preview) <= 300),
  channel text check (length(channel) <= 20),
  strategy text not null default 'static' check (strategy in ('static','local','optimized')),
  archived boolean not null default false,
  ab_test boolean not null default false,
  content_known boolean not null default false,
  send_at timestamptz,
  created_in_klaviyo timestamptz,
  results jsonb check (results is null or (jsonb_typeof(results) = 'object' and length(results::text) <= 2000)),
  results_at timestamptz,
  seen_at timestamptz not null default now(),
  primary key (tenant_id, message_id)
);
create index klaviyo_campaigns_send_at on public.klaviyo_campaigns (tenant_id, send_at);
alter table public.klaviyo_campaigns enable row level security;
create policy klaviyo_campaigns_read on public.klaviyo_campaigns for select to authenticated
  using (private.is_active_member(tenant_id));
revoke all on public.klaviyo_campaigns from public, anon, authenticated, service_role;
grant select on public.klaviyo_campaigns to authenticated;
grant select, insert, update, delete on public.klaviyo_campaigns to service_role;

create table public.klaviyo_campaign_syncs (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  pulled_at timestamptz,
  full_at timestamptz,
  results_at timestamptz,
  lease_until timestamptz,
  report_day date,
  report_calls integer not null default 0 check (report_calls between 0 and 1000),
  placed_order_metric text check (placed_order_metric ~ '^[A-Za-z0-9]{1,64}$'),
  state text not null default 'ready' check (state in ('ready','paused','failed')),
  reason text check (length(reason) <= 80),
  updated_at timestamptz not null default now()
);
alter table public.klaviyo_campaign_syncs enable row level security;
create policy klaviyo_campaign_syncs_read on public.klaviyo_campaign_syncs for select to authenticated
  using (private.is_active_member(tenant_id));
revoke all on public.klaviyo_campaign_syncs from public, anon, authenticated, service_role;
grant select on public.klaviyo_campaign_syncs to authenticated;
grant select, insert, update, delete on public.klaviyo_campaign_syncs to service_role;
