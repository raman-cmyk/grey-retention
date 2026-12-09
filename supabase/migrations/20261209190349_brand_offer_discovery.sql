-- BRAND-OFFERS-001: retain concrete promotions from site and email reads.
-- No new writable table or browser grant. The existing leased workers,
-- tenant locks, source ordering and RLS continue to govern writes.
-- Website promotion replacement is per successfully read URL; partial
-- email reads replace identical observations only, retaining other proven
-- offers from a historical message whose body was not reached this time.
alter table public.brand_findings drop constraint brand_findings_site_topics,
  add constraint brand_findings_site_topics check (source <> 'site' or topic in ('free_shipping','returns','guarantee','delivery_days','shipping','locale','price_band','offering','audience','tone','claim','contact','founder','promotion'));
alter table public.brand_findings drop constraint brand_findings_history_topics,
  add constraint brand_findings_history_topics check (source <> 'klaviyo_history' or topic in ('offering','audience','tone','claim','performance','promotion'));

create or replace function private.finding_value_ok(topic text, v jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare
  whole_days constant text := '^[0-9]{1,4}$';
  money constant text := '^[0-9]{1,7}(\.[0-9]{1,2})?$';
begin
  if jsonb_typeof(v) is distinct from 'object' or length(v::text) > 1000 then return false; end if;
  case topic
    when 'free_shipping' then
      if v->>'kind' in ('always','never') then return coalesce(v - 'kind' = '{}'::jsonb, false); end if;
      return coalesce(v->>'kind' = 'over' and jsonb_typeof(v->'amount') = 'number' and v->>'amount' ~ money
        and coalesce(v->>'currency', '') ~ '^[A-Z]{3}$' and v - 'kind' - 'amount' - 'currency' = '{}'::jsonb, false);
    when 'returns', 'guarantee' then
      return coalesce(jsonb_typeof(v->'days') = 'number' and v->>'days' ~ whole_days and (v->>'days')::integer <= 3650
        and v - 'days' = '{}'::jsonb, false);
    when 'delivery_days' then
      if jsonb_typeof(v->'min') is distinct from 'number' or jsonb_typeof(v->'max') is distinct from 'number'
        or v->>'min' !~ '^[0-9]{1,2}$' or v->>'max' !~ '^[0-9]{1,2}$' then return false; end if;
      return coalesce((v->>'min')::integer <= (v->>'max')::integer and (v->>'max')::integer <= 90
        and (not v ? 'region' or (jsonb_typeof(v->'region') = 'string' and length(v->>'region') between 2 and 60))
        and v - 'min' - 'max' - 'region' = '{}'::jsonb, false);
    when 'locale' then
      return coalesce(v->>'language', '') ~ '^[a-z]{2}$' and coalesce(v->>'currency', '') ~ '^[A-Z]{3}$'
        and v - 'language' - 'currency' = '{}'::jsonb;
    when 'price_band' then
      if jsonb_typeof(v->'min') is distinct from 'number' or jsonb_typeof(v->'max') is distinct from 'number'
        or v->>'min' !~ money or v->>'max' !~ money then return false; end if;
      return coalesce((v->>'min')::numeric <= (v->>'max')::numeric and coalesce(v->>'currency', '') ~ '^[A-Z]{3}$'
        and v - 'min' - 'max' - 'currency' = '{}'::jsonb, false);
    when 'claim' then
      return coalesce(v->>'subject' in ('brand','product')
        and (not v ? 'productId' or (jsonb_typeof(v->'productId') = 'string' and length(v->>'productId') between 1 and 100))
        and v - 'subject' - 'productId' = '{}'::jsonb, false);
    when 'review_platform' then
      return coalesce(jsonb_typeof(v->'name') = 'string' and length(v->>'name') between 2 and 60
        and jsonb_typeof(v->'verified') = 'boolean'
        and (not v ? 'rating' or (jsonb_typeof(v->'rating') = 'number' and (v->>'rating')::numeric between 0 and 5))
        and (not v ? 'count' or (jsonb_typeof(v->'count') = 'number' and v->>'count' ~ '^[0-9]{1,9}$'))
        and v - 'name' - 'verified' - 'rating' - 'count' = '{}'::jsonb, false);
    when 'promotion' then
      if v->>'kind' in ('amount','gift','bundle','shipping','bogo','multibuy','subscription','loyalty','referral','signup','sale','code') then return coalesce(v - 'kind' = '{}'::jsonb, false); end if;
      if v->>'kind' = 'percent_off' then
        return coalesce(jsonb_typeof(v->'percent') = 'number' and v->>'percent' ~ '^[0-9]{1,2}$'
          and (v->>'percent')::integer between 1 and 90 and v - 'kind' - 'percent' = '{}'::jsonb, false);
      end if;
      return coalesce(v->>'kind' = 'amount_off' and jsonb_typeof(v->'amount') = 'number' and v->>'amount' ~ money
        and (v->>'amount')::numeric > 0
        and coalesce(v->>'currency', '') ~ '^[A-Z]{3}$' and v - 'kind' - 'amount' - 'currency' = '{}'::jsonb, false);
    when 'landing_page' then
      return coalesce(jsonb_typeof(v->'url') = 'string' and length(v->>'url') <= 500
        and private.https_host(v->>'url') is not null and v - 'url' = '{}'::jsonb, false);
    when 'quotable_review' then
      -- A day, when given, is a real one.
      if v ? 'date' then
        if jsonb_typeof(v->'date') is distinct from 'string' or v->>'date' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return false; end if;
        begin
          if to_char(to_date(v->>'date', 'YYYY-MM-DD'), 'YYYY-MM-DD') <> v->>'date' then return false; end if;
        exception when others then
          return false;
        end;
      end if;
      return coalesce(jsonb_typeof(v->'author') = 'string' and v->>'author' ~ '[^[:space:]]' and length(v->>'author') <= 80
        and jsonb_typeof(v->'url') = 'string' and length(v->>'url') <= 500 and private.https_host(v->>'url') is not null
        and (not v ? 'rating' or (jsonb_typeof(v->'rating') = 'number' and v->>'rating' ~ '^[1-5]$'))
        and v - 'author' - 'url' - 'rating' - 'date' = '{}'::jsonb, false);
    when 'founder' then
      -- The founder's name and role as the page writes them; the note is the evidence's quote.
      return coalesce(jsonb_typeof(v->'name') = 'string' and v->>'name' ~ '[^[:space:]]' and length(v->>'name') <= 60
        and (not v ? 'role' or (jsonb_typeof(v->'role') = 'string' and v->>'role' ~ '[^[:space:]]' and length(v->>'role') <= 60))
        and v - 'name' - 'role' = '{}'::jsonb, false);
    when 'customer_photo' then
      -- A JPEG or PNG over https, the page it was read on, the product when named; never anyone's name or words.
      return coalesce(jsonb_typeof(v->'url') = 'string' and private.photo_url_ok(v->>'url')
        and jsonb_typeof(v->'page') = 'string' and length(v->>'page') <= 500 and private.https_host(v->>'page') is not null
        and (not v ? 'product' or (jsonb_typeof(v->'product') = 'string' and v->>'product' ~ '[^[:space:]]'
          and length(v->>'product') <= 120))
        and v - 'url' - 'page' - 'product' = '{}'::jsonb, false);
    when 'shipping', 'offering', 'audience', 'tone', 'contact', 'performance', 'angle', 'creative', 'review_theme', 'objection',
      'customer_words' then
      return coalesce(v = '{}'::jsonb, false);
    else
      return false;
  end case;
end $$;

create or replace function public.record_site_findings(job uuid, lease uuid, findings jsonb, pages jsonb, live boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  j public.job_runs; d text; f jsonb; n integer := 0; read_kinds text[]; saved text; own boolean;
  taken text[] := '{}'; fresh text[]; taken_urls text[] := '{}'; read_urls text[];
  kinds constant text[] := array['home','product','about','shipping','returns','faq','offers'];
begin
  j := private.onboarding_lease(job, lease);
  if j.kind <> 'brand.read_site' then raise exception 'Not a site reading job' using errcode = '23514'; end if;
  d := private.site_domain(j.input->>'domain');
  if d is null then raise exception 'Invalid site reading' using errcode = '23514'; end if;
  if live is null or jsonb_typeof(findings) is distinct from 'array' or jsonb_array_length(findings) > 400
    or jsonb_typeof(pages) is distinct from 'array' or jsonb_array_length(pages) > 12
    or exists (select 1 from jsonb_array_elements(pages) p
      where jsonb_typeof(p) <> 'object' or jsonb_typeof(p->'url') is distinct from 'string' or length(p->>'url') > 500
        or not private.on_site(coalesce(private.https_host(p->>'url'), ''), d)
        or not (coalesce(p->>'kind', '') = any(kinds)) or coalesce(p->>'state', '') not in ('read','skipped')
        or (p ? 'reason' and (jsonb_typeof(p->'reason') <> 'string' or p->>'reason' !~ '^[a-z_]{1,40}$'))
        or (p ? 'findings' and (jsonb_typeof(p->'findings') <> 'number' or p->>'findings' !~ '^[0-9]{1,3}$'))
        or (p ? 'offersOnly' and p->'offersOnly' is distinct from 'true'::jsonb)
        or p - 'url' - 'kind' - 'state' - 'reason' - 'findings' - 'offersOnly' <> '{}'::jsonb) then
    raise exception 'Invalid site reading' using errcode = '23514';
  end if;
  select coalesce(array_agg(distinct p->>'kind'), '{}') into read_kinds
    from jsonb_array_elements(pages) p where p->>'state' = 'read' and not coalesce((p->>'offersOnly')::boolean, false);
  select coalesce(array_agg(p->>'url'), '{}') into read_urls from jsonb_array_elements(pages) p where p->>'state' = 'read';
  for f in select * from jsonb_array_elements(findings) loop
    if jsonb_typeof(f) <> 'object' or jsonb_typeof(f->'topic') is distinct from 'string'
      or jsonb_typeof(f->'statement') is distinct from 'string'
      or jsonb_typeof(f->'confidence') is distinct from 'number' or (f->>'confidence')::numeric not between 0 and 1
      or coalesce(f->>'pass', '') not in ('sample','model','code')
      or (f->>'pass' = 'code' and (f->>'topic' <> 'promotion' or coalesce(f->>'model', '') <> ''))
      or (f ? 'model' and jsonb_typeof(f->'model') not in ('string','null'))
      or f - 'topic' - 'statement' - 'value' - 'evidence' - 'confidence' - 'pass' - 'model' <> '{}'::jsonb
      or jsonb_typeof(f->'evidence') is distinct from 'object' then
      raise exception 'Invalid finding' using errcode = '23514';
    end if;
    if not private.on_site(coalesce(private.https_host(f->'evidence'->>'url'), ''), d)
      or jsonb_typeof(f->'evidence'->'quote') is distinct from 'string' or length(f->'evidence'->>'quote') not between 1 and 300
      or (f->>'topic' <> 'promotion' and not (coalesce(f->'evidence'->>'page', '') = any(read_kinds)))
      or not (coalesce(f->'evidence'->>'page', '') = any(kinds))
      or (f->>'topic' = 'promotion' and not (coalesce(f->'evidence'->>'url', '') = any(read_urls)))
      or (f->'evidence') - 'url' - 'quote' - 'page' - 'whole' <> '{}'::jsonb
      -- The whole-sentence mark: on a founder's note from the About page only, and always on one.
      or (f->'evidence' ? 'whole') <> (f->>'topic' = 'founder')
      or (f->'evidence' ? 'whole' and (f->'evidence'->'whole' <> 'true'::jsonb or coalesce(f->'evidence'->>'page', '') <> 'about')) then
      raise exception 'Invalid finding' using errcode = '23514';
    end if;
  end loop;
  -- 1. The brand's website now, as the start functions write a job's
  -- domain: a read of another website is kept, already replaced.
  select private.site_domain(b.domain) into saved from public.brand_profiles b where b.tenant_id = j.tenant_id;
  own := saved is not null and j.input->>'domain' = saved;
  if own then
    -- 2. The kinds of page a newer read of this website has already read
    -- (the pages it recorded as read when it finished): this run's
    -- findings from them are kept, already replaced.
    select coalesce(array_agg(distinct p->>'kind'), '{}') into taken
      from public.job_runs r
        cross join lateral jsonb_array_elements(case when jsonb_typeof(r.checkpoint->'pages') = 'array'
          then r.checkpoint->'pages' else '[]'::jsonb end) p
      where r.tenant_id = j.tenant_id and r.kind = 'brand.read_site' and r.status = 'succeeded'
        and r.input->>'domain' = j.input->>'domain' and r.created_at > j.created_at
        -- Only a read whose findings were made current (one recorded
        -- before this rule was).
        and coalesce((r.checkpoint->>'current')::boolean, true)
        and jsonb_typeof(p) = 'object' and p->>'state' = 'read' and p->>'kind' = any(kinds)
        and not coalesce((p->>'offersOnly')::boolean, false);
    -- Promotions are replaced by actual page URL, preserving offers from a
    -- sibling offer/product page that failed or was not reached this run.
    select coalesce(array_agg(distinct p->>'url'), '{}') into taken_urls
      from public.job_runs r
        cross join lateral jsonb_array_elements(case when jsonb_typeof(r.checkpoint->'pages') = 'array' then r.checkpoint->'pages' else '[]'::jsonb end) p
      where r.tenant_id = j.tenant_id and r.kind = 'brand.read_site' and r.status = 'succeeded'
        and r.input->>'domain' = j.input->>'domain' and r.created_at > j.created_at
        and coalesce((r.checkpoint->>'current')::boolean, true) and p->>'state' = 'read';
    update public.brand_findings set superseded_at = now()
      where tenant_id = j.tenant_id and source = 'site' and topic = 'promotion' and superseded_at is null
        and evidence->>'url' = any(read_urls) and not (evidence->>'url' = any(taken_urls));
    -- The kinds only this run read since: it replaces the earlier findings from them.
    select coalesce(array_agg(k), '{}') into fresh from unnest(read_kinds) k where not (k = any(taken));
    if cardinality(fresh) > 0 then
      update public.brand_findings set superseded_at = now()
        where tenant_id = j.tenant_id and source = 'site' and superseded_at is null
          and topic <> 'promotion' and evidence->>'page' = any(fresh);
    end if;
    -- 3. Another website's findings are not this website's. A finding
    -- whose read names no domain is left as it is.
    update public.brand_findings b set superseded_at = now()
      from public.job_runs r
      where b.tenant_id = j.tenant_id and b.source = 'site' and b.superseded_at is null
        and r.tenant_id = b.tenant_id and r.id = b.run_id
        and r.input->>'domain' is not null and r.input->>'domain' <> j.input->>'domain';
  end if;
  insert into public.brand_findings(tenant_id, run_id, source, topic, statement, value, evidence, confidence, pass, model,
      superseded_at)
    select j.tenant_id, j.id, 'site', e->>'topic', e->>'statement', coalesce(e->'value', '{}'::jsonb), e->'evidence',
      round((e->>'confidence')::numeric, 2), e->>'pass', left(nullif(btrim(coalesce(e->>'model', '')), ''), 100),
      case when not own or (case when e->>'topic' = 'promotion' then e->'evidence'->>'url' = any(taken_urls) else e->'evidence'->>'page' = any(taken) end) then now() end
    from jsonb_array_elements(findings) e;
  get diagnostics n = row_count;
  update public.job_runs
    set status = 'succeeded', lease_token = null, lease_until = null, error_code = null, updated_at = now(),
        checkpoint = jsonb_build_object('pages', pages, 'findings', n, 'live', live, 'current', own)
    where id = j.id;
  return jsonb_build_object('findings', n, 'pages', jsonb_array_length(pages));
end $$;

create or replace function public.record_klaviyo_history(job uuid, lease uuid, snapshot jsonb, findings jsonb, summary jsonb, live boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  j public.job_runs; newer boolean; st text; n_findings integer := 0; topics text[];
  n_sent integer; n_scheduled integer; n_flows integer; n_audiences integer;
  keys constant text[] := array['currency','timezone','sendsPerWeek','usualSendTime','sent','scheduled','flows','audiences','flowsRead',
    'window','parts'];
  parts constant text[] := array['sent','scheduled','audiences','campaignReport','flows','flowReport','lists','segments'];
  sent_keys constant text[] := array['id','campaignId','name','subject','preview','sentAt','offer','collecting','abTest','strategy',
    'recipients','opens','clicks','orders','revenue','revenuePerRecipient','openRate','clickRate','unsubscribeRate'];
  scheduled_keys constant text[] := array['id','campaignId','subject','sendAt','date','audienceIds','offer'];
  flow_keys constant text[] := array['id','name','status','trigger','sends90d','orders90d','revenue90d'];
  audience_keys constant text[] := array['id','kind','name','active','starred','excludedOnly'];
begin
  j := private.onboarding_lease(job, lease);
  if j.kind <> 'brand.read_history' then raise exception 'Not a history reading job' using errcode = '23514'; end if;
  if live is null or live is distinct from (coalesce(j.input->>'mode', '') = 'live') then
    raise exception 'Invalid history reading' using errcode = '23514';
  end if;
  -- The sample account only for a synthetic brand, also when it is stored.
  if not live and not coalesce((select b.synthetic from public.brand_profiles b where b.tenant_id = j.tenant_id), false) then
    raise exception 'Invalid history reading' using errcode = '23514';
  end if;
  st := summary->>'state';
  if jsonb_typeof(summary) is distinct from 'object' or st is null or st not in ('ready','empty')
    or summary - 'state' - 'complete' - 'flowsRead' - 'reason' <> '{}'::jsonb
    or jsonb_typeof(summary->'complete') is distinct from 'boolean'
    or jsonb_typeof(summary->'flowsRead') is distinct from 'boolean'
    or (summary ? 'reason' and coalesce(summary->>'reason', '') !~ '^[a-z_]{1,40}$') then
    raise exception 'Invalid history summary' using errcode = '23514';
  end if;
  if jsonb_typeof(snapshot) is distinct from 'object' or not (snapshot ?& keys) or snapshot - keys <> '{}'::jsonb
    or length(snapshot::text) > 900000
    or coalesce(snapshot->>'currency', '') !~ '^[A-Z]{3}$'
    or jsonb_typeof(snapshot->'timezone') is distinct from 'string' or length(snapshot->>'timezone') not between 1 and 60
    or jsonb_typeof(snapshot->'sendsPerWeek') is distinct from 'number' or (snapshot->>'sendsPerWeek')::numeric not between 0 and 50
    or coalesce(jsonb_typeof(snapshot->'usualSendTime'), 'missing') not in ('string','null')
    or (jsonb_typeof(snapshot->'usualSendTime') = 'string' and snapshot->>'usualSendTime' !~ '^([01][0-9]|2[0-3]):00$')
    or jsonb_typeof(snapshot->'sent') is distinct from 'array' or jsonb_array_length(snapshot->'sent') > 300
    or jsonb_typeof(snapshot->'scheduled') is distinct from 'array' or jsonb_array_length(snapshot->'scheduled') > 300
    or jsonb_typeof(snapshot->'flows') is distinct from 'array' or jsonb_array_length(snapshot->'flows') > 100
    or jsonb_typeof(snapshot->'audiences') is distinct from 'array' or jsonb_array_length(snapshot->'audiences') > 120
    or jsonb_typeof(snapshot->'flowsRead') is distinct from 'boolean'
    or (snapshot->>'flowsRead')::boolean is distinct from (summary->>'flowsRead')::boolean
    or (not (snapshot->>'flowsRead')::boolean and jsonb_array_length(snapshot->'flows') > 0)
    or snapshot->'window' is distinct from '{"sentDays": 365, "sentCap": 300, "flowDays": 90}'::jsonb
    or jsonb_typeof(snapshot->'parts') is distinct from 'object' or not ((snapshot->'parts') ?& parts)
    or (snapshot->'parts') - parts <> '{}'::jsonb
    or exists (select 1 from jsonb_each(snapshot->'parts') x where jsonb_typeof(x.value) <> 'boolean')
    -- Each sent email: its own keys, an id, a time, words of bounded length,
    -- flags, and results that are whole, money or rates (or unknown).
    or exists (select 1 from jsonb_array_elements(snapshot->'sent') e
      where jsonb_typeof(e) <> 'object' or not (e ?& sent_keys) or e - sent_keys <> '{}'::jsonb
        or jsonb_typeof(e->'id') is distinct from 'string' or e->>'id' !~ '^[A-Za-z0-9]{1,64}$'
        or coalesce(jsonb_typeof(e->'campaignId'), 'missing') not in ('string','null')
        or (jsonb_typeof(e->'campaignId') = 'string' and e->>'campaignId' !~ '^[A-Za-z0-9]{1,64}$')
        or exists (select 1 from unnest(array['name','subject','preview']) k
          where coalesce(jsonb_typeof(e->k), 'missing') not in ('string','null') or length(e->>k) > 300)
        or jsonb_typeof(e->'sentAt') is distinct from 'string' or private.safe_time(e->>'sentAt') is null
        or exists (select 1 from unnest(array['offer','collecting','abTest']) k where jsonb_typeof(e->k) is distinct from 'boolean')
        or coalesce(e->>'strategy', '') not in ('static','local','optimized')
        or exists (select 1 from unnest(array['recipients','opens','clicks','orders']) k
          where coalesce(jsonb_typeof(e->k), 'missing') not in ('number','null')
            or (jsonb_typeof(e->k) = 'number' and e->>k !~ '^[0-9]{1,9}$'))
        or exists (select 1 from unnest(array['revenue','revenuePerRecipient']) k
          where coalesce(jsonb_typeof(e->k), 'missing') not in ('number','null')
            or (jsonb_typeof(e->k) = 'number' and (e->>k)::numeric not between 0 and 100000000))
        or exists (select 1 from unnest(array['openRate','clickRate','unsubscribeRate']) k
          where coalesce(jsonb_typeof(e->k), 'missing') not in ('number','null')
            or (jsonb_typeof(e->k) = 'number' and (e->>k)::numeric not between 0 and 1)))
    or (select count(distinct e->>'id') from jsonb_array_elements(snapshot->'sent') e) <> jsonb_array_length(snapshot->'sent')
    -- Each scheduled email: a real day, its audiences, whether it is an offer.
    or exists (select 1 from jsonb_array_elements(snapshot->'scheduled') e
      where jsonb_typeof(e) <> 'object' or not (e ?& scheduled_keys) or e - scheduled_keys <> '{}'::jsonb
        or jsonb_typeof(e->'id') is distinct from 'string' or e->>'id' !~ '^[A-Za-z0-9]{1,64}$'
        or coalesce(jsonb_typeof(e->'campaignId'), 'missing') not in ('string','null')
        or (jsonb_typeof(e->'campaignId') = 'string' and e->>'campaignId' !~ '^[A-Za-z0-9]{1,64}$')
        or coalesce(jsonb_typeof(e->'subject'), 'missing') not in ('string','null') or length(e->>'subject') > 300
        or jsonb_typeof(e->'sendAt') is distinct from 'string' or private.safe_time(e->>'sendAt') is null
        or jsonb_typeof(e->'date') is distinct from 'string'
        or private.safe_time((e->>'date') || 'T00:00:00Z') is null or (e->>'date') !~ '^\d{4}-\d{2}-\d{2}$'
        or to_char(((e->>'date') || 'T00:00:00Z')::timestamptz at time zone 'UTC', 'YYYY-MM-DD') <> e->>'date'
        or jsonb_typeof(e->'audienceIds') is distinct from 'array' or jsonb_array_length(e->'audienceIds') > 50
        or exists (select 1 from jsonb_array_elements(e->'audienceIds') a
          where jsonb_typeof(a) <> 'string' or a #>> '{}' !~ '^[A-Za-z0-9]{1,64}$')
        or jsonb_typeof(e->'offer') is distinct from 'boolean')
    or (select count(distinct e->>'id') from jsonb_array_elements(snapshot->'scheduled') e) <> jsonb_array_length(snapshot->'scheduled')
    -- Each flow: its results whole and money, or unknown.
    or exists (select 1 from jsonb_array_elements(snapshot->'flows') e
      where jsonb_typeof(e) <> 'object' or not (e ?& flow_keys) or e - flow_keys <> '{}'::jsonb
        or jsonb_typeof(e->'id') is distinct from 'string' or e->>'id' !~ '^[A-Za-z0-9]{1,64}$'
        or jsonb_typeof(e->'name') is distinct from 'string' or length(e->>'name') not between 1 and 200
        or jsonb_typeof(e->'status') is distinct from 'string' or length(e->>'status') > 20
        or coalesce(jsonb_typeof(e->'trigger'), 'missing') not in ('string','null') or length(e->>'trigger') > 40
        or exists (select 1 from unnest(array['sends90d','orders90d']) k
          where coalesce(jsonb_typeof(e->k), 'missing') not in ('number','null')
            or (jsonb_typeof(e->k) = 'number' and e->>k !~ '^[0-9]{1,9}$'))
        or coalesce(jsonb_typeof(e->'revenue90d'), 'missing') not in ('number','null')
        or (jsonb_typeof(e->'revenue90d') = 'number' and (e->>'revenue90d')::numeric not between 0 and 100000000))
    or (select count(distinct e->>'id') from jsonb_array_elements(snapshot->'flows') e) <> jsonb_array_length(snapshot->'flows')
    -- Each list or segment.
    or exists (select 1 from jsonb_array_elements(snapshot->'audiences') e
      where jsonb_typeof(e) <> 'object' or not (e ?& audience_keys) or e - audience_keys <> '{}'::jsonb
        or jsonb_typeof(e->'id') is distinct from 'string' or e->>'id' !~ '^[A-Za-z0-9]{1,64}$'
        or coalesce(e->>'kind', '') not in ('list','segment')
        or jsonb_typeof(e->'name') is distinct from 'string' or length(e->>'name') not between 1 and 200
        or exists (select 1 from unnest(array['active','starred','excludedOnly']) k where jsonb_typeof(e->k) is distinct from 'boolean'))
    or (select count(distinct e->>'id') from jsonb_array_elements(snapshot->'audiences') e) <> jsonb_array_length(snapshot->'audiences')
    or (st = 'empty') <> (jsonb_array_length(snapshot->'sent') = 0 and jsonb_array_length(snapshot->'scheduled') = 0) then
    raise exception 'Invalid history' using errcode = '23514';
  end if;
  -- The findings: the topics a history can state, each citing Klaviyo;
  -- code counts (performance), a model or the sample rules put it in words.
  if jsonb_typeof(findings) is distinct from 'array' or jsonb_array_length(findings) > 400
    or (st = 'empty' and jsonb_array_length(findings) > 0)
    or exists (select 1 from jsonb_array_elements(findings) f
      where jsonb_typeof(f) <> 'object' or f - 'topic' - 'statement' - 'value' - 'evidence' - 'confidence' - 'pass' - 'model' <> '{}'::jsonb
        or coalesce(f->>'topic', '') not in ('performance','offering','tone','audience','promotion')
        or jsonb_typeof(f->'statement') is distinct from 'string'
        or jsonb_typeof(f->'confidence') is distinct from 'number' or (f->>'confidence')::numeric not between 0 and 1
        or coalesce(f->>'pass', '') not in ('sample','model','code')
        or (f->>'pass' = 'sample') = live
        or (f->>'pass' = 'code' and (f->>'topic' not in ('performance','promotion') or coalesce(f->>'model', '') <> ''))
        or (f->>'pass' = 'model' and coalesce(btrim(f->>'model'), '') = '')
        or (f ? 'model' and coalesce(jsonb_typeof(f->'model'), 'missing') not in ('string','null'))
        or jsonb_typeof(f->'evidence') is distinct from 'object' or (f->'evidence') - 'ref' <> '{}'::jsonb
        or coalesce(f->'evidence'->>'ref', '') !~ '^klaviyo:(campaigns|audiences|flows|campaign:[A-Za-z0-9]{1,64})$'
        or (f->>'topic' = 'promotion' and not exists (select 1 from jsonb_array_elements(snapshot->'sent') e where 'klaviyo:campaign:' || (e->>'id') = f->'evidence'->>'ref'))) then
    raise exception 'Invalid finding' using errcode = '23514';
  end if;
  n_sent := jsonb_array_length(snapshot->'sent');
  n_scheduled := jsonb_array_length(snapshot->'scheduled');
  n_flows := jsonb_array_length(snapshot->'flows');
  n_audiences := jsonb_array_length(snapshot->'audiences');
  newer := exists (select 1 from public.klaviyo_history h join public.job_runs r on r.tenant_id = h.tenant_id and r.id = h.run_id
    where h.tenant_id = j.tenant_id and h.state in ('ready','empty') and r.created_at > j.created_at);
  if not newer then
    insert into public.klaviyo_history as h (tenant_id, run_id, state, snapshot, sent, scheduled, flows, audiences, flows_read,
        complete, reason, live, read_at, updated_at)
      values (j.tenant_id, j.id, st, snapshot, n_sent, n_scheduled, n_flows, n_audiences, (summary->>'flowsRead')::boolean,
        (summary->>'complete')::boolean, summary->>'reason', live, now(), now())
      on conflict (tenant_id) do update set run_id = excluded.run_id, state = excluded.state, snapshot = excluded.snapshot,
        sent = excluded.sent, scheduled = excluded.scheduled, flows = excluded.flows, audiences = excluded.audiences,
        flows_read = excluded.flows_read, complete = excluded.complete, reason = excluded.reason, live = excluded.live,
        read_at = excluded.read_at, updated_at = now();
    select coalesce(array_agg(distinct e->>'topic'), '{}') into topics from jsonb_array_elements(findings) e;
    update public.brand_findings set superseded_at = now()
      where tenant_id = j.tenant_id and source = 'klaviyo_history' and superseded_at is null
        and (st = 'empty' or (topic <> 'promotion' and topic = any(topics))
          or (topic = 'promotion' and exists (select 1 from jsonb_array_elements(findings) e
            where e->>'topic' = 'promotion' and e->'evidence'->>'ref' = brand_findings.evidence->>'ref'
              and e->>'statement' = brand_findings.statement)));
  end if;
  insert into public.brand_findings(tenant_id, run_id, source, topic, statement, value, evidence, confidence, pass, model,
      superseded_at)
    select j.tenant_id, j.id, 'klaviyo_history', e->>'topic', e->>'statement', coalesce(e->'value', '{}'::jsonb), e->'evidence',
      round((e->>'confidence')::numeric, 2), e->>'pass', left(nullif(btrim(coalesce(e->>'model', '')), ''), 100),
      case when newer then now() end
    from jsonb_array_elements(findings) e;
  get diagnostics n_findings = row_count;
  update public.job_runs
    set status = 'succeeded', lease_token = null, lease_until = null, error_code = null, updated_at = now(),
        checkpoint = jsonb_build_object('state', st, 'sent', n_sent, 'scheduled', n_scheduled, 'flows', n_flows,
          'audiences', n_audiences, 'findings', n_findings, 'complete', summary->'complete',
          'flowsRead', summary->'flowsRead', 'live', live, 'newer', newer)
    where id = j.id;
  return jsonb_build_object('sent', n_sent, 'scheduled', n_scheduled, 'findings', n_findings, 'newer', newer);
end $$;
revoke all on function private.finding_value_ok(text, jsonb) from public, anon, authenticated;
revoke all on function public.record_site_findings(uuid, uuid, jsonb, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.record_site_findings(uuid, uuid, jsonb, jsonb, boolean) to service_role;
revoke all on function public.record_klaviyo_history(uuid, uuid, jsonb, jsonb, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.record_klaviyo_history(uuid, uuid, jsonb, jsonb, jsonb, boolean) to service_role;
