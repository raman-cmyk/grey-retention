-- Store-specific admin diagnostics and cycle overrides. No new table grants.
create function public.admin_store_controls(store uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c public.package_cycles;
begin
  perform private.require_admin();
  if not exists(select 1 from public.tenants t where t.id=store) then return null; end if;
  select * into c from public.package_cycles x where x.tenant_id=store and x.state='active';
  return jsonb_build_object(
    'storeId',store,
    'brand',(select jsonb_build_object('name',b.brand_name,'domain',b.domain,'revision',b.revision,'approvedRevision',b.approved_revision) from public.brand_profiles b where b.tenant_id=store),
    'cycle',case when c.id is null then null else jsonb_build_object('id',c.id,'allocationMicro',c.allocation_micro,'dailyMicro',c.daily_micro,'usedMicro',c.used_micro,'reservedMicro',c.reserved_micro,'endsAt',c.ends_at,'emailLimit',nullif(c.snapshot->>'emails_per_month','')::integer,'emailsUsed',private.emails_started(store,c.created_at)) end,
    'jobs',(select coalesce(jsonb_agg(to_jsonb(j)),'[]'::jsonb) from (select id,kind,status,attempt,error_code as "errorCode",updated_at as "updatedAt" from public.job_runs where tenant_id=store order by updated_at desc,id limit 20) j),
    'notes',(select coalesce(jsonb_agg(to_jsonb(n)),'[]'::jsonb) from (select a.id,a.detail->>'note' as body,a.created_at as "createdAt",u.email as actor from public.admin_audit_events a left join auth.users u on u.id=a.actor_id where a.tenant_id=store and a.action='store_note_added' order by a.created_at desc,a.id desc limit 10)n)
  );
end $$;

create function public.admin_add_store_note(store uuid,note text) returns void
language plpgsql security definer set search_path = '' as $$
declare shop text; body text:=btrim(coalesce(note,''));
begin
  perform private.require_admin();
  if char_length(body) not between 3 and 2000 then raise exception 'Write a note of 3 to 2,000 characters' using errcode='23514'; end if;
  select t.name into shop from public.tenants t where t.id=store for update;
  if shop is null then raise exception 'Store unavailable' using errcode='PT409'; end if;
  perform private.admin_log('store_note_added',store,shop,jsonb_build_object('note',body));
end $$;

create function public.admin_set_store_limits(store uuid,cycle uuid,allocation bigint,daily bigint,email_limit integer,shown_allocation bigint,shown_daily bigint,shown_email_limit integer,reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.package_cycles; shop text; why text:=btrim(coalesce(reason,'')); used_emails integer;
begin
  perform private.require_admin(true);
  if allocation is null or allocation not between 10000 and 1000000000 or daily is null or daily not between 10000 and allocation
     or allocation%10000<>0 or daily%10000<>0
     or (email_limit is not null and email_limit not between 1 and 1000) or char_length(why) not between 3 and 300 then
    raise exception 'Check the limits and include a reason' using errcode='23514';
  end if;
  select t.name into shop from public.tenants t where t.id=store for update;
  if shop is null then raise exception 'Store unavailable' using errcode='PT409'; end if;
  select * into c from public.package_cycles x where x.tenant_id=store and x.id=cycle and x.state='active' for update;
  if c.id is null or c.ends_at<=now() then raise exception 'The cycle changed or ended. Reload the store.' using errcode='PT409'; end if;
  if c.allocation_micro is distinct from shown_allocation or c.daily_micro is distinct from shown_daily or nullif(c.snapshot->>'emails_per_month','')::integer is distinct from shown_email_limit then
    raise exception 'The limits changed elsewhere. Reload before saving.' using errcode='PT409';
  end if;
  if allocation<c.used_micro+c.reserved_micro then raise exception 'The allowance cannot be less than used and reserved AI.' using errcode='23514'; end if;
  used_emails:=private.emails_started(store,c.created_at);
  if email_limit is not null and email_limit<used_emails then raise exception 'The email limit cannot be less than emails already started.' using errcode='23514'; end if;
  update public.package_cycles x set allocation_micro=allocation,daily_micro=daily,
    snapshot=jsonb_set(x.snapshot,'{emails_per_month}',coalesce(to_jsonb(email_limit),'null'::jsonb)) where x.id=c.id;
  perform private.admin_log('store_limits_changed',store,shop,jsonb_build_object('cycle',c.id,'allocationMicro',allocation,'dailyMicro',daily,'emailLimit',email_limit,'previousAllocationMicro',c.allocation_micro,'previousDailyMicro',c.daily_micro,'previousEmailLimit',c.snapshot->'emails_per_month','reason',why));
end $$;

do $$ declare f text; begin
  foreach f in array array['public.admin_store_controls(uuid)','public.admin_add_store_note(uuid,text)','public.admin_set_store_limits(uuid,uuid,bigint,bigint,integer,bigint,bigint,integer,text)'] loop
    execute 'revoke all on function '||f||' from public,anon,service_role';
    execute 'grant execute on function '||f||' to authenticated';
  end loop;
end $$;
