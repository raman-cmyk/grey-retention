-- SEG-DESCRIBE-001: segments the owner made in Klaviyo from GROS by
-- describing them. GROS knows a store's segments from its weekly history
-- read; this list lets a new one be used at once, until that read has it.
-- No customer data: a name, the owner's words and the rules. Additive only.

create table public.described_segments (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  -- Klaviyo's segment id.
  segment_id text not null check (segment_id ~ '^[A-Za-z0-9]{1,32}$'),
  name text not null check (length(name) between 2 and 60),
  -- An SMS segment is never offered to an email.
  channel text not null check (channel in ('email', 'sms')),
  description text not null check (length(description) between 1 and 500),
  definition jsonb not null check (jsonb_typeof(definition) = 'object' and length(definition::text) <= 20000),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (tenant_id, segment_id)
);
create index described_segments_time on public.described_segments (tenant_id, created_at desc);
create index described_segments_by on public.described_segments (created_by) where created_by is not null;
alter table public.described_segments enable row level security;
create policy described_segments_read on public.described_segments for select to authenticated
  using (private.is_active_member(tenant_id));
revoke all on public.described_segments from public, anon, authenticated, service_role;
grant select on public.described_segments to authenticated, service_role;

-- Saves a segment Klaviyo made. The same segment saved again is new
-- again: GROS lists it until the next history read has it.
create function public.save_described_segment(t uuid, actor uuid, p_segment text, p_name text, p_channel text, p_description text, p_definition jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_service();
  perform 1 from public.tenants where id = t for key share;
  if not found then raise exception 'Workspace unavailable' using errcode = '42501'; end if;
  perform private.require_owner(t, actor);
  insert into public.described_segments (tenant_id, segment_id, name, channel, description, definition, created_by)
    values (t, p_segment, p_name, p_channel, p_description, p_definition, actor)
    on conflict (tenant_id, segment_id) do update set name = excluded.name, created_at = now();
end $$;
revoke all on function public.save_described_segment(uuid, uuid, text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.save_described_segment(uuid, uuid, text, text, text, text, jsonb) to service_role;
