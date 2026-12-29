-- CREDITS-002 (owner decision, 29 Dec 2026): credits follow what the AI
-- really used, never a fixed price. This migration only READS the ledger of
-- 20261230090000: which email, plan, popup or chat used the credits, and
-- what such a job usually takes. How a call is charged does not change.
--
-- * Store owners and managers see credits, never the real cost or the rate.
-- * Every settled call is in the list, so it adds up to what was used. Work
--   that belongs to no email, plan, popup or chat is `other`.
-- * The number is chosen at merge time (D24).

-- Which piece of work each settled AI call of one store belongs to. Always
-- one store, so its own index answers. Read only by the functions below.
create function private.credit_calls(t uuid, since timestamptz)
returns table (tenant_id uuid, cycle_id uuid, kind text, ref uuid, live boolean, credits bigint, cost bigint, at timestamptz)
language sql stable security definer set search_path = '' as $$
  with calls as (
    -- The id of the work: the design the call was counted under, else the
    -- one its operation names ("ai:copy:copywriter:email-build:<id>:...").
    select u.*, coalesce(d.design_id, substring(u.operation_id from
      ':(?:email-build|replica|designer|inspect|reference-copy|reference-draft-revision|gemini-background|gemini-product|strategy|popup|turn|figma-exact|clone):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?::|$)')::uuid) as work
    from public.usage_reservations u
    left join private.reference_design_usage d on d.reservation_id = u.id
    where u.state = 'reconciled' and u.created_at >= since and u.tenant_id = t
  )
  select c.tenant_id, c.cycle_id,
    case when b.id is not null or r.id is not null then 'email' when s.id is not null then 'plan'
      when p.id is not null then 'popup' when g.id is not null then 'chat' else 'other' end,
    -- A retried email keeps its push key, so its tries are one email.
    coalesce(b.push_key, r.id, s.id, p.id, g.id),
    private.is_live_ai(c.operation_id), c.credit_free_micro + c.credit_bought_micro, coalesce(c.actual_micro, 0), c.created_at
  from calls c
  -- A design made by the owner's own Claude, or a Figma copy, names its job.
  left join public.client_design_jobs j on j.tenant_id = c.tenant_id and j.id = c.work
  left join public.figma_design_jobs f on f.tenant_id = c.tenant_id and f.id = c.work
  left join public.email_builds b on b.tenant_id = c.tenant_id and b.id = coalesce(f.consumer_id, c.work)
  left join public.reference_campaigns r on r.tenant_id = c.tenant_id and r.id = coalesce(j.campaign_id, f.consumer_id, c.work)
  left join public.strategy_runs s on s.tenant_id = c.tenant_id and s.id = c.work
  left join public.brand_popups p on p.tenant_id = c.tenant_id and p.id = c.work
  left join public.gros_turns g on g.tenant_id = c.tenant_id and g.id = coalesce(f.consumer_id, c.work)
$$;

-- What used this month's credits, newest first, and what a finished email
-- or plan of this store usually takes.
create function public.credit_usage(t uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  cycle uuid;
  starts timestamptz;
begin
  if not private.is_active_member(t, array['owner', 'admin']::public.tenant_role[]) then
    raise exception 'Credits reader required' using errcode = '42501';
  end if;
  select s.cycle_id into cycle from private.credit_state(t) s;
  select k.starts_at into starts from public.package_cycles k where k.id = cycle;
  return (
    with calls as materialized (
      select * from private.credit_calls(t, least(coalesce(starts, now()), now() - interval '90 days'))
    ), jobs as (
      -- Chats and background work are one line each; the rest one per job.
      select c.kind, case when c.kind in ('email', 'plan', 'popup') then c.ref end as ref,
        sum(c.credits)::bigint as credits, max(c.at) as at
      from calls c where c.cycle_id = cycle group by 1, 2 having sum(c.credits) > 0
    ), named as (
      select j.*, left(case j.kind
        when 'email' then coalesce(
          -- A reference design is private to who started it: only they see its name.
          (select coalesce(nullif(r.edits->>'subject', ''), nullif(r.draft->>'subject', ''), nullif(r.checkpoint->'setup'->>'title', ''))
            from public.reference_campaigns r where r.tenant_id = t and r.id = j.ref and r.actor_id = auth.uid()),
          (select nullif(b.email->>'subject', '') from public.email_builds b
            where b.tenant_id = t and b.push_key = j.ref and b.email is not null order by b.created_at desc limit 1))
        when 'popup' then (select p.name from public.brand_popups p where p.tenant_id = t and p.id = j.ref) end, 200) as name,
        case when j.kind = 'plan' then (select s.start_on from public.strategy_runs s where s.tenant_id = t and s.id = j.ref) end as starts_on
      from jobs j
    ), finished as (
      -- The newest ten finished emails and plans, whole cost, all cycles.
      select 'email' as kind, r.id as ref, r.created_at from public.reference_campaigns r
        where r.tenant_id = t and r.draft is not null and r.state in ('ready', 'pushing', 'scheduling', 'scheduled', 'pulling_back')
          and r.created_at > now() - interval '90 days'
      union all
      select 'email', b.push_key, min(b.created_at) from public.email_builds b
        where b.tenant_id = t and b.created_at > now() - interval '90 days' group by b.push_key having bool_or(b.state = 'drafted')
      union all
      select 'plan', s.id, s.created_at from public.strategy_runs s
        where s.tenant_id = t and s.state = 'planned' and s.created_at > now() - interval '90 days'
    ), spent as (
      select c.kind, c.ref, sum(c.credits) as credits from calls c where c.live and c.ref is not null group by 1, 2
    ), recent as (
      select f.kind, s.credits, row_number() over (partition by f.kind order by f.created_at desc) as n
      from finished f join spent s on s.kind = f.kind and s.ref = f.ref where s.credits > 0
    ), usual as (
      select r.kind, (percentile_cont(0.5) within group (order by r.credits))::bigint as micro
      from recent r where r.n <= 10 group by r.kind having count(*) >= 3
    )
    select jsonb_build_object(
      'jobs', (select coalesce(jsonb_agg(jsonb_build_object('kind', n.kind, 'ref', n.ref, 'name', n.name, 'startsOn', n.starts_on,
          'micro', n.credits, 'at', n.at) order by n.at desc), '[]')
        from (select * from named order by at desc limit 100) n),
      'usual', (select coalesce(jsonb_object_agg(u.kind, u.micro), '{}') from usual u)));
end $$;

-- For admins: what each kind of work costs GROS beside the credits it took.
create function public.admin_credit_costs(days integer default 30) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  if days is null or days not between 1 and 90 then
    raise exception 'Days must be 1 to 90' using errcode = '23514';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object('kind', k.kind, 'jobs', k.jobs, 'creditsMicro', k.credits, 'costMicro', k.cost)
      order by k.cost desc), '[]')
    from (select c.kind, count(distinct coalesce(c.ref::text, c.tenant_id || ':' || c.at)) as jobs,
        sum(c.credits)::bigint as credits, sum(c.cost)::bigint as cost
      from public.tenants x cross join lateral private.credit_calls(x.id, now() - make_interval(days => days)) c
      where c.live group by c.kind) k);
end $$;

-- The notice of a payment counts credits too ($20 buys 200). The rest is
-- 20261230090000 unchanged.
create or replace function public.complete_credit_purchase(purchase uuid, session text, amount_minor integer, currency text, livemode boolean, payment text)
returns boolean language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  k public.credit_purchases;
  store uuid;
  after_micro bigint;
begin
  perform private.require_service();
  select x.tenant_id into store from public.credit_purchases x where x.id = purchase;
  if store is null then raise exception 'Purchase unavailable' using errcode = 'PT409'; end if;
  perform 1 from public.tenants x where x.id = store for update;
  select * into k from public.credit_purchases x where x.id = purchase for update;
  if k.session_id is distinct from session or k.amount_minor is distinct from amount_minor
     or k.currency is distinct from upper(currency) or k.livemode is distinct from livemode then
    raise exception 'Payment does not match the purchase' using errcode = '23514';
  end if;
  if k.state = 'paid' then return false; end if;
  update public.credit_purchases x set state = 'paid', paid_at = now(), payment_id = payment where x.id = purchase;
  insert into public.credit_wallets as w (tenant_id, balance_micro) values (store, k.amount_minor::bigint * 10000)
    on conflict (tenant_id) do update set balance_micro = w.balance_micro + excluded.balance_micro, updated_at = now()
    returning w.balance_micro into after_micro;
  insert into public.credit_entries (tenant_id, kind, amount_micro, balance_after_micro, purchase_id, actor_id)
    values (store, 'purchase', k.amount_minor::bigint * 10000, after_micro, k.id, k.requested_by);
  perform private.post_credit_notice(store, 'credits_added:' || k.id, k.id,
    to_char(k.amount_minor / 10, 'FM999,990') || ' GROS credits were added. They stay until you use them.');
  return true;
end $$;

revoke all on function private.credit_calls(uuid, timestamptz) from public, anon, authenticated, service_role;
revoke all on function public.credit_usage(uuid), public.admin_credit_costs(integer) from public, anon, authenticated, service_role;
grant execute on function public.credit_usage(uuid), public.admin_credit_costs(integer) to authenticated;
