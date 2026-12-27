-- ANGLE-002: which approved angle each new email got, so the next email
-- never repeats it and the mix stays near 50% main, 30% supporting and
-- 20% test.
--
-- One row per email GROS prepares while the brand has an approved angle. No
-- angle on a row means that email has none: it still stands between its
-- neighbours. Nothing here approves an angle, changes a campaign or reads or
-- writes Klaviyo. Additive only.

create table public.brand_angle_uses (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  -- The design job or the message of a campaign setup.
  use_key text not null check (use_key ~ '^(design:[0-9a-f-]{36}|setup:[0-9a-f-]{36}:[0-9]{1,2})$'),
  angle_id uuid,
  -- Null: the email has no send date yet.
  send_at timestamptz,
  -- The order of the decisions: a decision made on older ones is refused.
  seq bigint not null check (seq > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, use_key),
  constraint brand_angle_uses_seq unique (tenant_id, seq),
  constraint brand_angle_uses_angle foreign key (tenant_id, angle_id)
    references public.brand_angles(tenant_id, id) on delete set null (angle_id)
);
create index brand_angle_uses_time on public.brand_angle_uses (tenant_id, send_at desc);
create index brand_angle_uses_angle on public.brand_angle_uses (tenant_id, angle_id) where angle_id is not null;
alter table public.brand_angle_uses enable row level security;
create policy brand_angle_uses_read on public.brand_angle_uses for select to authenticated
  using (private.is_active_member(tenant_id));
revoke all on public.brand_angle_uses from public, anon, authenticated, service_role;
grant select on public.brand_angle_uses to authenticated, service_role;

-- Saves the choice for one email. "expected" is the last decision the choice
-- was made on: when another email was decided since, or the angle is no
-- longer approved, the choice is refused (PT409) and made again. The same
-- email decided again replaces its own row.
create function public.use_brand_angle(t uuid, p_key text, p_angle uuid, p_send_at timestamptz, expected bigint)
returns bigint language plpgsql security definer set search_path = '' as $$
declare latest bigint;
begin
  perform private.require_service();
  if p_key is null or expected is null then
    raise exception 'Invalid angle use' using errcode = '23514';
  end if;
  perform 1 from public.tenants where id = t for no key update;
  if not found then raise exception 'Workspace unavailable' using errcode = '42501'; end if;
  select coalesce(max(u.seq), 0) into latest from public.brand_angle_uses u where u.tenant_id = t;
  if latest <> expected then
    raise exception 'Another email was decided' using errcode = 'PT409';
  end if;
  if p_angle is not null then
    -- Held until this is saved: an angle refused meanwhile is never used.
    perform 1 from public.brand_angles a
      where a.tenant_id = t and a.id = p_angle and a.state = 'approved' for share;
    if not found then raise exception 'The angle is not approved' using errcode = 'PT409'; end if;
  end if;
  insert into public.brand_angle_uses as u (tenant_id, use_key, angle_id, send_at, seq)
    values (t, p_key, p_angle, p_send_at, latest + 1)
    on conflict (tenant_id, use_key) do update
      set angle_id = excluded.angle_id, send_at = excluded.send_at, seq = excluded.seq, updated_at = now();
  return latest + 1;
end $$;
revoke all on function public.use_brand_angle(uuid, text, uuid, timestamptz, bigint) from public, anon, authenticated;
grant execute on function public.use_brand_angle(uuid, text, uuid, timestamptz, bigint) to service_role;
