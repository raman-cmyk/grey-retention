-- PACK-001. Design packs made in the GROS admin: a named set of up to 15
-- emails from the email library that a store owner looks through and picks
-- for the brand. Flows built after that are laid out from the pack's own
-- emails. Nothing here writes to Klaviyo.
create table public.design_packs (
  id uuid primary key default gen_random_uuid(),
  name text not null check (name=btrim(name) and length(name) between 1 and 60),
  note text not null default '' check (length(note)<=140),
  published boolean not null default false,
  -- When owners could first see it. From then on its emails stay readable
  -- for flows already built from them, also after it is hidden again.
  published_at timestamptz,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (not published or published_at is not null)
);
create unique index design_packs_name on public.design_packs (lower(name));
create table public.design_pack_emails (
  pack_id uuid not null references public.design_packs(id) on delete cascade,
  email_id uuid not null references public.admin_email_catalog(id),
  position smallint not null check (position>=0),
  added_at timestamptz not null default now(),
  removed_at timestamptz,
  primary key (pack_id,email_id)
);
create index design_pack_emails_email on public.design_pack_emails(email_id);
alter table public.design_packs enable row level security;
alter table public.design_pack_emails enable row level security;
revoke all on public.design_packs,public.design_pack_emails from public,anon,authenticated,service_role;
grant select on public.design_packs,public.design_pack_emails to service_role;

alter table public.journey_settings add column design_pack_id uuid references public.design_packs(id);
alter table public.journey_settings add constraint journey_settings_one_pack
  check (design_pack is null or design_pack_id is null);

-- The admin's commands. The application checks the super admin first, as for
-- the email library itself.
create function public.save_design_pack(actor uuid,pack uuid,pack_name text,pack_note text)
returns uuid language plpgsql security definer set search_path='' as $$
declare saved uuid;
begin
  perform private.require_service();
  if actor is null then raise exception 'Invalid design pack' using errcode='22023'; end if;
  if pack is null then
    insert into public.design_packs(name,note,created_by)
    values(btrim(pack_name),btrim(coalesce(pack_note,'')),actor) returning id into saved;
  else
    update public.design_packs set name=btrim(pack_name),note=btrim(coalesce(pack_note,'')),updated_at=now()
    where id=pack returning id into saved;
    if saved is null then raise exception 'Design pack missing' using errcode='PT409'; end if;
  end if;
  return saved;
end $$;

-- Adding an email twice changes nothing. The pack is locked first, so two
-- uploads at once never pass the limit.
create function public.add_design_pack_email(pack uuid,email uuid)
returns void language plpgsql security definer set search_path='' as $$
declare n integer; last integer;
begin
  perform private.require_service();
  perform 1 from public.design_packs where id=pack for update;
  if not found then raise exception 'Design pack missing' using errcode='PT409'; end if;
  if exists(select 1 from public.design_pack_emails where pack_id=pack and email_id=email and removed_at is null) then return; end if;
  if not exists(select 1 from public.admin_email_catalog c where c.id=email and c.deleted_at is null and c.kind in ('upload','figma_frame')) then
    raise exception 'Email missing' using errcode='PT409';
  end if;
  -- An email deleted from the library is not counted, but keeps its position:
  -- Undo in the library puts it back there (even as a sixteenth).
  select count(*) filter (where e.removed_at is null and c.deleted_at is null),coalesce(max(e.position),-1) into n,last
  from public.design_pack_emails e join public.admin_email_catalog c on c.id=e.email_id
  where e.pack_id=pack;
  if n>=15 then raise exception 'A design pack has at most 15 emails' using errcode='23514'; end if;
  insert into public.design_pack_emails(pack_id,email_id,position) values(pack,email,last+1)
  on conflict (pack_id,email_id) do update set position=excluded.position,removed_at=null,added_at=now();
  update public.design_packs set updated_at=now() where id=pack;
end $$;

create function public.remove_design_pack_email(pack uuid,email uuid)
returns void language plpgsql security definer set search_path='' as $$
declare seen boolean;
begin
  perform private.require_service();
  select published_at is not null into seen from public.design_packs where id=pack for update;
  if not found then raise exception 'Design pack missing' using errcode='PT409'; end if;
  if seen then
    update public.design_pack_emails set removed_at=now() where pack_id=pack and email_id=email and removed_at is null;
  else
    delete from public.design_pack_emails where pack_id=pack and email_id=email;
  end if;
  update public.design_packs set updated_at=now() where id=pack;
end $$;

-- One place earlier: the first email is the pack's cover.
create function public.move_design_pack_email(pack uuid,email uuid)
returns void language plpgsql security definer set search_path='' as $$
declare mine integer; other uuid; theirs integer;
begin
  perform private.require_service();
  perform 1 from public.design_packs where id=pack for update;
  if not found then raise exception 'Design pack missing' using errcode='PT409'; end if;
  select position into mine from public.design_pack_emails where pack_id=pack and email_id=email and removed_at is null;
  if not found then raise exception 'Email missing' using errcode='PT409'; end if;
  select e.email_id,e.position into other,theirs
  from public.design_pack_emails e join public.admin_email_catalog c on c.id=e.email_id
  where e.pack_id=pack and e.removed_at is null and c.deleted_at is null and e.position<mine
  order by e.position desc limit 1;
  if not found then return; end if;
  update public.design_pack_emails set position=case when email_id=email then theirs else mine end
  where pack_id=pack and email_id in (email,other);
  update public.design_packs set updated_at=now() where id=pack;
end $$;

create function public.publish_design_pack(pack uuid,on_show boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform private.require_service();
  if on_show is null then raise exception 'Invalid design pack' using errcode='22023'; end if;
  perform 1 from public.design_packs where id=pack for update;
  if not found then raise exception 'Design pack missing' using errcode='PT409'; end if;
  if on_show and not exists(
    select 1 from public.design_pack_emails e join public.admin_email_catalog c on c.id=e.email_id
    where e.pack_id=pack and e.removed_at is null and c.deleted_at is null and c.labels is not null) then
    raise exception 'A design pack needs an email that is ready' using errcode='23514';
  end if;
  update public.design_packs set published=on_show,
    published_at=case when on_show then coalesce(published_at,now()) else published_at end,updated_at=now()
  where id=pack;
end $$;

revoke all on function public.save_design_pack(uuid,uuid,text,text),
  public.add_design_pack_email(uuid,uuid),public.remove_design_pack_email(uuid,uuid),
  public.move_design_pack_email(uuid,uuid),public.publish_design_pack(uuid,boolean)
  from public,anon,authenticated,service_role;
grant execute on function public.save_design_pack(uuid,uuid,text,text),
  public.add_design_pack_email(uuid,uuid),public.remove_design_pack_email(uuid,uuid),
  public.move_design_pack_email(uuid,uuid),public.publish_design_pack(uuid,boolean)
  to service_role;

-- The owner's choice of a pack. A store has one look: this one, or one of
-- the simple styles from before (set_journey_design_pack), never both.
create function public.choose_design_pack(t uuid,pack uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform private.require_member(t,true);
  if not exists(select 1 from public.design_packs where id=pack and published) then
    raise exception 'This design pack is not available' using errcode='PT409';
  end if;
  insert into public.journey_settings(tenant_id,design_pack_id,updated_by) values (t,pack,auth.uid())
  on conflict (tenant_id) do update set design_pack_id=excluded.design_pack_id,design_pack=null,updated_at=now(),updated_by=excluded.updated_by;
end $$;
revoke all on function public.choose_design_pack(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.choose_design_pack(uuid,uuid) to authenticated;

create or replace function public.set_journey_design_pack(t uuid,pack text)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform private.require_member(t,true);
  if pack is null or pack not in ('clean','bold','classic','personal','colorful','photo') then
    raise exception 'Unknown design pack' using errcode='22023';
  end if;
  insert into public.journey_settings(tenant_id,design_pack,updated_by) values (t,pack,auth.uid())
  on conflict (tenant_id) do update set design_pack=excluded.design_pack,design_pack_id=null,updated_at=now(),updated_by=excluded.updated_by;
end $$;
