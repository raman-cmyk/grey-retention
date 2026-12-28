-- SEQ-CARDS (owner request, 28 Dec 2026): super admins edit how the campaign
-- sequence cards look (name, color, sample emails, text bubble, hidden) and
-- which four stand first on Campaigns. The sequences themselves stay in the
-- app; a card not changed here shows its original. The same cards show in
-- every store, so every active person may read them and only the commands
-- below write.
--
-- The number is chosen at merge time (D24).

create table public.sequence_cards (
  playbook text primary key check (playbook ~ '^[a-z0-9-]{2,60}$'),
  -- Null after "Back to the original": the row stays, so a version number is
  -- never used twice and an old window cannot save over a newer card.
  card jsonb check (jsonb_typeof(card) = 'object' and pg_column_size(card) <= 8000),
  revision integer not null default 1 check (revision > 0),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
create index sequence_cards_updated_by on public.sequence_cards (updated_by);

create table public.sequence_card_order (
  id boolean primary key default true check (id),
  first text[] not null check (cardinality(first) = 4),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
create index sequence_card_order_updated_by on public.sequence_card_order (updated_by);

alter table public.sequence_cards enable row level security;
alter table public.sequence_card_order enable row level security;
create policy sequence_cards_read on public.sequence_cards for select to authenticated
  using ((select private.is_profile_active()));
create policy sequence_card_order_read on public.sequence_card_order for select to authenticated
  using ((select private.is_profile_active()));
revoke all on public.sequence_cards, public.sequence_card_order from public, anon, authenticated, service_role;
-- Who changed a card stays in the admin log, not in every store's session.
grant select (playbook, card, revision) on public.sequence_cards to authenticated;
grant select (id, first) on public.sequence_card_order to authenticated;

-- Uploaded card pictures: written by the server only, each under its own
-- random name, and served by the app to anyone who has its address (every
-- store shows the same picture; nothing of a store is in it).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('sequence-card-pictures', 'sequence-card-pictures', false, 2000000, array['image/webp'])
  on conflict (id) do nothing;

-- Saves one card. `expected` is the version the admin opened (0: the original).
create or replace function public.admin_save_sequence_card(playbook text, card jsonb, expected integer)
returns integer language plpgsql security definer set search_path = '' as $$
declare saved integer;
begin
  perform private.require_admin(true);
  if playbook is null or expected is null or card is null or jsonb_typeof(card) <> 'object' then
    raise exception 'Invalid sequence card' using errcode = '23514';
  end if;
  if expected = 0 then
    insert into public.sequence_cards (playbook, card, updated_by)
      values (admin_save_sequence_card.playbook, admin_save_sequence_card.card, auth.uid())
      on conflict on constraint sequence_cards_pkey do nothing
      returning revision into saved;
  else
    update public.sequence_cards c set card = admin_save_sequence_card.card, revision = c.revision + 1,
        updated_by = auth.uid(), updated_at = now()
      where c.playbook = admin_save_sequence_card.playbook and c.revision = expected
      returning c.revision into saved;
  end if;
  if saved is null then
    raise exception 'Sequence card changed' using errcode = 'PT409';
  end if;
  perform private.admin_log('sequence_card_saved', null, playbook,
    jsonb_build_object('name', card->>'name', 'hidden', card->'hidden'));
  return saved;
end $$;

-- Puts one card back to its original.
create or replace function public.admin_reset_sequence_card(playbook text, expected integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin(true);
  update public.sequence_cards c set card = null, revision = c.revision + 1, updated_by = auth.uid(), updated_at = now()
    where c.playbook = admin_reset_sequence_card.playbook and c.revision = expected and c.card is not null;
  if not found then
    raise exception 'Sequence card changed' using errcode = 'PT409';
  end if;
  perform private.admin_log('sequence_card_reset', null, playbook);
end $$;

-- The four cards Campaigns shows first, in order.
create or replace function public.admin_set_first_sequence_cards(playbooks text[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin(true);
  if playbooks is null or cardinality(playbooks) <> 4
     or (select count(distinct p) from unnest(playbooks) p where p ~ '^[a-z0-9-]{2,60}$') <> 4 then
    raise exception 'Choose four different sequences' using errcode = '23514';
  end if;
  insert into public.sequence_card_order (id, first, updated_by) values (true, playbooks, auth.uid())
    on conflict (id) do update set first = excluded.first, updated_by = excluded.updated_by, updated_at = now();
  perform private.admin_log('sequence_cards_ordered', null, 'sequence cards', jsonb_build_object('first', to_jsonb(playbooks)));
end $$;

do $$ declare f text; begin
  foreach f in array array['public.admin_save_sequence_card(text,jsonb,integer)',
    'public.admin_reset_sequence_card(text,integer)', 'public.admin_set_first_sequence_cards(text[])'] loop
    execute 'revoke all on function ' || f || ' from public, anon, service_role';
    execute 'grant execute on function ' || f || ' to authenticated';
  end loop;
end $$;
