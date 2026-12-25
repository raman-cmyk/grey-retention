-- Recoverable admin deletion. Originals and previews are retained for Undo.
alter table public.admin_email_catalog
  add column deleted_at timestamptz,
  add column deleted_by uuid;

create function public.trash_admin_email_catalog(entry uuid, actor uuid,
  restore_at timestamptz default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare item public.admin_email_catalog;
begin
  perform private.require_service();
  if entry is null or actor is null then
    raise exception 'Invalid catalog deletion' using errcode = '23514';
  end if;
  if restore_at is null then
    update public.admin_email_catalog c
      set deleted_at=coalesce(c.deleted_at,clock_timestamp()),
          deleted_by=coalesce(c.deleted_by,actor)
      where c.id=entry and c.kind in ('upload','figma_frame')
      returning c.* into item;
  else
    -- An old Undo cannot restore a later deletion of the same email.
    update public.admin_email_catalog c
      set deleted_at=null, deleted_by=null
      where c.id=entry and c.kind in ('upload','figma_frame')
        and c.deleted_at=restore_at
      returning c.* into item;
  end if;
  if not found then return null; end if;
  return jsonb_build_object('id',item.id,'deletedAt',item.deleted_at);
end $$;
revoke all on function public.trash_admin_email_catalog(uuid,uuid,timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.trash_admin_email_catalog(uuid,uuid,timestamptz)
  to service_role;

-- Filter deleted rows before the ranked pool limit, not just afterward.
create or replace function public.search_admin_email_catalog(query text, industry text default null,
  email_type text default null, stage text default null, max_rows integer default 400,
  label_match jsonb default null, min_quality integer default null)
returns table(id uuid) language sql stable set search_path = '' as $$
  select c.id
  from public.admin_email_catalog c, to_tsquery('simple'::regconfig, query) q
  where c.kind in ('upload','figma_frame') and c.labels is not null
    and c.deleted_at is null
    and c.search_words @@ q
    and (industry is null or c.labels->>'industry' = industry)
    and (email_type is null or c.labels->>'emailType' = email_type)
    and (stage is null or c.labels->>'sequenceRole' = stage)
    and (label_match is null or jsonb_typeof(label_match) <> 'object' or c.labels @> label_match)
    and (min_quality is null or (jsonb_typeof(c.labels->'designQuality') = 'number'
      and (c.labels->>'designQuality')::numeric >= min_quality))
  order by ts_rank_cd(c.search_words,q) desc,
    case when jsonb_typeof(c.labels->'designQuality') = 'number'
      then (c.labels->>'designQuality')::numeric else 0 end desc,
    c.created_at desc,c.id desc
  limit least(greatest(coalesce(max_rows,400),1),1000)
$$;
