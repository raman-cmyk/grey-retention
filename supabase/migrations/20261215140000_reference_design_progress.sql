-- DES-V2-001: Designer v2 builds one design over several worker steps (the
-- plan, then the sections a few at a time). Every claim counts towards the
-- 16-claim limit, so a long design could be stopped by the limit while it
-- was still making real progress, sometimes in a state the owner can no
-- longer retry. A generating step that saved real progress (the plan, or
-- more finished sections) now starts the count again. The worker asks with
-- progressMade, and the database checks itself that the saved list of built
-- sections really grew (a new plan counts as growing from none to zero). It
-- can only grow to the number of reference sections, so the count still
-- stops a loop.
create or replace function public.save_reference_campaign_progress(campaign uuid,lease uuid,patch jsonb,release boolean default false) returns void
 language plpgsql security definer set search_path='' as $$
begin
 update public.reference_campaigns c set
 state=coalesce(patch->>'state',c.state), progress=coalesce(patch->>'progress',c.progress),
 available_at=coalesce((patch->>'available_at')::timestamptz,c.available_at),
 error=case when patch?'error' then patch->>'error' else c.error end,
 draft=case when patch?'draft' then patch->'draft' else c.draft end,
 checkpoint=coalesce(patch->'checkpoint',c.checkpoint),
 image_path=case when patch?'image_path' then patch->>'image_path' else c.image_path end,
 phone_path=case when patch?'phone_path' then patch->>'phone_path' else c.phone_path end,
 source_path=case when patch?'source_path' then patch->>'source_path' else c.source_path end,
 attempts=case when patch->'progressMade'='true'::jsonb
   and c.state='generating' and coalesce(patch->>'state','generating')='generating'
   and (case when jsonb_typeof(patch->'checkpoint'->'replica'->'designer'->'built')='array'
          then jsonb_array_length(patch->'checkpoint'->'replica'->'designer'->'built') else -1 end)
     > (case when jsonb_typeof(c.checkpoint->'replica'->'designer'->'built')='array'
          then jsonb_array_length(c.checkpoint->'replica'->'designer'->'built') else -1 end)
   then 0 else c.attempts end,
 lease_until=case when release then null else c.lease_until end,
 lease_token=case when release then null else c.lease_token end,updated_at=now()
 where c.id=campaign and c.lease_token=lease and c.lease_until>now();
 if not found then raise exception 'Job lease changed' using errcode='PT409';end if;
end $$;
revoke all on function public.save_reference_campaign_progress(uuid,uuid,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.save_reference_campaign_progress(uuid,uuid,jsonb,boolean) to service_role;
