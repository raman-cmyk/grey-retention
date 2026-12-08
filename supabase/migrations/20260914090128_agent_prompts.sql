-- ADM-PROMPTS (owner pick 11, 7 Dec 2026): super admins edit an AI
-- agent's instructions, keep every version, roll back, and choose the
-- model tier the agent uses.
--
-- * `agent_prompt_versions`: every saved version of an agent's
--   instructions, numbered per agent, with the code version it was
--   written against, the model tier (label, copy, plan, review; empty
--   keeps the agent's own) and a note.
-- * `agent_prompt_active`: which saved version an agent uses now; no row
--   means the instructions in code. A row can only point at a version of
--   the same agent.
-- * The agent runtime reads the active versions through
--   `active_agent_prompts()` (service role only) and uses one only while
--   its code version still matches the agent's code: when the code
--   changes, the edit stops applying until it is saved again.
-- * `admin_prompts()` and `admin_prompt(agent)` read (any platform
--   admin); `admin_save_prompt` and `admin_use_prompt` change (super
--   admin only), each written to the admin log. Both changes take the
--   version the admin's page showed in use and refuse with PT409 when
--   another admin changed it since, so nobody silently undoes another.
-- * The number is chosen at merge time (D24).

create table public.agent_prompt_versions (
  id uuid primary key default gen_random_uuid(),
  agent text not null check (agent ~ '^[a-z0-9][a-z0-9-]{1,59}$'),
  n integer not null check (n > 0),
  code_version text not null check (char_length(code_version) between 1 and 30),
  instructions text not null check (char_length(instructions) between 20 and 40000),
  purpose text check (purpose in ('label', 'copy', 'plan', 'review')),
  note text check (char_length(note) <= 300),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (agent, n),
  unique (agent, id)
);
create table public.agent_prompt_active (
  agent text primary key check (agent ~ '^[a-z0-9][a-z0-9-]{1,59}$'),
  version_id uuid not null,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  foreign key (agent, version_id) references public.agent_prompt_versions(agent, id)
);
alter table public.agent_prompt_versions enable row level security;
alter table public.agent_prompt_active enable row level security;
revoke all on public.agent_prompt_versions, public.agent_prompt_active from public, anon, authenticated, service_role;

-- The runtime's read: each agent's active edit, if any.
create or replace function public.active_agent_prompts()
returns table(agent text, n integer, code_version text, instructions text, purpose text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_service();
  return query
    select a.agent, v.n, v.code_version, v.instructions, v.purpose
    from public.agent_prompt_active a
    join public.agent_prompt_versions v on v.id = a.version_id and v.agent = a.agent;
end $$;

create or replace function public.admin_prompts()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return jsonb_build_object(
    'super', private.is_super_admin(),
    'active', (select coalesce(jsonb_agg(jsonb_build_object('agent', a.agent, 'versionId', v.id, 'n', v.n,
        'codeVersion', v.code_version, 'purpose', v.purpose, 'updatedAt', a.updated_at, 'by', u.email)
        order by a.agent), '[]')
      from public.agent_prompt_active a
      join public.agent_prompt_versions v on v.id = a.version_id and v.agent = a.agent
      left join auth.users u on u.id = a.updated_by),
    'counts', (select coalesce(jsonb_object_agg(c.agent, c.versions), '{}')
      from (select v.agent, count(*) as versions from public.agent_prompt_versions v group by v.agent) c));
end $$;

create or replace function public.admin_prompt(agent_name text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return jsonb_build_object(
    'super', private.is_super_admin(),
    'activeId', (select a.version_id from public.agent_prompt_active a where a.agent = agent_name),
    'versions', (select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'n', v.n, 'codeVersion', v.code_version,
        'instructions', v.instructions, 'purpose', v.purpose, 'note', v.note, 'at', v.created_at, 'by', u.email)
        order by v.n desc), '[]')
      from (select * from public.agent_prompt_versions x where x.agent = agent_name order by x.n desc limit 50) v
      left join auth.users u on u.id = v.created_by));
end $$;

-- Checks the name and takes the agent's lock; PT409 when the version in
-- use is no longer the one the admin's page showed (`shown`, null for
-- the code). Returns the version in use.
create or replace function private.prompt_lock(agent_name text, shown uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare current uuid;
begin
  if agent_name is null or agent_name !~ '^[a-z0-9][a-z0-9-]{1,59}$' then
    raise exception 'Agent name invalid' using errcode = '23514';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('agent_prompt:' || agent_name, 0));
  select a.version_id into current from public.agent_prompt_active a where a.agent = agent_name;
  if current is distinct from shown then
    raise exception 'Prompt changed elsewhere' using errcode = 'PT409';
  end if;
  return current;
end $$;
revoke all on function private.prompt_lock(text, uuid) from public, anon, authenticated, service_role;

create or replace function public.admin_save_prompt(
  agent_name text, code_version text, instructions text, purpose text, note text, shown uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  num integer;
  saved uuid;
  words text := btrim(coalesce(instructions, ''));
  code text := btrim(coalesce(code_version, ''));
  tier text := nullif(btrim(coalesce(purpose, '')), '');
  why text := nullif(btrim(coalesce(note, '')), '');
begin
  perform private.require_admin(true);
  if char_length(words) not between 20 and 40000 then
    raise exception 'Instructions between 20 and 40000 characters required' using errcode = '23514';
  end if;
  if char_length(code) not between 1 and 30 then
    raise exception 'Code version between 1 and 30 characters required' using errcode = '23514';
  end if;
  if tier is not null and tier not in ('label', 'copy', 'plan', 'review') then
    raise exception 'Unknown tier' using errcode = '23514';
  end if;
  if char_length(why) > 300 then
    raise exception 'Note up to 300 characters' using errcode = '23514';
  end if;
  perform private.prompt_lock(agent_name, shown);
  select coalesce(max(v.n), 0) + 1 into num from public.agent_prompt_versions v where v.agent = agent_name;
  insert into public.agent_prompt_versions (agent, n, code_version, instructions, purpose, note, created_by)
    values (agent_name, num, code, words, tier, why, auth.uid())
    returning id into saved;
  insert into public.agent_prompt_active (agent, version_id, updated_by, updated_at)
    values (agent_name, saved, auth.uid(), now())
    on conflict (agent) do update set version_id = excluded.version_id, updated_by = excluded.updated_by,
      updated_at = excluded.updated_at;
  perform private.admin_log('prompt_saved', null, agent_name,
    jsonb_build_object('version', num, 'purpose', tier, 'note', why));
  return num;
end $$;

-- Uses a saved version again, or (version null) the instructions in code.
-- Choosing what is already in use changes nothing and logs nothing.
create or replace function public.admin_use_prompt(agent_name text, version uuid, shown uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  current uuid;
  picked integer;
begin
  perform private.require_admin(true);
  current := private.prompt_lock(agent_name, shown);
  if current is not distinct from version then
    return;
  end if;
  if version is not null then
    select v.n into picked from public.agent_prompt_versions v where v.id = version and v.agent = agent_name;
    if picked is null then
      raise exception 'Version unavailable' using errcode = 'PT409';
    end if;
    insert into public.agent_prompt_active (agent, version_id, updated_by, updated_at)
      values (agent_name, version, auth.uid(), now())
      on conflict (agent) do update set version_id = excluded.version_id, updated_by = excluded.updated_by,
        updated_at = excluded.updated_at;
    perform private.admin_log('prompt_used', null, agent_name, jsonb_build_object('version', picked));
  else
    delete from public.agent_prompt_active a where a.agent = agent_name;
    perform private.admin_log('prompt_reset', null, agent_name, '{}');
  end if;
end $$;

revoke all on function public.active_agent_prompts() from public, anon, authenticated;
grant execute on function public.active_agent_prompts() to service_role;
do $$
declare f text;
begin
  foreach f in array array[
    'public.admin_prompts()',
    'public.admin_prompt(text)',
    'public.admin_save_prompt(text,text,text,text,text,uuid)',
    'public.admin_use_prompt(text,uuid,uuid)'
  ] loop
    execute 'revoke all on function ' || f || ' from public, anon, service_role';
    execute 'grant execute on function ' || f || ' to authenticated';
  end loop;
end $$;
