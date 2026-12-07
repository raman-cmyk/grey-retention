-- BDI-004 (brand data intake, part 4a; PROJECT_TODOS 7 Dec 2026): the
-- brand guidelines file. The owner uploads the PDF his designer made (logo
-- rules, colors, fonts, voice); reading it into the Brand book is the next
-- part (BDI-004b), so here it is only kept, listed and removed.
--
-- * A private bucket that takes PDFs only, up to 4 MB (the app's own
--   request limit is 4.5 MB). Only the server reaches it, with the service
--   key: no storage policy lets a signed-in member read or write objects.
-- * One row per file: its name, its SHA-256, its size and its pages (up
--   to 20, what the AI reads in one go). The same file twice in one
--   workspace is refused (PT409), and at most 3 files are kept (PT409).
-- * The app uploads the bytes first, then registers them here; the path
--   is decided by this command (`<workspace>/<file id>.pdf`), never taken
--   from the request, and the command refuses a file whose bytes are not
--   in the bucket (PT409). Removing a file deletes the row and returns the path
--   so the app removes the bytes.
-- * Members read their own workspace's list; the owner and admins add and
--   remove files through the two commands (tenant first); staff only read.
--   No direct writes. The worker reads the list (BDI-004b).
-- * The number is chosen at merge time (D24).

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('brand-guidelines', 'brand-guidelines', false, 4194304, array['application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create table public.brand_guideline_files (
  id uuid primary key,
  tenant_id uuid not null references public.tenants(id),
  name text not null check (char_length(name) between 1 and 200),
  path text not null unique,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  bytes integer not null check (bytes between 1 and 4194304),
  pages integer not null check (pages between 1 and 20),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (tenant_id, sha256)
);
create index brand_guideline_files_tenant on public.brand_guideline_files (tenant_id, created_at desc);

alter table public.brand_guideline_files enable row level security;
create policy member_read on public.brand_guideline_files for select to authenticated
  using (private.is_active_member(tenant_id));
revoke all on public.brand_guideline_files from public, anon, authenticated;
grant select on public.brand_guideline_files to authenticated;
revoke insert, update, delete, truncate, references, trigger on public.brand_guideline_files from service_role;
do $$ begin
  if current_setting('server_version_num')::integer >= 170000 then
    execute 'revoke maintain on public.brand_guideline_files from public, anon, authenticated, service_role';
  end if;
end $$;

-- Registers one uploaded file (owner or admin; the workspace is locked
-- first). Returns the path the bytes were uploaded to.
create or replace function public.add_guideline_file(
  t uuid, file uuid, name text, sha256 text, bytes integer, pages integer)
returns text language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare p text;
begin
  perform private.require_offer_editor(t);
  if file is null or name is null or char_length(btrim(name)) not between 1 and 200
    or sha256 is null or sha256 !~ '^[0-9a-f]{64}$'
    or bytes is null or bytes not between 1 and 4194304
    or pages is null or pages not between 1 and 20 then
    raise exception 'Invalid file' using errcode = '23514', hint = 'invalid_file';
  end if;
  if exists (select 1 from public.brand_guideline_files g where g.tenant_id = t and g.sha256 = sha256) then
    raise exception 'Same file' using errcode = 'PT409', hint = 'same_file';
  end if;
  if (select count(*) from public.brand_guideline_files g where g.tenant_id = t) >= 3 then
    raise exception 'Too many files' using errcode = 'PT409', hint = 'too_many_files';
  end if;
  p := t::text || '/' || file::text || '.pdf';
  -- The bytes must already be in the bucket: a row never names a missing file.
  if not exists (select 1 from storage.objects o where o.bucket_id = 'brand-guidelines' and o.name = p) then
    raise exception 'Stored file missing' using errcode = 'PT409', hint = 'file_missing';
  end if;
  begin
    insert into public.brand_guideline_files (id, tenant_id, name, path, sha256, bytes, pages, created_by)
      values (file, t, btrim(name), p, sha256, bytes, pages, auth.uid());
  exception when unique_violation then
    raise exception 'Same file' using errcode = 'PT409', hint = 'same_file';
  end;
  return p;
end $$;

-- Removes one file (an unknown or already removed id is refused). Returns
-- the path, for the app to remove the bytes.
create or replace function public.remove_guideline_file(file uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare t uuid; p text;
begin
  select g.tenant_id into t from public.brand_guideline_files g where g.id = file;
  if t is null then raise exception 'Access denied' using errcode = '42501'; end if;
  perform private.require_offer_editor(t);
  -- Another remove may have won while this one waited for the lock.
  delete from public.brand_guideline_files g where g.id = file and g.tenant_id = t returning g.path into p;
  if p is null then raise exception 'Access denied' using errcode = '42501'; end if;
  return p;
end $$;

revoke all on function public.add_guideline_file(uuid, uuid, text, text, integer, integer),
  public.remove_guideline_file(uuid)
  from public, anon, service_role;
grant execute on function public.add_guideline_file(uuid, uuid, text, text, integer, integer),
  public.remove_guideline_file(uuid)
  to authenticated;
