-- Preserve the second identical deadline application in migration history.
-- The manual deployment verification overlapped the automatic main deployment.
-- Repeating this service-only function definition is intentional and idempotent.
-- Cover the bounded four-minute model call plus persistence; all other stages retain their lease.
create or replace function public.claim_reference_campaign(campaign uuid) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare c public.reference_campaigns;
begin
 select r.* into c from public.reference_campaigns r join public.tenants t on t.id=r.tenant_id and t.status='active'
 where (campaign is null or r.id=campaign) and r.state in ('capturing','generating','repairing','rendering','pushing','scheduling')
 and r.available_at<=now() and (r.lease_until is null or r.lease_until<now())
 and exists(select 1 from public.tenant_memberships m where m.tenant_id=r.tenant_id and m.profile_id=r.actor_id and m.role='owner' and m.status='active')
 order by r.updated_at limit 1 for update of r skip locked;
 if not found then return null;end if;
 if c.attempts>=16 then update public.reference_campaigns set state='unknown',progress='This job needs a status check',error='The retry limit was reached. Review this campaign before creating another copy.' where id=c.id;return null;end if;
 update public.reference_campaigns set lease_token=gen_random_uuid(),lease_until=now()+case when c.state in ('generating','repairing') then interval '5 minutes' else interval '3 minutes' end,attempts=attempts+1,updated_at=now() where id=c.id returning * into c;
 return to_jsonb(c);
end $$;

revoke all on function public.claim_reference_campaign(uuid) from public,anon,authenticated;
grant execute on function public.claim_reference_campaign(uuid) to service_role;
