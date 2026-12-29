-- FLOW-JOURNEY-001 (owner request of 29 Dec 2026): the Flows page shows how
-- many people are in each part of the customer journey. A stored read that
-- counted nobody (its time ran out, or it is older than the counting) kept
-- those numbers away for 12 hours. Such a read is now done again after 1
-- hour (`first` needs the whole order history); every other rule of the claim (20260914090134) stays the same.
-- The number is chosen at merge time (D24).

create or replace function public.claim_customer_insights_read(t uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare token uuid := gen_random_uuid(); claimed uuid;
begin
  perform private.require_insights_worker();
  if t is null or not exists (select 1 from public.tenants x where x.id = t and x.status = 'active') then
    return null;
  end if;
  insert into public.customer_insights as c (tenant_id, reading_since, claim_token, updated_at)
    values (t, now(), token, now())
    on conflict (tenant_id) do update set reading_since = now(), claim_token = excluded.claim_token, updated_at = now()
      where (c.reading_since is null or c.reading_since < now() - interval '3 minutes')
        and (c.read_at is null or c.read_at < now() - case
          when jsonb_typeof(c.insights #> '{people,first}') = 'number' then interval '12 hours'
          else interval '1 hour' end)
        and (c.failed_at is null or c.failed_at < now() - interval '15 minutes')
    returning c.claim_token into claimed;
  return claimed;
end $$;

revoke all on function public.claim_customer_insights_read(uuid) from public, anon, authenticated;
grant execute on function public.claim_customer_insights_read(uuid) to service_role;
