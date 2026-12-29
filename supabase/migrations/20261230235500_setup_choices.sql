-- ONB-NEW-001: the new onboarding (ten steps).
--
-- * setup_choices: what the owner chose in setup that had no home yet: when
--   he looked at his products, customers, angles, words and direction, how
--   his text emails read (`letter`) and where his brand is going
--   (`direction`). One row per workspace; no row means nothing chosen, and
--   emails and plans are made as before.
-- * sold_out_promotions: sold out products he wants in his emails anyway.
--   A product he never wants promoted is hidden the way Brand hides it
--   (products.owner_hidden_at, UI-BRAND-9), so there is one record of it.
-- * save_onboarding_step: Finish also asks for the five new marks.
--
-- Members read their own workspace's rows; only the owner writes, through
-- the commands below. Nothing here reads or writes Klaviyo or Shopify.
create table public.setup_choices (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  products_at timestamptz,
  customers_at timestamptz,
  angles_at timestamptz,
  words_at timestamptz,
  growth_at timestamptz,
  letter jsonb check (letter is null or jsonb_typeof(letter) = 'object'),
  direction jsonb check (direction is null or jsonb_typeof(direction) = 'object'),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.setup_choices enable row level security;
create policy member_read on public.setup_choices for select to authenticated
  using (private.is_active_member(tenant_id));
revoke all on public.setup_choices from public, anon, authenticated, service_role;
grant select on public.setup_choices to authenticated, service_role;

create table public.sold_out_promotions (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  product_id uuid not null,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, product_id),
  foreign key (tenant_id, product_id) references public.products(tenant_id, id) on delete cascade
);
alter table public.sold_out_promotions enable row level security;
create policy member_read on public.sold_out_promotions for select to authenticated
  using (private.is_active_member(tenant_id));
revoke all on public.sold_out_promotions from public, anon, authenticated, service_role;
grant select on public.sold_out_promotions to authenticated, service_role;

-- How text emails read: exactly these six answers.
create function private.valid_letter_choice(v jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(
    jsonb_typeof(v) = 'object'
    and (select count(*) from jsonb_object_keys(v)) = 6
    and v->>'feel' in ('note','update','story')
    and v->>'signer' in ('founder','team')
    and v->>'link' in ('text','button')
    and jsonb_typeof(v->'logo') = 'boolean'
    and jsonb_typeof(v->'photo') = 'boolean'
    and jsonb_typeof(v->'ps') = 'boolean', false)
$$;
revoke all on function private.valid_letter_choice(jsonb) from public, anon, authenticated, service_role;

-- Where the brand is going: ten emails shared over the four kinds, the goal
-- a year from now and what to do in a slow month.
create function private.valid_direction_choice(v jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare k text; n numeric; total numeric := 0;
begin
  if v is null or jsonb_typeof(v) <> 'object' or (select count(*) from jsonb_object_keys(v)) <> 3
    or coalesce(v->>'goal', '') not in ('new','loyal','bigger','known')
    or coalesce(v->>'slow', '') not in ('stay','offers')
    or coalesce(jsonb_typeof(v->'mix'), '') <> 'object'
    or (select count(*) from jsonb_object_keys(v->'mix')) <> 4 then
    return false;
  end if;
  foreach k in array array['offer','product','education','story'] loop
    if coalesce(jsonb_typeof(v->'mix'->k), '') <> 'number' then return false; end if;
    n := (v->'mix'->>k)::numeric;
    if n <> trunc(n) or n not between 0 and 10 then return false; end if;
    total := total + n;
  end loop;
  return total = 10;
end $$;
revoke all on function private.valid_direction_choice(jsonb) from public, anon, authenticated, service_role;

-- One of the five new steps, looked at and confirmed by the owner. Words
-- and Growth carry their answers; the other three carry none. Saving again
-- keeps the first time and takes the new answers.
create function public.save_setup_choice(t uuid, step text, answer jsonb default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_member(t, true);
  if step is null or step not in ('products','customers','angles','words','growth')
    or (step = 'words' and not private.valid_letter_choice(answer))
    or (step = 'growth' and not private.valid_direction_choice(answer))
    or (step in ('products','customers','angles') and answer is not null) then
    raise exception 'Unknown setup answer' using errcode = '23514';
  end if;
  insert into public.setup_choices as c (tenant_id, updated_by) values (t, auth.uid())
    on conflict (tenant_id) do nothing;
  update public.setup_choices c set
    products_at = case when step = 'products' then coalesce(c.products_at, now()) else c.products_at end,
    customers_at = case when step = 'customers' then coalesce(c.customers_at, now()) else c.customers_at end,
    angles_at = case when step = 'angles' then coalesce(c.angles_at, now()) else c.angles_at end,
    words_at = case when step = 'words' then coalesce(c.words_at, now()) else c.words_at end,
    growth_at = case when step = 'growth' then coalesce(c.growth_at, now()) else c.growth_at end,
    letter = case when step = 'words' then answer else c.letter end,
    direction = case when step = 'growth' then answer else c.direction end,
    updated_by = auth.uid(), updated_at = now()
    where c.tenant_id = t;
end $$;
revoke all on function public.save_setup_choice(uuid, text, jsonb) from public, anon, service_role;
grant execute on function public.save_setup_choice(uuid, text, jsonb) to authenticated;

-- A product never to promote ('never'), or a sold out one to promote anyway
-- ('sold_out_ok'); a null choice takes both back. Hiding and showing go
-- through the same column as Brand, whose trigger keeps what the catalog
-- read says.
create function public.save_setup_product_choice(t uuid, product uuid, p_choice text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_member(t, true);
  if product is null or (p_choice is not null and p_choice not in ('never','sold_out_ok')) then
    raise exception 'Unknown product choice' using errcode = '23514';
  end if;
  perform 1 from public.products p
    where p.tenant_id = t and p.id = product and p.retired_at is null for update;
  if not found then
    raise exception 'Unknown product' using errcode = '23514';
  end if;
  update public.products p set
      owner_hidden_at = case when p_choice = 'never' then coalesce(p.owner_hidden_at, now()) end,
      updated_at = now()
    where p.tenant_id = t and p.id = product
      and (p.owner_hidden_at is not null) is distinct from coalesce(p_choice = 'never', false);
  if p_choice = 'sold_out_ok' then
    insert into public.sold_out_promotions as s (tenant_id, product_id, updated_by)
      values (t, product, auth.uid())
      on conflict (tenant_id, product_id) do update
        set updated_by = excluded.updated_by, updated_at = now();
  else
    delete from public.sold_out_promotions s where s.tenant_id = t and s.product_id = product;
  end if;
end $$;
revoke all on function public.save_setup_product_choice(uuid, uuid, text) from public, anon, service_role;
grant execute on function public.save_setup_product_choice(uuid, uuid, text) to authenticated;

-- Finish asks for the new steps too, in the order setup shows them. The
-- same command as before otherwise; its grants stay as they are. A
-- workspace that finished before stays finished.
create or replace function public.save_onboarding_step(t uuid, step text, site_shown text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare site text; s public.onboarding_steps; c public.setup_choices; todo text;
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
      raise exception 'Save your store first' using errcode = 'PT409', detail = 'connect';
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
    select * into c from public.setup_choices where tenant_id = t;
    todo := case
      when site is null or not private.onboarding_klaviyo_ready(t) then 'connect'
      when s.brand_site is distinct from site
        or not exists (select 1 from public.brand_footers f where f.tenant_id = t) then 'look'
      when c.products_at is null then 'products'
      when c.customers_at is null then 'customers'
      when c.angles_at is null then 'angles'
      when c.words_at is null then 'words'
      when c.growth_at is null then 'growth'
      when not exists (select 1 from public.brand_offers o where o.tenant_id = t) then 'offers'
      when s.rivals_skipped_at is null and not exists (select 1 from public.competitor_subscriptions r
        where r.tenant_id = t and r.active) then 'rivals'
    end;
    if todo is not null then
      raise exception 'Finish the steps first' using errcode = 'PT409', detail = todo;
    end if;
    update public.onboarding_steps set finished_at = now(), updated_by = auth.uid(), updated_at = now()
      where tenant_id = t;
  end if;
end $$;
