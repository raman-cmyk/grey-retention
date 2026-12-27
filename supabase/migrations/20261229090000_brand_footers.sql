-- GROS-FOOTER-001: the footer the owner chose for his emails, in setup or on
-- the Brand page. One row per workspace; no row means he has not chosen and
-- emails carry the standard text footer. Members read their own workspace's
-- choice; only the owner changes it, through `set_brand_footer`.
create table public.brand_footers (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  style text not null check (style in ('simple','left','logo','social','logo_social','band')),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.brand_footers enable row level security;
create policy member_read on public.brand_footers for select to authenticated
  using (private.is_active_member(tenant_id));
revoke all on public.brand_footers from public, anon, authenticated, service_role;
grant select on public.brand_footers to authenticated, service_role;

create function public.set_brand_footer(t uuid, p_style text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  -- The owner only; checked first, then the workspace is locked.
  perform private.require_member(t, true);
  insert into public.brand_footers as f (tenant_id, style, updated_by)
    values (t, p_style, auth.uid())
    on conflict (tenant_id) do update
      set style = excluded.style, updated_by = excluded.updated_by, updated_at = now();
end $$;
revoke all on function public.set_brand_footer(uuid, text) from public, anon, service_role;
grant execute on function public.set_brand_footer(uuid, text) to authenticated;

-- Setup is finished only once the footer is chosen too. The same command as
-- before with that one step added; its grants stay as they are.
create or replace function public.save_onboarding_step(t uuid, step text, site_shown text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare site text; s public.onboarding_steps; todo text;
begin
  perform private.require_member(t, true);
  if step is null or step not in ('brand', 'rivals', 'finish') then
    raise exception 'Unknown step' using errcode = '23514';
  end if;
  select private.site_domain(b.domain) into site from public.brand_profiles b where b.tenant_id = t;
  -- A host name has at most 253 characters (the app's limit too).
  if char_length(site) > 253 then site := null; end if;
  insert into public.onboarding_steps (tenant_id, updated_by) values (t, auth.uid())
    on conflict (tenant_id) do nothing;
  select * into s from public.onboarding_steps where tenant_id = t for update;
  if step = 'brand' then
    if site is null then
      raise exception 'Save your store first' using errcode = 'PT409', detail = 'store';
    end if;
    if site_shown is null then
      raise exception 'The website shown is needed' using errcode = '23514';
    end if;
    if private.site_domain(site_shown) is distinct from site then
      raise exception 'The website changed' using errcode = 'PT409', detail = 'changed';
    end if;
    if s.brand_site is distinct from site then
      update public.onboarding_steps set brand_site = site, brand_confirmed_at = now(),
        updated_by = auth.uid(), updated_at = now() where tenant_id = t;
    end if;
  elsif step = 'rivals' then
    if s.rivals_skipped_at is null then
      update public.onboarding_steps set rivals_skipped_at = now(), updated_by = auth.uid(), updated_at = now()
        where tenant_id = t;
    end if;
  else
    if s.finished_at is not null then
      return;
    end if;
    todo := case
      when site is null then 'store'
      when s.brand_site is distinct from site then 'brand'
      when not private.onboarding_klaviyo_ready(t) then 'klaviyo'
      when not exists (select 1 from public.brand_offers o where o.tenant_id = t) then 'discount'
      when not exists (select 1 from public.brand_footers f where f.tenant_id = t) then 'footer'
      when s.rivals_skipped_at is null and not exists (select 1 from public.competitor_subscriptions c
        where c.tenant_id = t and c.active) then 'rivals'
    end;
    if todo is not null then
      raise exception 'Finish the steps first' using errcode = 'PT409', detail = todo;
    end if;
    update public.onboarding_steps set finished_at = now(), updated_by = auth.uid(), updated_at = now()
      where tenant_id = t;
  end if;
end $$;
