-- AUTO-PROMPT-001 (owner request, 30 Dec 2026): the Autopilot prompter. Super
-- admins write what Autopilot is told for each industry and for each campaign
-- strategy. GROS's own words stay in the app; one not changed here uses its
-- original. Stores never read these: only the admin team and GROS's own
-- server do.
--
-- The number is chosen at merge time (D24).

create table public.autopilot_prompts (
  -- GROS's own: "industry-skincare", "strategy-story". An admin's: "own-...".
  key text primary key check (key ~ '^[a-z0-9_-]{2,60}$'),
  -- Null: back to the original, or deleted when it is an admin's own. The row
  -- stays, so a key and a version number are never used twice.
  card jsonb check (jsonb_typeof(card)='object' and octet_length(card::text)<=20000),
  revision integer not null default 1 check (revision>0),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
create index autopilot_prompts_updated_by on public.autopilot_prompts (updated_by);

-- Every saved text stays, so an older one can be put back and what an older
-- plan was told can be looked up.
create table public.autopilot_prompt_versions (
  key text not null references public.autopilot_prompts(key),
  revision integer not null check (revision>0),
  card jsonb not null,
  saved_by uuid references public.profiles(id) on delete set null,
  saved_at timestamptz not null default now(),
  primary key (key, revision)
);
create index autopilot_prompt_versions_saved_by on public.autopilot_prompt_versions (saved_by);

alter table public.autopilot_prompts enable row level security;
alter table public.autopilot_prompt_versions enable row level security;
create policy autopilot_prompts_read on public.autopilot_prompts for select to authenticated
  using ((select private.is_operator()));
create policy autopilot_prompt_versions_read on public.autopilot_prompt_versions for select to authenticated
  using ((select private.is_operator()));
revoke all on public.autopilot_prompts, public.autopilot_prompt_versions from public, anon, authenticated, service_role;
grant select (key, revision, card, saved_at) on public.autopilot_prompt_versions to authenticated;
grant select (key, card, revision) on public.autopilot_prompts to authenticated, service_role;

-- Saves one prompt. `expected` is the version the admin opened (0: new, or
-- the original).
create function public.admin_save_autopilot_prompt(prompt text, card jsonb, expected integer)
returns integer language plpgsql security definer set search_path = '' as $$
declare saved integer;
begin
  perform private.require_admin(true);
  if prompt is null or expected is null or card is null or jsonb_typeof(card) <> 'object'
     or coalesce(card->>'kind','') not in ('industry','strategy')
     or char_length(coalesce(card->>'name','')) not between 1 and 60
     or char_length(coalesce(card->>'text','')) not between 1 and 3000 then
    raise exception 'Invalid Autopilot prompt' using errcode = '23514';
  end if;
  if expected = 0 then
    insert into public.autopilot_prompts (key, card, updated_by)
      values (prompt, admin_save_autopilot_prompt.card, auth.uid())
      on conflict on constraint autopilot_prompts_pkey do nothing
      returning revision into saved;
  else
    update public.autopilot_prompts p set card = admin_save_autopilot_prompt.card, revision = p.revision + 1,
        updated_by = auth.uid(), updated_at = now()
      where p.key = prompt and p.revision = expected
        -- A deleted one does not come back from an old window.
        and (p.card is not null or p.key not like 'own-%')
      returning p.revision into saved;
  end if;
  if saved is null then
    raise exception 'Autopilot prompt changed' using errcode = 'PT409';
  end if;
  insert into public.autopilot_prompt_versions (key, revision, card, saved_by)
    values (prompt, saved, admin_save_autopilot_prompt.card, auth.uid());
  perform private.admin_log('autopilot_prompt_saved', null, prompt,
    jsonb_build_object('name', card->>'name', 'kind', card->>'kind', 'off', card->'off',
      'new', expected = 0 and prompt like 'own-%'));
  return saved;
end $$;

-- Puts one of GROS's own back to its original, or deletes an admin's own.
create function public.admin_reset_autopilot_prompt(prompt text, expected integer)
returns void language plpgsql security definer set search_path = '' as $$
declare was jsonb;
begin
  perform private.require_admin(true);
  select p.card into was from public.autopilot_prompts p where p.key = prompt for update;
  update public.autopilot_prompts p set card = null, revision = p.revision + 1, updated_by = auth.uid(), updated_at = now()
    where p.key = prompt and p.revision = expected and p.card is not null;
  if not found then
    raise exception 'Autopilot prompt changed' using errcode = 'PT409';
  end if;
  perform private.admin_log(case when prompt like 'own-%' then 'autopilot_prompt_deleted' else 'autopilot_prompt_reset' end,
    null, prompt, jsonb_build_object('name', was->>'name', 'kind', was->>'kind'));
end $$;

do $$ declare f text; begin
  foreach f in array array['public.admin_save_autopilot_prompt(text,jsonb,integer)',
    'public.admin_reset_autopilot_prompt(text,integer)'] loop
    execute 'revoke all on function ' || f || ' from public, anon, service_role';
    execute 'grant execute on function ' || f || ' to authenticated';
  end loop;
end $$;
