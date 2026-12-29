-- BRAND-RULES-001: the owner's own do's and don'ts, his hard rules for the
-- brand. They sit in the same memory every agent reads (MEM-001), under
-- their own source, so no agent can miss them. He writes one on Brand, or
-- says yes when GROS offers one in a chat. Only the workspace's owner adds
-- or changes one; removing one is `retire_memory_rule` (UI-LRNa). A rule he
-- turned down in a chat is kept as retired, so GROS does not offer it again.

alter table public.agent_memory_rules
  drop constraint agent_memory_rules_source_check,
  add constraint agent_memory_rules_source_check
    check (source in ('results', 'inspector', 'owner_edit', 'seed', 'owner_rule')),
  -- The exact words a "don't" bans: code refuses copy that has one.
  add column blocked_words text[] not null default '{}'
    check (cardinality(blocked_words) <= 10 and array_position(blocked_words, null) is null),
  -- An owner's rule belongs to his workspace.
  add constraint agent_memory_rules_owner_scope check (source <> 'owner_rule' or tenant_id is not null);

create function private.check_owner_rule(rule_kind text, rule_text text, blocked text[])
returns void language plpgsql immutable set search_path = '' as $$
begin
  if rule_kind is null or rule_kind not in ('do', 'dont')
    or rule_text is null or char_length(btrim(rule_text)) not between 5 and 300
    or rule_text ~ '[[:cntrl:]]'
    or blocked is null or cardinality(blocked) > 10
    or (rule_kind = 'do' and cardinality(blocked) > 0)
    or exists (select 1 from unnest(blocked) w
      where w is null or char_length(btrim(w)) not between 2 and 80 or w ~ '[[:cntrl:]]') then
    raise exception 'Invalid rule' using errcode = '23514';
  end if;
end $$;
revoke all on function private.check_owner_rule(text, text, text[]) from public, anon, authenticated, service_role;

-- The owner adds a rule, or answers one GROS offered (`keep` false: only
-- this time). `request` makes a repeated click one rule. At most 40 in use.
create function public.save_owner_rule(t uuid, request uuid, rule_kind text, rule_text text, blocked text[], said text, keep boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare rid uuid; was text; k text;
begin
  perform private.require_member(t, true);
  perform private.check_owner_rule(rule_kind, rule_text, blocked);
  if request is null or keep is null or char_length(coalesce(said, '')) > 500 then
    raise exception 'Invalid rule' using errcode = '23514';
  end if;
  k := 'owner-rule:' || t || ':' || request;
  select r.id, r.status into rid, was from public.agent_memory_rules r where r.idempotency_key = k;
  if rid is not null then
    -- Another window answered the other way, or the rule was removed since.
    if (was = 'active') <> keep then
      raise exception 'Already answered' using errcode = 'PT409', detail = 'answered';
    end if;
    return rid;
  end if;
  if keep then
    if exists (select 1 from public.agent_memory_rules r
        where r.tenant_id = t and r.source = 'owner_rule' and r.status = 'active'
          and r.kind = rule_kind and lower(r.rule) = lower(btrim(rule_text))) then
      raise exception 'Same rule' using errcode = 'PT409', detail = 'same_rule';
    end if;
    if (select count(*) from public.agent_memory_rules r
        where r.tenant_id = t and r.source = 'owner_rule' and r.status = 'active') >= 40 then
      raise exception 'Too many rules' using errcode = 'PT409', detail = 'too_many_rules';
    end if;
  end if;
  insert into public.agent_memory_rules (tenant_id, kind, rule, why, confidence, source, evidence_count,
    blocked_words, status, retired_by, retired_at, idempotency_key)
  values (t, rule_kind, btrim(rule_text), coalesce(said, ''), 1, 'owner_rule', 1, blocked,
    case when keep then 'active' else 'retired' end,
    case when keep then null else auth.uid() end,
    case when keep then null else now() end, k)
  returning id into rid;
  return rid;
end $$;

-- The owner changes one of his rules. The caller passes the revision it read.
create function public.edit_owner_rule(t uuid, rule uuid, expected_revision integer, rule_kind text, rule_text text, blocked text[])
returns integer language plpgsql security definer set search_path = '' as $$
declare m public.agent_memory_rules;
begin
  perform private.require_member(t, true);
  perform private.check_owner_rule(rule_kind, rule_text, blocked);
  if edit_owner_rule.rule is null or expected_revision is null then
    raise exception 'Invalid rule' using errcode = '23514';
  end if;
  select * into m from public.agent_memory_rules r
    where r.id = edit_owner_rule.rule and r.tenant_id = t and r.source = 'owner_rule' for update;
  if m.id is null then raise exception 'Rule unavailable' using errcode = '42501'; end if;
  if m.status <> 'active' then raise exception 'Rule is no longer used' using errcode = 'PT409', detail = 'not_active'; end if;
  if m.revision <> expected_revision then raise exception 'Rule changed since it was read' using errcode = 'PT409', detail = 'stale'; end if;
  if exists (select 1 from public.agent_memory_rules r
      where r.tenant_id = t and r.source = 'owner_rule' and r.status = 'active' and r.id <> m.id
        and r.kind = rule_kind and lower(r.rule) = lower(btrim(rule_text))) then
    raise exception 'Same rule' using errcode = 'PT409', detail = 'same_rule';
  end if;
  update public.agent_memory_rules r
    set kind = rule_kind, rule = btrim(rule_text), blocked_words = blocked,
      revision = r.revision + 1, updated_at = now()
    where r.id = m.id;
  return m.revision + 1;
end $$;

revoke all on function public.save_owner_rule(uuid, uuid, text, text, text[], text, boolean) from public, anon, service_role;
revoke all on function public.edit_owner_rule(uuid, uuid, integer, text, text, text[]) from public, anon, service_role;
grant execute on function public.save_owner_rule(uuid, uuid, text, text, text[], text, boolean) to authenticated;
grant execute on function public.edit_owner_rule(uuid, uuid, integer, text, text, text[]) to authenticated;
