alter table public.client_design_assets drop constraint client_design_assets_role_check;
alter table public.client_design_assets add constraint client_design_assets_role_check
  check (role in ('catalog','generated','lifestyle','design'));
alter table public.client_design_assets add column uploaded_at timestamptz;
alter table public.client_design_assets add constraint client_design_artwork_has_no_product
  check (role<>'design' or (product_id is null and source_photo_id is null));

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('client-design-upload','client-design-upload',false,6000000,
  array['image/png','image/jpeg','image/webp','image/svg+xml'])
on conflict(id) do nothing;

create function public.client_design_complete_upload(t uuid,actor uuid,job uuid,p_lease uuid,asset uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform private.require_service();
  if not private.client_design_owner(t,actor) then
    raise exception 'Workspace owner required' using errcode='42501';
  end if;
  perform 1 from public.client_design_jobs where id=job and tenant_id=t and worker=actor
    and lease=p_lease and lease_until>now() and status in ('claimed','qa_failed','needs_you') for update;
  if not found then raise exception 'Claim this job first' using errcode='PT409';end if;
  update public.client_design_assets set uploaded_at=coalesce(uploaded_at,now())
    where job_id=job and id=asset and role='design' and source_url like 'upload:%';
  if not found then raise exception 'Upload not found' using errcode='PT409';end if;
end $$;
revoke all on function public.client_design_complete_upload(uuid,uuid,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.client_design_complete_upload(uuid,uuid,uuid,uuid,uuid) to service_role;
