-- CAMP-LOOK-001: is an email in Klaviyo plain text or a design?
--
-- Klaviyo lists a campaign without saying which of the two it is, so the
-- calendar showed every one of them as a designed email. GROS now reads each
-- email's template once (GET only) and keeps the answer here.
--
-- * look: 'text' or 'design'; null when the email was read but does not say,
--   or could not be read.
-- * tries: how often it gave no answer; a sent email is not asked for again
--   after the third time.
-- * checked_at: when it was last read. A draft can still change, so it is
--   read again after a day, and once more after it was sent.
--
-- Beside klaviyo_campaigns, not in it: older sends are known only from the
-- weekly history and have no row there. Only the server writes; active
-- members read their own workspace.
create table public.klaviyo_email_looks (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  message_id text not null check (message_id ~ '^[A-Za-z0-9]{1,64}$'),
  look text check (look in ('text','design')),
  tries smallint not null default 0 check (tries between 0 and 3),
  checked_at timestamptz not null default now(),
  primary key (tenant_id, message_id)
);
alter table public.klaviyo_email_looks enable row level security;
create policy klaviyo_email_looks_read on public.klaviyo_email_looks for select to authenticated
  using (private.is_active_member(tenant_id));
revoke all on public.klaviyo_email_looks from public, anon, authenticated, service_role;
grant select on public.klaviyo_email_looks to authenticated;
grant select, insert, update, delete on public.klaviyo_email_looks to service_role;
