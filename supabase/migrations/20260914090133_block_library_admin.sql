-- ADM-TEMPLATES (owner pick 12 of 7 Dec 2026): the super admin manages the
-- shared email block library (the layouts GROS builds Scratch emails from).
-- * A super admin retires a shared block for every store, with a reason,
--   and can bring it back. A retired block is never picked again: the
--   visibility rule both the planner (`library_blocks_for`) and the copy
--   job's check (`library_blocks_check`, via `library_block_usable`) use
--   now leaves it out.
-- * A super admin fixes a shared block's section type (the tagger's family)
--   when the tagger got it wrong. Its kind stays: the code measures it from
--   the structure, and the planner places blocks by it (a footer last, an
--   offer in the offer slot). The inbox job never overwrites the fix (it
--   inserts on conflict do nothing and sets a family only while empty, and
--   a fix never empties it). The tagger's layout, purpose and styles of the
--   old type are cleared with it.
-- * A block that failed its quality check is never retired or fixed: GROS
--   never uses it anyway.
-- * Stores' own blocks (from their uploads) are private: they are counted,
--   never listed or changed here.
-- Every change goes to the admin log. The number is chosen at merge (D24).

create table public.library_block_retired (
  block_id uuid primary key references public.library_blocks(id) on delete cascade,
  reason text not null check (char_length(reason) between 3 and 300),
  retired_by uuid references public.profiles(id) on delete set null,
  retired_at timestamptz not null default now()
);
alter table public.library_block_retired enable row level security;
revoke all on public.library_block_retired from public, anon, authenticated, service_role;

-- The rule from 090107, plus: a shared block a super admin retired is
-- never visible to any workspace.
create or replace function private.library_block_visible(t uuid, b public.library_blocks)
returns boolean language sql stable security definer set search_path = '' as $$
  select b.quality = 'passed' and (
    (b.tenant_id = t and exists (select 1 from public.email_uploads u
                                 where u.id = b.geometry_upload and u.tenant_id = t and u.state = 'ready'))
    or (b.tenant_id is null
        and not exists (select 1 from public.library_block_retired r where r.block_id = b.id)
        and exists (select 1 from public.library_block_sources s
                    where s.block_id = b.id and s.inbox_message_id is not null
                      and private.email_usable(t, s.inbox_message_id))))
$$;
revoke all on function private.library_block_visible(uuid, public.library_blocks) from public, anon, authenticated, service_role;

-- The admin's view: counts, and one page of shared blocks (
-- filtered by kind and state). No blueprint:
-- the page reads the few it draws through the operator's read policy.
-- Most used first (by brands, then uses).
create or replace function public.admin_library_blocks(kind_filter text default null, state text default 'in_use',
  page integer default 1)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  per constant integer := 18;
  result jsonb;
begin
  perform private.require_admin();
  if state is null or state not in ('in_use', 'retired', 'failed')
     or (kind_filter is not null and kind_filter not in ('header','hero','text','image','button','product_grid','columns',
       'offer','social','footer','mixed'))
     or page is null or page not between 1 and 1000 then
    raise exception 'Block filter out of range' using errcode = '23514';
  end if;
  with shared as (
    select b.*, r.reason, r.retired_at, p.email as retired_by_email,
      case when b.quality = 'failed' then 'failed' when r.block_id is not null then 'retired' else 'in_use' end as st
    from public.library_blocks b
    left join public.library_block_retired r on r.block_id = b.id
    left join auth.users p on p.id = r.retired_by
    where b.tenant_id is null
  ), picked as (
    select * from shared s where s.st = state and (kind_filter is null or s.kind = kind_filter)
  )
  select jsonb_build_object(
    'super', private.is_super_admin(),
    'perPage', per,
    'total', (select count(*) from picked),
    'counts', jsonb_build_object(
      'inUse', (select count(*) from shared where st = 'in_use'),
      'retired', (select count(*) from shared where st = 'retired'),
      'failed', (select count(*) from shared where st = 'failed'),
      'private', (select count(*) from public.library_blocks b where b.tenant_id is not null and b.quality = 'passed')),
    'kinds', coalesce((select jsonb_object_agg(k.kind, k.n) from (
        select s.kind, count(*) as n from shared s where s.st = state group by s.kind) k), '{}'::jsonb),
    'blocks', coalesce((select jsonb_agg(jsonb_build_object(
        'id', x.id, 'kind', x.kind, 'family', x.family, 'uses', x.uses, 'brands', x.brands,
        'emailTypes', to_jsonb(x.email_types), 'industries', to_jsonb(x.industries),
        'failure', x.failure, 'retiredReason', x.reason, 'retiredAt', x.retired_at, 'retiredBy', x.retired_by_email,
        'createdAt', x.created_at, 'updatedAt', x.updated_at) order by x.brands desc, x.uses desc, x.id)
      from (select * from picked order by brands desc, uses desc, id offset (page - 1) * per limit per) x), '[]'::jsonb))
  into result;
  return result;
end $$;

-- Retires a shared block for every store (retire = true, with a reason),
-- or brings it back. `shown` is the block's updated_at the page showed.
create or replace function public.admin_retire_block(block uuid, retire boolean, why text, shown timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare
  b public.library_blocks;
  was boolean;
begin
  perform private.require_admin(true);
  select * into b from public.library_blocks x where x.id = block and x.tenant_id is null for update;
  if b.id is null or b.quality = 'failed' then raise exception 'Block unavailable' using errcode = 'PT409'; end if;
  if shown is null or b.updated_at is distinct from shown then
    raise exception 'Block changed elsewhere' using errcode = 'PT409';
  end if;
  if retire is null or (retire and (why is null or char_length(btrim(why)) not between 3 and 300)) then
    raise exception 'Block reason out of range' using errcode = '23514';
  end if;
  was := exists (select 1 from public.library_block_retired r where r.block_id = block);
  if was = retire then
    raise exception 'Block already %', case when retire then 'retired' else 'in use' end using errcode = 'PT409';
  end if;
  if retire then
    insert into public.library_block_retired (block_id, reason, retired_by) values (block, btrim(why), auth.uid());
  else
    delete from public.library_block_retired r where r.block_id = block;
  end if;
  update public.library_blocks x set updated_at = clock_timestamp() where x.id = block;
  perform private.admin_log(case when retire then 'block_retired' else 'block_restored' end, null,
    initcap(replace(b.kind, '_', ' ')) || ' block',
    jsonb_build_object('block', block, 'kind', b.kind, 'reason', case when retire then btrim(why) end));
end $$;

-- Fixes a shared block's section type (one of the 20 the table allows).
create or replace function public.admin_fix_block(block uuid, new_family text, shown timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare
  b public.library_blocks;
begin
  perform private.require_admin(true);
  select * into b from public.library_blocks x where x.id = block and x.tenant_id is null for update;
  if b.id is null or b.quality = 'failed' then raise exception 'Block unavailable' using errcode = 'PT409'; end if;
  if shown is null or b.updated_at is distinct from shown then
    raise exception 'Block changed elsewhere' using errcode = 'PT409';
  end if;
  if new_family is null then raise exception 'Block section type out of range' using errcode = '23514'; end if;
  if new_family is not distinct from b.family then
    raise exception 'Block labels unchanged' using errcode = 'PT409';
  end if;
  -- The table's check refuses an unknown section type (23514).
  update public.library_blocks x set family = new_family, layout = null, purpose = null, styles = null,
    updated_at = clock_timestamp() where x.id = block;
  perform private.admin_log('block_fixed', null, initcap(replace(b.kind, '_', ' ')) || ' block',
    jsonb_build_object('block', block, 'kind', b.kind, 'fromFamily', b.family, 'family', new_family));
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.admin_library_blocks(text,text,integer)',
    'public.admin_retire_block(uuid,boolean,text,timestamptz)',
    'public.admin_fix_block(uuid,text,timestamptz)'
  ] loop
    execute 'revoke all on function ' || f || ' from public, anon, service_role';
    execute 'grant execute on function ' || f || ' to authenticated';
  end loop;
end $$;
