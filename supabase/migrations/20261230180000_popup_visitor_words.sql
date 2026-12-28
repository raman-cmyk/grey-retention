-- POP-VISIT-301: a live popup can greet a visitor who came back, a customer
-- and someone leaving in their own words (`versions`). Same offer: a version
-- carries a picture of the popup only, never a reward.
alter function private.popup_payload_ok(uuid, jsonb) rename to popup_payload_ok_before_versions;

create function private.popup_payload_ok(t uuid, p jsonb) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v record;
begin
  if not private.popup_payload_ok_before_versions(t, p) then return false; end if;
  if p->'versions' is null or p->'versions' = 'null'::jsonb then return true; end if;
  if jsonb_typeof(p->'versions') <> 'object' then return false; end if;
  for v in select * from jsonb_each(p->'versions') loop
    if v.key not in ('returning', 'bought', 'leaving') or not private.popup_document_ok(v.value)
      or v.value - array['markup', 'styles'] <> '{}'::jsonb then
      return false;
    end if;
  end loop;
  return true;
end $$;
revoke all on function private.popup_payload_ok(uuid, jsonb) from public, anon, authenticated;
