-- ANGLE-005. An email that is marked to be read again still has the angle,
-- offer and holiday of its earlier read. When the reader then gives no usable
-- answer three times, the email is read for good without an angle, as
-- `miss_email_angles` always said: the earlier tags must not stay on it.
-- Same command, same rights. No angle and no owner's decision is touched.
create or replace function public.miss_email_angles(t uuid, message_ids text[])
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  perform private.require_service();
  if message_ids is null or cardinality(message_ids) not between 1 and 50 then
    raise exception 'Invalid emails' using errcode = '23514';
  end if;
  perform 1 from public.tenants where id = t for no key update;
  if not found then raise exception 'Workspace unavailable' using errcode = '42501'; end if;
  update public.klaviyo_campaigns c
    set angle_tries = c.angle_tries + 1,
        angle_read_at = case when c.angle_tries >= 2 then now() end,
        angle_id = case when c.angle_tries < 2 then c.angle_id end,
        angle_offer = case when c.angle_tries < 2 then c.angle_offer end,
        angle_holiday = case when c.angle_tries < 2 then c.angle_holiday end
    where c.tenant_id = t and c.message_id = any(message_ids)
      and c.status = 'sent' and c.angle_read_at is null;
  get diagnostics n = row_count;
  return n;
end $$;
