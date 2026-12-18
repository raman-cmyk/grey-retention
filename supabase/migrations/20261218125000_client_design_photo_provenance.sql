alter table public.product_galleries add column shopify_manifest jsonb;
alter table public.brand_photo_checks add column promotional_words jsonb, add column is_uniform boolean;
alter table public.client_design_assets add column source_photo_id text;

create or replace function public.sync_client_photo_gallery(t uuid,product uuid,manifest jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare num integer; batch integer;
begin
  perform private.require_service();
  if jsonb_typeof(manifest->'photos') is distinct from 'array' or jsonb_array_length(manifest->'photos')>250 then
    raise exception 'A Shopify gallery must provide up to 250 image records';
  end if;
  perform 1 from public.products p where p.tenant_id=t and p.id=product and p.retired_at is null for update;
  if not found then raise exception 'Catalog product unavailable';end if;
  num:=jsonb_array_length(manifest->'photos');
  for batch in 0..greatest(0, (num-1)/20) loop
    perform public.queue_gallery_photo_checks(t,product,coalesce((
      select jsonb_agg(x.value) from jsonb_array_elements(manifest->'photos') with ordinality x(value, position)
      where position>batch*20 and position<=(batch+1)*20
    ),'[]'::jsonb));
  end loop;
  -- Existing checks may predate callout transcription and blank detection.
  if exists(select 1 from public.product_galleries g where g.tenant_id=t and g.product_id=product and g.shopify_manifest is null) then
    update public.brand_photo_checks c set detail_at=null,detail_attempts=0
    where c.tenant_id=t and c.status='done' and c.checked_by='model'
      and c.is_uniform is null and c.detail_lease is null
      and c.url in (select x->>'url' from jsonb_array_elements(manifest->'photos') x);
  end if;
  update public.product_galleries g set shopify_manifest=manifest,photos=least(99,num),read_at=now()
  where g.tenant_id=t and g.product_id=product;
end $$;
revoke all on function public.sync_client_photo_gallery(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.sync_client_photo_gallery(uuid,uuid,jsonb) to service_role;

drop function public.client_design_add_asset(uuid,uuid,uuid,uuid,uuid,text,text,text,uuid);
create or replace function public.client_design_add_asset(
 t uuid,actor uuid,job uuid,p_lease uuid,p_asset uuid,p_source text,p_path text,p_role text,p_product uuid,p_source_photo text default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare asset public.client_design_assets;
begin
  perform private.require_service();
  if not private.client_design_owner(t,actor) then raise exception 'Workspace owner required' using errcode='42501'; end if;
  perform 1 from public.client_design_jobs where id=job and tenant_id=t and worker=actor and lease=p_lease
    and lease_until>now() and status in ('claimed','qa_failed','needs_you') for update;
  if not found then raise exception 'Claim this job first' using errcode='PT409';end if;
  if p_path<>t::text||'/'||job::text||'/'||p_asset::text then raise exception 'Asset path mismatch';end if;
  select * into asset from public.client_design_assets where job_id=job and source_url=p_source and role=p_role;
  if found then
    if asset.product_id is distinct from p_product or asset.source_photo_id is distinct from p_source_photo then
      raise exception 'This asset already has different product provenance' using errcode='PT409';
    end if;
    return to_jsonb(asset);
  end if;
  if (select count(*) from public.client_design_assets where job_id=job)>=30 then raise exception 'Asset limit reached';end if;
  insert into public.client_design_assets(job_id,id,source_url,path,role,product_id,source_photo_id)
  values(job,p_asset,p_source,p_path,p_role,p_product,p_source_photo) returning * into asset;
  return to_jsonb(asset);
end $$;


revoke all on function public.client_design_add_asset(uuid,uuid,uuid,uuid,uuid,text,text,text,uuid,text) from public,anon,authenticated;
grant execute on function public.client_design_add_asset(uuid,uuid,uuid,uuid,uuid,text,text,text,uuid,text) to service_role;

create or replace function public.finish_photo_check(t uuid, address text, lease uuid, result jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.brand_photo_checks; d jsonb;
begin
  perform private.require_service();
  select * into c from public.brand_photo_checks where tenant_id = t and url = address for update;
  if not found or c.status <> 'checking' or c.lease_token is distinct from lease or c.lease_until <= now() then
    raise exception 'Photo check lease unavailable' using errcode = 'PT409';
  end if;
  if jsonb_typeof(result) is distinct from 'object'
    or jsonb_typeof(result->'hasText') is distinct from 'boolean'
    or jsonb_typeof(result->'hasBadgesOrArrows') is distinct from 'boolean'
    or jsonb_typeof(result->'hasWatermark') is distinct from 'boolean'
    or jsonb_typeof(result->'textCoverage') is distinct from 'number'
    or jsonb_typeof(result->'focalX') is distinct from 'number'
    or jsonb_typeof(result->'focalY') is distinct from 'number'
    or coalesce(result->>'type', '') not in ('lifestyle', 'product', 'infographic', 'cutout', 'logo', 'collage')
    or coalesce(result->>'checkedBy', '') not in ('model', 'sample')
    or (result ? 'model' and (jsonb_typeof(result->'model') <> 'string' or length(result->>'model') not between 1 and 80))
  then
    raise exception 'Invalid photo check' using errcode = '23514';
  end if;
  if (result->>'textCoverage')::numeric not between 0 and 1
    or (result->>'focalX')::numeric not between 0 and 1
    or (result->>'focalY')::numeric not between 0 and 1
  then
    raise exception 'Invalid photo check' using errcode = '23514';
  end if;
  d := private.photo_detail(result);
  update public.brand_photo_checks set
    status = 'done', lease_token = null, lease_until = null,
    promotional_words = case when jsonb_typeof(result->'promotionalWords')='array' then result->'promotionalWords' else promotional_words end,
    is_uniform = coalesce((result->>'uniform')::boolean,false),
    has_text = (result->>'hasText')::boolean,
    text_coverage = round((result->>'textCoverage')::numeric, 3),
    photo_type = result->>'type',
    has_badges_or_arrows = (result->>'hasBadgesOrArrows')::boolean,
    has_watermark = (result->>'hasWatermark')::boolean,
    focal_x = round((result->>'focalX')::numeric, 3),
    focal_y = round((result->>'focalY')::numeric, 3),
    checked_by = result->>'checkedBy',
    model = result->>'model',
    checked_at = now(), error_code = null,
    kind = case when d is null then kind else d->>'kind' end,
    people = case when d is null then people else (d->>'people')::boolean end,
    plain_background = case when d is null then plain_background else (d->>'plain')::boolean end,
    crop_safe = case when d is null then crop_safe else (d->>'crop')::boolean end,
    width = case when d is null then width else coalesce((d->>'width')::integer, width) end,
    height = case when d is null then height else coalesce((d->>'height')::integer, height) end,
    about = case when d is null then about else coalesce(d->>'about', about) end,
    detail_at = case when d is null or result->>'checkedBy' <> 'model' then detail_at else now() end
  where tenant_id = t and url = address;
end $$;
create or replace function public.finish_photo_detail(t uuid, address text, lease uuid, result jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.brand_photo_checks; d jsonb;
begin
  perform private.require_service();
  select * into c from public.brand_photo_checks where tenant_id = t and url = address for update;
  if not found or lease is null or c.detail_lease is null or c.detail_lease is distinct from lease
    or c.detail_lease_until <= now() or c.status <> 'done' then
    raise exception 'Photo detail lease unavailable' using errcode = 'PT409';
  end if;
  d := private.photo_detail(result);
  if d is null or result->>'checkedBy' is distinct from 'model'
    or jsonb_typeof(result->'hasText') is distinct from 'boolean'
    or jsonb_typeof(result->'hasBadgesOrArrows') is distinct from 'boolean'
    or jsonb_typeof(result->'hasWatermark') is distinct from 'boolean'
    or jsonb_typeof(result->'textCoverage') is distinct from 'number'
    or jsonb_typeof(result->'focalX') is distinct from 'number'
    or jsonb_typeof(result->'focalY') is distinct from 'number'
    or coalesce(result->>'type', '') not in ('lifestyle', 'product', 'infographic', 'cutout', 'logo', 'collage')
    or (result ? 'model' and (jsonb_typeof(result->'model') <> 'string' or length(result->>'model') not between 1 and 80))
  then
    raise exception 'Invalid photo detail' using errcode = '23514';
  end if;
  if (result->>'textCoverage')::numeric not between 0 and 1
    or (result->>'focalX')::numeric not between 0 and 1
    or (result->>'focalY')::numeric not between 0 and 1
  then
    raise exception 'Invalid photo detail' using errcode = '23514';
  end if;
  update public.brand_photo_checks set
    detail_lease = null, detail_lease_until = null,
    promotional_words = case when jsonb_typeof(result->'promotionalWords')='array' then result->'promotionalWords' else promotional_words end,
    is_uniform = coalesce((result->>'uniform')::boolean,false),
    has_text = (result->>'hasText')::boolean,
    text_coverage = round((result->>'textCoverage')::numeric, 3),
    photo_type = result->>'type',
    has_badges_or_arrows = (result->>'hasBadgesOrArrows')::boolean,
    has_watermark = (result->>'hasWatermark')::boolean,
    focal_x = round((result->>'focalX')::numeric, 3),
    focal_y = round((result->>'focalY')::numeric, 3),
    model = case when result ? 'model' then result->>'model' else model end, checked_at = now(),
    kind = d->>'kind', people = (d->>'people')::boolean, plain_background = (d->>'plain')::boolean,
    crop_safe = (d->>'crop')::boolean,
    width = coalesce((d->>'width')::integer, width), height = coalesce((d->>'height')::integer, height),
    about = coalesce(d->>'about', about), detail_at = now()
  where tenant_id = t and url = address;
end $$;
