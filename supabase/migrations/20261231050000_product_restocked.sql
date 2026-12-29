-- CAMP-NEXT-001: when a product that was sold out has stock again, so
-- Campaigns can suggest a "back in stock" email. Known from the first
-- catalog read after this on: an earlier restock was never kept.
alter table public.products add column restocked_at timestamptz;

create function private.note_product_restock() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- A store that does not say its stock is stored as 0, never as sold out.
  if new.stock_known and old.stock_known and old.stock <= 0 and new.stock > 0
     and old.retired_at is null and new.retired_at is null then
    new.restocked_at := now();
  end if;
  return new;
end $$;
revoke all on function private.note_product_restock() from public, anon, authenticated;

create trigger note_product_restock before update of stock on public.products
  for each row execute function private.note_product_restock();
