-- POP-IMG-102: telling real photos from icons without AI. One row per
-- workspace photo address: `photo`, `icon` (an SVG, a small picture, or a
-- near-flat graphic) or unknown (null). The server measures what it can
-- from a picture's bytes (`record_photo_shapes`, service only); the Ready
-- screen's browser measures the rest (`report_photo_shapes`, the owner or
-- an admin) and its answer wins. A popup's fallback picture must be a
-- measured `photo`; an `icon` is never used.
-- The number is chosen at merge time (D24): it must sort after the newest
-- migration on main.

create table public.popup_photo_shapes (
  tenant_id uuid not null references public.tenants(id),
  url text not null check (length(url) <= 2000 and url ~ '^https://'),
  shape text check (shape in ('photo', 'icon')),
  reason text not null default '' check (reason ~ '^[a-z_]{0,40}$'),
  width integer check (width between 1 and 20000),
  height integer check (height between 1 and 20000),
  measured_by text not null check (measured_by in ('server', 'browser')),
  measured_at timestamptz not null default now(),
  primary key (tenant_id, url)
);
alter table public.popup_photo_shapes enable row level security;
revoke all on public.popup_photo_shapes from public, anon, authenticated;
grant select on public.popup_photo_shapes to authenticated;
revoke insert, update, delete, truncate, references, trigger on public.popup_photo_shapes from service_role;
grant select on public.popup_photo_shapes to service_role;
create policy member_reads on public.popup_photo_shapes for select to authenticated
  using ((select private.is_active_member(tenant_id)));

-- Stores answers (at most 20). A browser's answer is never overwritten by
-- the server's; a browser's answer replaces any.
create function private.store_photo_shapes(t uuid, shapes jsonb, who text) returns integer
language plpgsql security definer set search_path = '' as $$
declare s jsonb; n integer := 0; w integer; h integer;
begin
  if jsonb_typeof(shapes) <> 'array' or jsonb_array_length(shapes) > 20 then
    raise exception 'Invalid photo shapes' using errcode = '22023';
  end if;
  for s in select value from jsonb_array_elements(shapes) loop
    if jsonb_typeof(s->'url') <> 'string' or length(s->>'url') > 2000 or s->>'url' !~ '^https://'
      or coalesce(s->>'shape', 'photo') not in ('photo', 'icon')
      or coalesce(s->>'reason', '') !~ '^[a-z_]{0,40}$' then
      raise exception 'Invalid photo shape' using errcode = '22023';
    end if;
    w := case when jsonb_typeof(s->'width') = 'number' and (s->>'width')::numeric between 1 and 20000
      then (s->>'width')::numeric::integer end;
    h := case when jsonb_typeof(s->'height') = 'number' and (s->>'height')::numeric between 1 and 20000
      then (s->>'height')::numeric::integer end;
    insert into public.popup_photo_shapes as p (tenant_id, url, shape, reason, width, height, measured_by)
    values (t, s->>'url', nullif(s->>'shape', ''), coalesce(s->>'reason', ''), w, h, who)
    on conflict (tenant_id, url) do update set shape = excluded.shape, reason = excluded.reason,
      width = coalesce(excluded.width, p.width), height = coalesce(excluded.height, p.height),
      measured_by = excluded.measured_by, measured_at = now()
    where who = 'browser' or p.measured_by = 'server';
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function private.store_photo_shapes(uuid, jsonb, text) from public, anon, authenticated, service_role;

create function public.record_photo_shapes(t uuid, shapes jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_service();
  if not exists (select 1 from public.tenants w where w.id = t and w.status = 'active') then return 0; end if;
  return private.store_photo_shapes(t, shapes, 'server');
end $$;

create function public.report_photo_shapes(t uuid, shapes jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_popup_editor(t);
  return private.store_photo_shapes(t, shapes, 'browser');
end $$;

revoke all on function public.record_photo_shapes(uuid, jsonb), public.report_photo_shapes(uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.record_photo_shapes(uuid, jsonb) to service_role;
grant execute on function public.report_photo_shapes(uuid, jsonb) to authenticated;
