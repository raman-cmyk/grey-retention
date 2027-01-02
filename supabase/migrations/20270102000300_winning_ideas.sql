-- WIN-IDEAS-001: what the best past emails are worth for a new month.
--
-- winning_emails: one past email taken apart into what can be used again.
-- * parts: element, angle, layout, structure, cta, needs. Null when it could
--   not be read (yet). Its results are not copied here: they stay in the
--   Klaviyo history and keep counting.
-- * audience: the names of the lists and segments it went to; null: unknown.
-- * tries: how often it gave no answer; after the third time it is left out.
--
-- winning_ideas: the ideas made from them for one month.
-- * made_from: a fingerprint of the winners and key dates they rest on. When
--   that changes, they are made again.
-- * lease_until: who is making them now, so two open pages never pay twice.
--
-- Only the server writes; active members read their own workspace.
create table public.winning_emails (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  message_id text not null check (message_id ~ '^[A-Za-z0-9]{1,64}$'),
  parts jsonb check (jsonb_typeof(parts) = 'object' and octet_length(parts::text) <= 8000),
  audience text[] check (cardinality(audience) <= 20),
  tries smallint not null default 0 check (tries between 0 and 3),
  read_at timestamptz not null default now(),
  primary key (tenant_id, message_id)
);
create table public.winning_ideas (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  month text not null check (month ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'),
  made_from text check (length(made_from) between 1 and 100),
  ideas jsonb not null default '[]' check (jsonb_typeof(ideas) = 'array' and octet_length(ideas::text) <= 20000),
  made_at timestamptz,
  lease_until timestamptz,
  primary key (tenant_id, month)
);
alter table public.winning_emails enable row level security;
alter table public.winning_ideas enable row level security;
create policy winning_emails_read on public.winning_emails for select to authenticated
  using (private.is_active_member(tenant_id));
create policy winning_ideas_read on public.winning_ideas for select to authenticated
  using (private.is_active_member(tenant_id));
revoke all on public.winning_emails, public.winning_ideas from public, anon, authenticated, service_role;
grant select on public.winning_emails, public.winning_ideas to authenticated;
grant select, insert, update, delete on public.winning_emails, public.winning_ideas to service_role;
