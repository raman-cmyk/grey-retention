-- UI-BRAND-12: four things the owner can do on Brand.
--
-- * brand_tone: three sliders (formality, energy, warmth), each 1 to 5 or
--   not set. They fine tune the brand's writing style; a slider he never
--   touched says nothing.
-- * brand_site_colors: the colors the Site reader found on his website.
--   Nothing uses them before he picks his main color, which saves them
--   through save_brand_colors.
-- * brand_changes: what a part of Brand said before his change, so he can
--   undo it for 30 days. The commands that change Brand keep their names
--   and answers; each now notes the change around the same body.
-- * add_own_angle: an angle in his own words, approved because he wrote it.
--
-- Additive only.

-- 1. Tone sliders ---------------------------------------------------------
create table public.brand_tone (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  formality smallint check (formality between 1 and 5),
  energy smallint check (energy between 1 and 5),
  warmth smallint check (warmth between 1 and 5),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);
alter table public.brand_tone enable row level security;
create policy brand_tone_read on public.brand_tone for select to authenticated
  using (private.is_active_member(tenant_id));
revoke all on public.brand_tone from public, anon, authenticated, service_role;
grant select on public.brand_tone to authenticated, service_role;

-- One slider; without a value it says nothing again.
create function public.set_brand_tone(t uuid, scale text, value smallint default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_member(t, true);
  if scale is null or scale not in ('formality', 'energy', 'warmth')
    or (value is not null and value not between 1 and 5) then
    raise exception 'Unknown tone' using errcode = '23514';
  end if;
  insert into public.brand_tone (tenant_id) values (t) on conflict (tenant_id) do nothing;
  update public.brand_tone b set
      formality = case when scale = 'formality' then value else b.formality end,
      energy = case when scale = 'energy' then value else b.energy end,
      warmth = case when scale = 'warmth' then value else b.warmth end,
      updated_at = now(), updated_by = auth.uid()
    where b.tenant_id = t;
end $$;
revoke all on function public.set_brand_tone(uuid, text, smallint) from public, anon, service_role;
grant execute on function public.set_brand_tone(uuid, text, smallint) to authenticated;

-- 2. Colors on the website ------------------------------------------------
create table public.brand_site_colors (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  run_id uuid not null,
  -- The site the colors were read from.
  domain text not null check (coalesce(domain = private.site_domain(domain), false)),
  -- Most likely main color first, each once.
  colors text[] not null check (
    cardinality(colors) <= 6 and array_position(colors, null) is null
    and array_to_string(colors, ' ') ~ '^(#[0-9a-f]{6}( #[0-9a-f]{6})*)?$'
  ),
  read_at timestamptz not null default now(),
  foreign key (tenant_id, run_id) references public.job_runs(tenant_id, id)
);
alter table public.brand_site_colors enable row level security;
create policy brand_site_colors_read on public.brand_site_colors for select to authenticated
  using (private.is_active_member(tenant_id));
revoke all on public.brand_site_colors from public, anon, authenticated, service_role;
grant select on public.brand_site_colors to authenticated, service_role;

-- As record_site_fonts: the Site reader's job only, under its lease; false
-- when a newer read already kept its own.
create function public.record_site_colors(job uuid, lease uuid, colors text[])
returns boolean language plpgsql security definer set search_path = '' as $$
declare j public.job_runs; d text;
begin
  j := private.onboarding_lease(job, lease);
  if j.kind <> 'brand.read_site' then raise exception 'Not a site reading job' using errcode = '23514'; end if;
  d := private.site_domain(j.input->>'domain');
  if d is null or colors is null then raise exception 'Invalid site reading' using errcode = '23514'; end if;
  if exists (select 1 from public.brand_site_colors b join public.job_runs r on r.tenant_id = b.tenant_id and r.id = b.run_id
      where b.tenant_id = j.tenant_id and r.created_at > j.created_at) then
    return false;
  end if;
  insert into public.brand_site_colors as b (tenant_id, run_id, domain, colors)
    values (j.tenant_id, j.id, d, colors)
    on conflict (tenant_id) do update
      set run_id = excluded.run_id, domain = excluded.domain, colors = excluded.colors, read_at = now();
  return true;
end $$;
revoke all on function public.record_site_colors(uuid, uuid, text[]) from public, anon, authenticated;
grant execute on function public.record_site_colors(uuid, uuid, text[]) to service_role;

-- 3. Undo -----------------------------------------------------------------
-- Read and written only by the commands below.
create table public.brand_changes (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  part text not null check (part in ('section', 'colors', 'fonts', 'logo', 'angle')),
  -- The section, the logo's background or the angle; empty for the rest.
  target text not null default '',
  before jsonb not null,
  after jsonb not null,
  -- Whether the colors before were approved; never part of what is compared.
  kept jsonb,
  made_at timestamptz not null default now(),
  made_by uuid references public.profiles(id) on delete set null,
  undone_at timestamptz
);
create index brand_changes_latest on public.brand_changes (tenant_id, part, target, id desc) where undone_at is null;
alter table public.brand_changes enable row level security;
revoke all on public.brand_changes from public, anon, authenticated, service_role;

-- What one part of Brand says right now; null when it cannot be undone to.
create function private.brand_part_state(t uuid, part text, target text)
returns jsonb language sql stable set search_path = '' as $$
  select case part
    when 'section' then (
      select jsonb_build_object(
          'content', coalesce(s.content, '{}'::jsonb),
          'locked', to_jsonb(coalesce(s.locked, '{}'::text[])),
          'facts', case target
            when 'identity' then jsonb_build_object('brand_name', b.brand_name, 'domain', b.domain, 'positioning', b.positioning)
            when 'tone' then jsonb_build_object('voice', b.voice, 'prohibitions', b.prohibitions) end)
        from public.brand_profiles b
        left join public.brand_profile_sections s on s.tenant_id = b.tenant_id and s.section = target
        where b.tenant_id = t)
    when 'colors' then coalesce((
      select jsonb_build_object('main', k.main_color, 'colors', to_jsonb(k.colors))
        from public.brand_kits k where k.tenant_id = t), '{"main":null,"colors":[]}'::jsonb)
    when 'fonts' then coalesce((
      select jsonb_build_object('heading', f.own_heading, 'body', f.own_body)
        from public.brand_fonts f where f.tenant_id = t), '{"heading":null,"body":null}'::jsonb)
    when 'logo' then coalesce((
      select jsonb_build_object('url', case target when 'light' then l.own_light else l.own_dark end)
        from public.brand_logos l where l.tenant_id = t), '{"url":null}'::jsonb)
    when 'angle' then (
      select jsonb_build_object('state', a.state, 'words', a.words, 'niche', a.niche, 'kind', a.kind)
        from public.brand_angles a where a.tenant_id = t and a.id::text = target)
  end
$$;

create function private.note_brand_change(t uuid, part text, target text, was jsonb, kept jsonb default null)
returns void language plpgsql set search_path = '' as $$
declare now_is jsonb := private.brand_part_state(t, part, target);
begin
  if was is null or now_is is null or was = now_is then return; end if;
  delete from public.brand_changes c where c.tenant_id = t and c.made_at < now() - interval '30 days';
  insert into public.brand_changes (tenant_id, part, target, before, after, kept, made_by)
    values (t, part, target, was, now_is, kept, auth.uid());
end $$;

-- The commands' own bodies, unchanged, out of the browser's reach.
alter function public.save_brand_section(uuid, text, integer, jsonb, text[], jsonb, integer) rename to write_brand_section;
alter function public.write_brand_section(uuid, text, integer, jsonb, text[], jsonb, integer) set schema private;
alter function public.apply_brand_suggestion(uuid, text, integer, jsonb) rename to write_brand_suggestion;
alter function public.write_brand_suggestion(uuid, text, integer, jsonb) set schema private;
alter function public.save_brand_colors(uuid, integer, text[]) rename to write_brand_colors;
alter function public.write_brand_colors(uuid, integer, text[]) set schema private;
alter function public.choose_brand_fonts(uuid, text, text) rename to write_brand_fonts;
alter function public.write_brand_fonts(uuid, text, text) set schema private;
alter function public.set_brand_logo(uuid, text, text) rename to write_brand_logo;
alter function public.write_brand_logo(uuid, text, text) set schema private;
alter function public.decide_brand_angle(uuid, integer, text, text, text, text) rename to write_brand_angle;
alter function public.write_brand_angle(uuid, integer, text, text, text, text) set schema private;
revoke all on function
  private.brand_part_state(uuid, text, text),
  private.note_brand_change(uuid, text, text, jsonb, jsonb),
  private.write_brand_section(uuid, text, integer, jsonb, text[], jsonb, integer),
  private.write_brand_suggestion(uuid, text, integer, jsonb),
  private.write_brand_colors(uuid, integer, text[]),
  private.write_brand_fonts(uuid, text, text),
  private.write_brand_logo(uuid, text, text),
  private.write_brand_angle(uuid, integer, text, text, text, text)
  from public, anon, authenticated, service_role;

create function public.save_brand_section(
  t uuid, section text, expected_revision integer, content jsonb,
  locked text[] default '{}', facts jsonb default null,
  expected_brand_revision integer default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare was jsonb; answer jsonb;
begin
  perform private.require_member(t, true);
  was := private.brand_part_state(t, 'section', section);
  answer := private.write_brand_section(t, section, expected_revision, content, locked, facts, expected_brand_revision);
  perform private.note_brand_change(t, 'section', section, was);
  return answer;
end $$;

create function public.apply_brand_suggestion(
  t uuid, section text, expected_revision integer, suggestion jsonb
) returns integer language plpgsql security definer set search_path = '' as $$
declare was jsonb; answer integer;
begin
  perform private.require_member(t, true);
  was := private.brand_part_state(t, 'section', section);
  answer := private.write_brand_suggestion(t, section, expected_revision, suggestion);
  perform private.note_brand_change(t, 'section', section, was);
  return answer;
end $$;

create function public.save_brand_colors(t uuid, expected_revision integer, colors text[])
returns integer language plpgsql security definer set search_path = '' as $$
declare was jsonb; kept jsonb; answer integer;
begin
  perform private.require_member(t, true);
  was := private.brand_part_state(t, 'colors', '');
  select jsonb_build_object('approved_by', k.approved_by, 'synthetic', k.synthetic) into kept
    from public.brand_kits k where k.tenant_id = t;
  answer := private.write_brand_colors(t, expected_revision, colors);
  perform private.note_brand_change(t, 'colors', '', was, kept);
  return answer;
end $$;

create function public.choose_brand_fonts(t uuid, heading text default null, body text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare was jsonb;
begin
  perform private.require_member(t, true);
  was := private.brand_part_state(t, 'fonts', '');
  perform private.write_brand_fonts(t, heading, body);
  perform private.note_brand_change(t, 'fonts', '', was);
end $$;

create function public.set_brand_logo(t uuid, appearance text, url text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare was jsonb;
begin
  perform private.require_member(t, true);
  was := private.brand_part_state(t, 'logo', appearance);
  perform private.write_brand_logo(t, appearance, url);
  perform private.note_brand_change(t, 'logo', appearance, was);
end $$;

create function public.decide_brand_angle(
  angle uuid, expected_revision integer, decision text,
  new_words text default null, new_niche text default null, new_kind text default null
) returns integer language plpgsql security definer set search_path = '' as $$
declare t uuid; was jsonb; answer integer;
begin
  select a.tenant_id into t from public.brand_angles a where a.id = angle;
  -- The tenant is locked first, and a stranger learns nothing.
  perform private.require_member(t, true);
  was := private.brand_part_state(t, 'angle', angle::text);
  answer := private.write_brand_angle(angle, expected_revision, decision, new_words, new_niche, new_kind);
  perform private.note_brand_change(t, 'angle', angle::text, was);
  return answer;
end $$;

-- The latest change of each part, while it still says what he saved.
create function private.latest_brand_changes(t uuid)
returns setof public.brand_changes language sql stable set search_path = '' as $$
  select c.* from (
    select distinct on (x.part, x.target) x.* from public.brand_changes x
      where x.tenant_id = t and x.undone_at is null and x.made_at > now() - interval '30 days'
      order by x.part, x.target, x.id desc
  ) c where c.after = private.brand_part_state(t, c.part, c.target)
$$;
revoke all on function private.latest_brand_changes(uuid) from public, anon, authenticated, service_role;

create function public.undoable_brand_changes(t uuid)
returns table (id bigint, part text, target text, label text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_active_member(t, array['owner']::public.tenant_role[]) then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  return query select c.id, c.part, c.target,
      case when c.part = 'angle' then c.after->>'words' end
    from private.latest_brand_changes(t) c order by c.id desc;
end $$;

-- Puts one part back to what it said before his latest change. A brand he
-- had approved stays approved: both versions are his own. Answers whether
-- the brand's own facts changed (the Brand book is then written again).
create function public.undo_brand_change(t uuid, change bigint)
returns boolean language plpgsql security definer set search_path = '' as $$
declare c public.brand_changes; b public.brand_profiles; facts jsonb; approved boolean := false; answer jsonb; back text[];
begin
  perform private.require_member(t, true);
  select x.* into c from private.latest_brand_changes(t) x where x.id = change;
  if not found then raise exception 'This changed again' using errcode = 'PT409'; end if;
  if c.part = 'section' then
    select * into b from public.brand_profiles where tenant_id = t for update;
    approved := b.approved_revision is not distinct from b.revision;
    facts := case when jsonb_typeof(c.before->'facts') = 'object' then c.before->'facts' end;
    answer := private.write_brand_section(t, c.target,
      coalesce((select s.revision from public.brand_profile_sections s where s.tenant_id = t and s.section = c.target), 0),
      c.before->'content', array(select jsonb_array_elements_text(c.before->'locked')),
      facts, case when facts is not null then b.revision end);
    if approved and (answer->>'brand_changed')::boolean then
      perform public.approve_brand(t, b.revision + 1);
    end if;
  elsif c.part = 'colors' then
    back := array(select x.v from jsonb_array_elements_text(c.before->'colors') with ordinality x(v, n) order by x.n);
    -- Not through save_brand_colors: a list nobody confirmed has no main color.
    update public.brand_kits k set colors = back, main_color = c.before->>'main',
        -- Colors he had not approved come back waiting for his yes.
        approved_by = (select p.id from public.profiles p where p.id::text = c.kept->>'approved_by'),
        synthetic = coalesce((c.kept->>'synthetic')::boolean, false), revision = k.revision + 1, updated_at = now()
      where k.tenant_id = t;
  elsif c.part = 'fonts' then
    perform private.write_brand_fonts(t, c.before->>'heading', c.before->>'body');
  elsif c.part = 'logo' then
    perform private.write_brand_logo(t, c.target, c.before->>'url');
  else
    if c.before->>'state' = 'approved' and c.after->>'state' <> 'approved' and (
      select count(*) from public.brand_angles a where a.tenant_id = t and a.state = 'approved'
    ) >= 6 then
      raise exception 'Six angles are approved' using errcode = 'PT409', detail = 'angle_limit';
    end if;
    update public.brand_angles a set state = c.before->>'state', words = c.before->>'words',
        niche = c.before->>'niche', kind = c.before->>'kind',
        decided_at = case when c.before->>'state' <> 'suggested' then now() end,
        decided_by = case when c.before->>'state' <> 'suggested' then auth.uid() end,
        revision = a.revision + 1, updated_at = now()
      where a.tenant_id = t and a.id::text = c.target;
  end if;
  update public.brand_changes x set undone_at = now() where x.id = c.id;
  return coalesce((answer->>'brand_changed')::boolean, false);
end $$;

-- 4. An angle in his own words ---------------------------------------------
alter table public.brand_angles drop constraint brand_angles_found_in_check;
alter table public.brand_angles add constraint brand_angles_found_in_check
  check (found_in in ('emails', 'ads', 'owner'));

create function public.add_own_angle(t uuid, own_words text, own_niche text default null, own_kind text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare k text := private.angle_key(own_words); a public.brand_angles; was jsonb; made uuid;
begin
  perform private.require_member(t, true);
  if length(k) not between 3 and 140 then raise exception 'Check the angle' using errcode = '23514'; end if;
  -- The same reason under its first or its edited words, refused ones too.
  select x.* into a from public.brand_angles x
    where x.tenant_id = t and (x.found_key = k or private.angle_key(x.words) = k)
    order by (x.state = 'approved') desc, (x.found_key = k) desc, x.created_at, x.id limit 1 for update;
  if a.state = 'approved' then
    raise exception 'Already approved' using errcode = 'PT409', detail = 'angle_known';
  end if;
  if (select count(*) from public.brand_angles x where x.tenant_id = t and x.state = 'approved') >= 6 then
    raise exception 'Six angles are approved' using errcode = 'PT409', detail = 'angle_limit';
  end if;
  if a.id is not null then
    was := private.brand_part_state(t, 'angle', a.id::text);
    update public.brand_angles x set state = 'approved', words = btrim(own_words), niche = nullif(btrim(own_niche), ''),
        kind = coalesce(own_kind, x.kind), decided_at = now(), decided_by = auth.uid(),
        revision = x.revision + 1, updated_at = now()
      where x.id = a.id;
    perform private.note_brand_change(t, 'angle', a.id::text, was);
    return a.id;
  end if;
  insert into public.brand_angles (tenant_id, found_key, words, niche, kind, found_in, state, decided_at, decided_by)
    values (t, k, btrim(own_words), nullif(btrim(own_niche), ''), coalesce(own_kind, 'other'), 'owner', 'approved', now(), auth.uid())
    returning id into made;
  -- Undone, it is one he said no to: it never comes back by itself.
  was := private.brand_part_state(t, 'angle', made::text);
  insert into public.brand_changes (tenant_id, part, target, before, after, made_by)
    values (t, 'angle', made::text, was || '{"state":"rejected"}', was, auth.uid());
  return made;
end $$;

revoke all on function
  public.save_brand_section(uuid, text, integer, jsonb, text[], jsonb, integer),
  public.apply_brand_suggestion(uuid, text, integer, jsonb),
  public.save_brand_colors(uuid, integer, text[]),
  public.choose_brand_fonts(uuid, text, text),
  public.set_brand_logo(uuid, text, text),
  public.decide_brand_angle(uuid, integer, text, text, text, text),
  public.undoable_brand_changes(uuid),
  public.undo_brand_change(uuid, bigint),
  public.add_own_angle(uuid, text, text, text)
  from public, anon, service_role;
grant execute on function
  public.save_brand_section(uuid, text, integer, jsonb, text[], jsonb, integer),
  public.apply_brand_suggestion(uuid, text, integer, jsonb),
  public.save_brand_colors(uuid, integer, text[]),
  public.choose_brand_fonts(uuid, text, text),
  public.set_brand_logo(uuid, text, text),
  public.decide_brand_angle(uuid, integer, text, text, text, text),
  public.undoable_brand_changes(uuid),
  public.undo_brand_change(uuid, bigint),
  public.add_own_angle(uuid, text, text, text)
  to authenticated;
