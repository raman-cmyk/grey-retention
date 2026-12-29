-- UI-BRAND-9: the owner decides about his own products on Brand. He hides a
-- product from every email, or pushes it first, ahead of the best sellers.
-- Both stay through every later catalog read. Every reader keeps reading
-- the same columns (`featurable`, `hidden_reason`), so emails, popups and
-- designs follow a hidden product with no change of their own.

alter table public.products
  drop constraint products_hidden_reason_check,
  add constraint products_hidden_reason_check check (hidden_reason is null
    or hidden_reason in ('no_image','currency','duplicate','unpublished','not_picked','retired','owner_hidden')),
  -- When the owner hid it; null while he has not.
  add column owner_hidden_at timestamptz,
  -- When the owner pushed it first; the earliest push leads.
  add column owner_first_at timestamptz,
  -- What the catalog read says about a product the owner hid, kept so that
  -- showing it again gives back exactly that.
  add column read_featurable boolean,
  add column read_hidden_reason text check (read_hidden_reason is null
    or read_hidden_reason in ('no_image','currency','duplicate','unpublished','not_picked')),
  add constraint products_owner_choice_shape check (
    not (owner_hidden_at is not null and owner_first_at is not null)
    and (owner_hidden_at is not null or (read_featurable is null and read_hidden_reason is null)));

-- The owner's choice wins over the catalog read: while he hides a product
-- it is not featurable, whatever a read writes. A product the store retired
-- stays retired.
create function private.keep_owner_product_choice() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.retired_at is not null then
    new.read_featurable := null; new.read_hidden_reason := null;
    new.owner_hidden_at := null; new.owner_first_at := null;
    return new;
  end if;
  if new.owner_hidden_at is not null then
    -- A read (or the hiding itself) brings the product's own state: keep it.
    if new.hidden_reason is distinct from 'owner_hidden' then
      new.read_featurable := new.featurable;
      new.read_hidden_reason := new.hidden_reason;
    end if;
    new.featurable := false;
    new.hidden_reason := 'owner_hidden';
    new.owner_first_at := null;
  elsif new.hidden_reason = 'owner_hidden' then
    -- Shown again: back to what the last read said.
    new.featurable := coalesce(new.read_featurable, new.image_url is not null);
    new.hidden_reason := case when new.featurable then null
      else coalesce(new.read_hidden_reason, 'no_image') end;
    new.read_featurable := null; new.read_hidden_reason := null;
  end if;
  return new;
end $$;
revoke all on function private.keep_owner_product_choice() from public, anon, authenticated, service_role;
create trigger keep_owner_product_choice before insert or update on public.products
  for each row execute function private.keep_owner_product_choice();

-- The owner's choice for one product: 'hide', 'first' or 'none'.
create function public.set_product_choice(t uuid, product uuid, choice text)
returns void language plpgsql security definer set search_path = '' as $$
declare p public.products;
begin
  perform private.require_member(t, true);
  if choice is null or choice not in ('hide', 'first', 'none') then
    raise exception 'Invalid choice' using errcode = '23514';
  end if;
  select * into p from public.products where tenant_id = t and id = product for update;
  if p.id is null or p.retired_at is not null then
    raise exception 'Product not found' using errcode = 'P0002';
  end if;
  if choice = 'first' and (p.owner_hidden_at is null and not p.featurable) then
    raise exception 'This product cannot be shown in emails' using errcode = '23514';
  end if;
  update public.products set
      owner_hidden_at = case when choice = 'hide' then coalesce(owner_hidden_at, now()) end,
      owner_first_at = case when choice = 'first' then coalesce(owner_first_at, now()) end,
      updated_at = now()
    where tenant_id = t and id = product;
  if choice = 'first' and not (select featurable from public.products where tenant_id = t and id = product) then
    raise exception 'This product cannot be shown in emails' using errcode = '23514';
  end if;
end $$;
revoke all on function public.set_product_choice(uuid, uuid, text) from public, anon, service_role;
grant execute on function public.set_product_choice(uuid, uuid, text) to authenticated;
