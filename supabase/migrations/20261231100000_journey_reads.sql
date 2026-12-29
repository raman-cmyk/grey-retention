-- FLOW-SPEED-001 (owner report of 29 Dec 2026: the Flows pages take very
-- long to open): the last read of a store's flows from Klaviyo is kept, so a
-- page shows it at once and the new read happens after the page is sent.
--
-- * One row per workspace and kind of read ("journey", "totals:...").
--   `source` names the connection it came from: another Klaviyo account
--   never shows what an older one had.
-- * It holds what the flows do and their totals; no customer is in it.
-- * Only the server (service role) reads and writes it, after it checked
--   who is looking. Browser roles have no access at all.
-- * Many servers read at once. `keep_journey_read` decides in one step which
--   read stays: the one that began last, never one that began before the
--   flows were forgotten (GROS turned a flow on or off), and for a day not
--   one with holes over a whole one.
-- * The number is chosen at merge time (D24).

create table public.journey_reads (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 200),
  source text not null check (char_length(source) between 1 and 400),
  -- Null after the read was forgotten.
  value jsonb check (value is null or (jsonb_typeof(value) = 'object' and octet_length(value::text) <= 4194304)),
  -- Klaviyo gave all of it.
  whole boolean not null default true,
  read_at timestamptz not null default now(),
  -- When the oldest part of it was asked for.
  begun_at timestamptz not null default now(),
  forgotten_at timestamptz,
  -- When a new read began: two page views never start it twice.
  reading_since timestamptz,
  primary key (tenant_id, name)
);

alter table public.journey_reads enable row level security;
revoke all on public.journey_reads from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.journey_reads to service_role;

-- Keeps a read. 'kept'; 'older' when a later read or a change is known;
-- 'partial' when it has holes and the kept one is whole.
create or replace function public.keep_journey_read(
  t uuid, read_name text, read_source text, read_value jsonb, is_whole boolean, begun timestamptz
) returns text language plpgsql security invoker set search_path = '' as $$
declare r public.journey_reads;
begin
  insert into public.journey_reads (tenant_id, name, source, value, whole, begun_at)
    values (t, read_name, read_source, read_value, is_whole, begun)
    on conflict (tenant_id, name) do nothing;
  if found then return 'kept'; end if;
  select * into r from public.journey_reads j
    where j.tenant_id = t and j.name = read_name for update;
  if not found then return 'older'; end if;
  if begun <= r.forgotten_at or (r.value is not null and r.source = read_source and begun < r.begun_at) then
    return 'older';
  end if;
  if r.value is not null and r.source = read_source and r.whole and not is_whole
     and r.read_at > now() - interval '1 day' then
    return 'partial';
  end if;
  update public.journey_reads j
    set source = read_source, value = read_value, whole = is_whole, begun_at = begun,
        read_at = now(), reading_since = null
    where j.tenant_id = t and j.name = read_name;
  return 'kept';
end $$;

-- What was read is no longer true, nor is a read that is under way.
create or replace function public.forget_journey_read(t uuid, read_name text)
returns void language sql security invoker set search_path = '' as $$
  insert into public.journey_reads (tenant_id, name, source, forgotten_at)
    values (t, read_name, 'none', clock_timestamp())
    on conflict (tenant_id, name) do update
      set value = null, reading_since = null, forgotten_at = clock_timestamp();
$$;

revoke all on function public.keep_journey_read(uuid, text, text, jsonb, boolean, timestamptz) from public, anon, authenticated;
revoke all on function public.forget_journey_read(uuid, text) from public, anon, authenticated;
grant execute on function public.keep_journey_read(uuid, text, text, jsonb, boolean, timestamptz) to service_role;
grant execute on function public.forget_journey_read(uuid, text) to service_role;
