-- GROS-PRIV-002: what somebody said in a private Ask GROS chat stays
-- theirs. A rule GROS offers comes from such a chat, and `save_owner_rule`
-- kept it where every member of the workspace can read: the rule the owner
-- turned down ("Only this time"), and the owner's exact words, also for a
-- rule that was saved.
--
-- * A declined or removed owner's rule is read only by the person who
--   declined or removed it, and by the server. Rules in use, and what the
--   agents learned, are read as before.
-- * The exact words are not kept any more: no screen and no agent used them.

alter policy memory_rules_member_read on public.agent_memory_rules
  using (case when source = 'owner_rule' and status <> 'active'
    then retired_by = (select auth.uid()) and private.is_active_member(tenant_id)
    else (tenant_id is not null and private.is_active_member(tenant_id)) or private.is_operator() end);

-- As before (BRAND-RULES-001), but `said` is not stored. It stays an
-- argument, so the app that is live while this runs keeps working.
create or replace function public.save_owner_rule(t uuid, request uuid, rule_kind text, rule_text text, blocked text[], said text, keep boolean)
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
  insert into public.agent_memory_rules (tenant_id, kind, rule, confidence, source, evidence_count,
    blocked_words, status, retired_by, retired_at, idempotency_key)
  values (t, rule_kind, btrim(rule_text), 1, 'owner_rule', 1, blocked,
    case when keep then 'active' else 'retired' end,
    case when keep then null else auth.uid() end,
    case when keep then null else now() end, k)
  returning id into rid;
  return rid;
end $$;

-- The words kept until now go too. The revision stays: an open page can
-- still change its rule.
update public.agent_memory_rules set why = '' where source = 'owner_rule' and why <> '';
