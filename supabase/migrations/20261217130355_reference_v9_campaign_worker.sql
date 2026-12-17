-- GROS-REF-V9. Raw prompt bundles, staging pixels and attempt receipts are
-- server-only. Owners continue to read only their normal campaign previews.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('reference-v9-data','reference-v9-data',false,32000000,
 array['application/json','image/jpeg','image/png','image/webp'])
on conflict(id) do nothing;

-- Do not count successful stage handoffs as failed campaign attempts.
-- An unchanged or re-used receipt cannot reset the existing retry guard.
create function public.save_reference_v9_progress(campaign uuid,lease uuid,patch jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare old_count integer; next_count integer;
begin
 select coalesce((c.checkpoint->'v9'->>'completed')::integer,0) into old_count
 from public.reference_campaigns c where c.id=campaign and c.lease_token=lease
 and c.lease_until>now() and c.state='generating' and c.checkpoint->>'referenceEngine'='v9_html'
 for update;
 if not found then raise exception 'v9 campaign lease changed' using errcode='PT409';end if;
 next_count:=coalesce((patch->'checkpoint'->'v9'->>'completed')::integer,0);
 if next_count<=old_count
 or (patch->>'state') is distinct from 'generating'
 or (patch->'checkpoint'->>'referenceEngine') is distinct from 'v9_html' then
  raise exception 'v9 progress did not advance' using errcode='PT409';
 end if;
 perform public.save_reference_campaign_progress(campaign,lease,patch,true);
 update public.reference_campaigns c set attempts=0 where c.id=campaign;
end $$;
revoke all on function public.save_reference_v9_progress(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.save_reference_v9_progress(uuid,uuid,jsonb) to service_role;

-- The ordinary owner retry resets replica state. Retain the v9 source and
-- immutable engine identity so it cannot silently fall back to another engine.
create function private.keep_reference_v9_identity()
returns trigger language plpgsql set search_path='' as $$
begin
 if old.checkpoint->>'referenceEngine'='v9_html' then
  new.checkpoint:=new.checkpoint || '{"referenceEngine":"v9_html","autopilotHold":true}'::jsonb;
  if old.checkpoint->'v9Image'='true'::jsonb then
   new.checkpoint:=new.checkpoint || '{"v9Image":true}'::jsonb;
  end if;
 end if;
 return new;
end $$;
revoke all on function private.keep_reference_v9_identity() from public,anon,authenticated,service_role;
create trigger keep_reference_v9_identity before update of checkpoint on public.reference_campaigns
for each row execute function private.keep_reference_v9_identity();
