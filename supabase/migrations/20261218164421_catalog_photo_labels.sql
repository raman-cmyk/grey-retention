-- Keep the visual label with the original photo check. The Shopify gallery
-- remains the authority for product and variant IDs.
alter table public.brand_photo_checks
  add column catalog_label jsonb check (
    catalog_label is null or (
      jsonb_typeof(catalog_label) = 'object'
      and coalesce(catalog_label->'version' = '1'::jsonb, false)
      and coalesce(catalog_label->>'origin', '') in ('model', 'review')
    )
  );

grant select (catalog_label) on public.brand_photo_checks to authenticated;

create function private.build_catalog_photo_label(result jsonb)
returns jsonb language sql stable set search_path = '' as $$
  select case when
    result->>'checkedBy' = 'model'
    and jsonb_typeof(result->'visualLabel') = 'object'
    and result #>> '{visualLabel,view}' in ('front', 'angled', 'back_or_side', 'detail', 'in_use', 'group', 'other')
    and result #>> '{visualLabel,packaging}' in ('clear', 'partial', 'absent')
    and jsonb_typeof(result #> '{visualLabel,packagingText}') = 'array'
    and jsonb_typeof(result #> '{visualLabel,otherProducts}') = 'boolean'
    and jsonb_typeof(result->'promotionalWords') = 'array'
    and jsonb_typeof(result->'kind') = 'string'
    and jsonb_typeof(result->'about') = 'string'
  then jsonb_build_object(
    'version', 1,
    'origin', 'model',
    'recordedAt', now(),
    'kind', result->'kind',
    'description', result->'about',
    'view', result #> '{visualLabel,view}',
    'packaging', result #> '{visualLabel,packaging}',
    'packagingText', result #> '{visualLabel,packagingText}',
    'otherProducts', result #> '{visualLabel,otherProducts}',
    'promotionalWords', result->'promotionalWords',
    'hasBadgesOrArrows', result->'hasBadgesOrArrows',
    'hasWatermark', result->'hasWatermark',
    'blank', coalesce(result->'uniform', 'false'::jsonb)
  ) end;
$$;

revoke all on function private.build_catalog_photo_label(jsonb) from public, anon, authenticated;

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
    catalog_label = case when catalog_label->>'origin' = 'review' then catalog_label
      else coalesce(private.build_catalog_photo_label(result), catalog_label) end,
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
    catalog_label = case when catalog_label->>'origin' = 'review' then catalog_label
      else coalesce(private.build_catalog_photo_label(result), catalog_label) end,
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
