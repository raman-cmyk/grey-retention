-- POP-IMG-102 review: stricter rules for the no-AI photo shapes.
-- * Only a workspace's own library photos (those with a row in
--   `brand_photo_checks`) are stored; any other address is skipped.
-- * The browser (`report_photo_shapes`) must give an answer (photo or icon)
--   and may only fill in what the server could not tell (a missing or
--   unknown answer); it never replaces the server's photo or icon. The
--   server never replaces a browser's answer.
-- * When a photo's check row is dropped (its photo left the library), its
--   shape goes with it.
-- The number is chosen at merge time (D24): it must sort after the newest
-- migration on main.

create or replace function private.store_photo_shapes(t uuid, shapes jsonb, who text) returns integer
language plpgsql security definer set search_path = '' as $$
declare s jsonb; n integer := 0; w integer; h integer; stored integer;
begin
  if who not in ('server', 'browser') then
    raise exception 'Invalid photo shapes' using errcode = '22023';
  end if;
  if jsonb_typeof(shapes) <> 'array' or jsonb_array_length(shapes) > 20 then
    raise exception 'Invalid photo shapes' using errcode = '22023';
  end if;
  for s in select value from jsonb_array_elements(shapes) loop
    if jsonb_typeof(s->'url') <> 'string' or length(s->>'url') > 2000 or s->>'url' !~ '^https://'
      or coalesce(s->>'shape', 'photo') not in ('photo', 'icon')
      or (who = 'browser' and coalesce(s->>'shape', '') not in ('photo', 'icon'))
      or coalesce(s->>'reason', '') !~ '^[a-z_]{0,40}$' then
      raise exception 'Invalid photo shape' using errcode = '22023';
    end if;
    -- Only the workspace's own library photos.
    if not exists (select 1 from public.brand_photo_checks c where c.tenant_id = t and c.url = s->>'url') then
      continue;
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
    where (who = 'server' and p.measured_by = 'server') or (who = 'browser' and p.shape is null);
    get diagnostics stored = row_count;
    n := n + stored;
  end loop;
  return n;
end $$;
revoke all on function private.store_photo_shapes(uuid, jsonb, text) from public, anon, authenticated, service_role;

-- A dropped check row takes its shape with it.
create or replace function private.drop_photo_shape()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.popup_photo_shapes p where p.tenant_id = old.tenant_id and p.url = old.url;
  return old;
end $$;
revoke all on function private.drop_photo_shape() from public, anon, authenticated, service_role;
create trigger drop_photo_shape after delete on public.brand_photo_checks
  for each row execute function private.drop_photo_shape();

-- Shapes left from photos that already left the library.
delete from public.popup_photo_shapes p
  where not exists (select 1 from public.brand_photo_checks c where c.tenant_id = p.tenant_id and c.url = p.url);
