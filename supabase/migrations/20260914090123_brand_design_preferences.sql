-- BDI-003 (brand data intake, part 3; PROJECT_TODOS 7 Dec 2026): design
-- preferences. The owner says how his emails should look where the
-- website and his design tokens cannot tell: whether they lead with
-- pictures or words, whether photos run edge to edge or with space around
-- them, and whether GROS may plan plain text emails. Spacing, corners and
-- buttons stay in the Brand book's design tokens (PICK-006); designs he
-- likes stay in "Add your own email" (DES-ENGINE-003).
--
-- * One row per workspace; no row means "Let GROS choose" for all three.
-- * Each save names the revision its page showed (0 before the first): a
--   save from an older page is refused (PT409), never silently undoing a
--   newer one, as `set_max_discount` does.
-- * Members read their own workspace's; the owner and admins change it
--   through `set_design_preferences` (tenant first); staff only read.
--   No direct writes.
-- * The number is chosen at merge time (D24).

create table public.brand_design_preferences (
  tenant_id uuid primary key references public.tenants(id),
  -- What leads: big photos and few words, a mix, or words with small photos.
  style text not null default 'auto' check (style in ('auto', 'pictures', 'balanced', 'words')),
  -- The main photo edge to edge, or with space and rounded corners around it.
  photos text not null default 'auto' check (photos in ('auto', 'full', 'framed')),
  -- Whether the planner may plan plain text emails (one in three at most, D26).
  text_emails text not null default 'auto' check (text_emails in ('auto', 'never')),
  revision integer not null default 1 check (revision >= 1),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.brand_design_preferences enable row level security;
create policy member_read on public.brand_design_preferences for select to authenticated
  using (private.is_active_member(tenant_id));
revoke all on public.brand_design_preferences from public, anon, authenticated;
grant select on public.brand_design_preferences to authenticated;
revoke insert, update, delete, truncate, references, trigger on public.brand_design_preferences from service_role;
do $$ begin
  if current_setting('server_version_num')::integer >= 170000 then
    execute 'revoke maintain on public.brand_design_preferences from public, anon, authenticated, service_role';
  end if;
end $$;

-- Saves all three (owner or admin; the workspace is locked first, as
-- `private.require_offer_editor` does for the owner's other limits) and
-- returns the new revision.
create or replace function public.set_design_preferences(
  t uuid, expected_revision integer, style text, photos text, text_emails text)
returns integer language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare cur integer; rev integer;
begin
  perform private.require_offer_editor(t);
  select x.revision into cur from public.brand_design_preferences x where x.tenant_id = t for update;
  if coalesce(cur, 0) <> coalesce(expected_revision, -1) then
    raise exception 'Design preferences changed' using errcode = 'PT409', hint = 'preferences_changed';
  end if;
  if style is null or style not in ('auto', 'pictures', 'balanced', 'words')
    or photos is null or photos not in ('auto', 'full', 'framed')
    or text_emails is null or text_emails not in ('auto', 'never') then
    raise exception 'Invalid design preference' using errcode = '23514', hint = 'invalid_preference';
  end if;
  insert into public.brand_design_preferences as x (tenant_id, style, photos, text_emails, updated_by)
    values (t, style, photos, text_emails, auth.uid())
    on conflict (tenant_id) do update
      set style = excluded.style, photos = excluded.photos, text_emails = excluded.text_emails,
          revision = x.revision + 1, updated_by = excluded.updated_by, updated_at = now()
    returning x.revision into rev;
  return rev;
end $$;

revoke all on function public.set_design_preferences(uuid, integer, text, text, text) from public, anon, service_role;
grant execute on function public.set_design_preferences(uuid, integer, text, text, text) to authenticated;
