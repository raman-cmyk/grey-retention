-- Record separately metered five-minute Claude prompt cache writes.
create or replace function private.save_ai_accounting(source text, reservation uuid, report jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare k text; prev jsonb; settled bigint; ceiling bigint;
begin
  if source not in ('store','platform') or report is null or jsonb_typeof(report)<>'object'
    or report->'version' is distinct from '1'::jsonb
    or coalesce(report->>'agent','') !~ '^[a-z][a-z0-9-]{0,119}$'
    or coalesce(report->>'provider','') not in ('gemini','openai','anthropic','sample')
    or jsonb_typeof(report->'model') is distinct from 'string'
    or length(coalesce(report->>'model','')) not between 1 and 200
    or coalesce(report->>'billing','') not in ('usage','none','unknown')
    or coalesce(report->>'outcome','') not in ('ok','failed') then
    raise exception 'Valid AI accounting report required' using errcode='23514';
  end if;
  for k in select jsonb_object_keys(report) loop
    if k not in ('version','agent','provider','model','responseModel','promptVersion','priceVersion','billing','reportedCostMicro','inputTokens','outputTokens','cachedInputTokens','cacheWriteInputTokens','outcome','providerResponseId') then
      raise exception 'Unknown AI accounting field' using errcode='23514';
    end if;
  end loop;
  foreach k in array array['inputTokens','outputTokens','cachedInputTokens','cacheWriteInputTokens','reportedCostMicro'] loop
    if report ? k and report->k <> 'null'::jsonb then
      if jsonb_typeof(report->k)<>'number' or report->>k !~ '^[0-9]+$' or (report->>k)::numeric > 9007199254740991 then
        raise exception 'Valid AI usage amount required' using errcode='23514';
      end if;
    end if;
  end loop;
  if report->>'billing'='usage' and (jsonb_typeof(report->'inputTokens') is distinct from 'number'
    or jsonb_typeof(report->'outputTokens') is distinct from 'number') then
    raise exception 'Reported usage needs token counts' using errcode='23514';
  end if;
  if report ? 'cacheWriteInputTokens' and (
    report->>'provider'<>'anthropic' or report->>'billing'<>'usage'
    or jsonb_typeof(report->'cacheWriteInputTokens') is distinct from 'number'
    or (report->>'cacheWriteInputTokens')::numeric + coalesce((report->>'cachedInputTokens')::numeric,0) > (report->>'inputTokens')::numeric
  ) then
    raise exception 'Cache writes must be part of reported Claude input usage' using errcode='23514';
  end if;
  if report->>'billing'='unknown' then
    if coalesce(report->'reportedCostMicro','null'::jsonb)<>'null'::jsonb then
      raise exception 'Unknown billing has no reported cost' using errcode='23514';
    end if;
  elsif jsonb_typeof(report->'reportedCostMicro') is distinct from 'number'
     or (report->>'billing'='none' and (report->>'reportedCostMicro')::numeric<>0) then
    raise exception 'Known billing needs its reported cost' using errcode='23514';
  end if;
  foreach k in array array['responseModel','promptVersion','priceVersion','providerResponseId'] loop
    if report ? k and (jsonb_typeof(report->k)<>'string' or length(report->>k) not between 1 and 200) then
      raise exception 'Valid AI accounting version required' using errcode='23514';
    end if;
  end loop;
  if source='store' then
    select u.actual_micro,u.estimate_micro into settled,ceiling from public.usage_reservations u where u.id=reservation and u.state in ('reconciled','released');
  else
    select u.actual_micro,u.estimate_micro into settled,ceiling from private.platform_ai_usage u where u.id=reservation and u.state in ('reconciled','released');
  end if;
  if ceiling is null or settled is null
    or (report->>'billing'='none' and settled<>0)
    or (report->>'billing'='unknown' and settled<>ceiling)
    or (report->>'billing'='usage' and settled<>(report->>'reportedCostMicro')::bigint) then
    raise exception 'AI accounting must match settlement' using errcode='23514';
  end if;
  select a.report into prev from private.ai_call_accounting a
    where a.source=save_ai_accounting.source and a.reservation_id=reservation for update;
  if found then
    if prev is distinct from report then raise exception 'AI accounting identity changed' using errcode='PT409'; end if;
    return;
  end if;
  insert into private.ai_call_accounting(source,reservation_id,report) values(source,reservation,report);
end $$;
revoke all on function private.save_ai_accounting(text,uuid,jsonb) from public, anon, authenticated, service_role;
