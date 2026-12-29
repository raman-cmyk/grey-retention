-- UI-BRAND-11: the owner hides a photo GROS found on his website, so no
-- email or popup uses it. Kept by the photo's key (the same picture at
-- another size is one photo), so a new read of the website does not
-- bring it back.
create table public.brand_hidden_photos (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  photo_key text not null check (char_length(photo_key) between 3 and 2000),
  url text not null check (char_length(url) between 8 and 2000 and url ~ '^https://'),
  hidden_by uuid not null,
  hidden_at timestamptz not null default now(),
  primary key (tenant_id, photo_key)
);
alter table public.brand_hidden_photos enable row level security;
create policy member_read on public.brand_hidden_photos for select to authenticated
  using (private.is_active_member(tenant_id));
revoke all on public.brand_hidden_photos from public, anon, authenticated;
grant select on public.brand_hidden_photos to authenticated;
do $$ begin
  if current_setting('server_version_num')::integer >= 170000 then
    revoke maintain on public.brand_hidden_photos from authenticated;
  end if;
end $$;

-- The owner hides one photo, or shows it again. At most 500 hidden.
create function public.set_photo_hidden(t uuid, key text, photo_url text, hide boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_member(t, true);
  if hide is null or key is null or char_length(key) not between 3 and 2000 then
    raise exception 'Invalid photo' using errcode = '23514';
  end if;
  perform 1 from public.tenants where id = t for update;
  if not hide then
    delete from public.brand_hidden_photos where tenant_id = t and photo_key = key;
    return;
  end if;
  if photo_url is null or photo_url !~ '^https://' or char_length(photo_url) > 2000 then
    raise exception 'Invalid photo' using errcode = '23514';
  end if;
  if (select count(*) from public.brand_hidden_photos where tenant_id = t and photo_key <> key) >= 500 then
    raise exception 'Too many hidden photos' using errcode = '23514';
  end if;
  insert into public.brand_hidden_photos(tenant_id, photo_key, url, hidden_by)
    values (t, key, photo_url, auth.uid())
    on conflict (tenant_id, photo_key) do nothing;
end $$;
revoke all on function public.set_photo_hidden(uuid, text, text, boolean) from public, anon, service_role;
grant execute on function public.set_photo_hidden(uuid, text, text, boolean) to authenticated;
