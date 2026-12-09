begin;
select plan(29);

-- No direct browser writes or cross-tenant access are introduced.
select ok((select relrowsecurity from pg_class where oid='public.brand_findings'::regclass), 'finding RLS remains enabled');
select ok(not has_table_privilege('authenticated','public.brand_findings','insert'), 'members cannot insert findings');
select ok(not has_function_privilege('authenticated','public.record_site_findings(uuid,uuid,jsonb,jsonb,boolean)','execute'), 'site writes remain worker only');
select ok(not has_function_privilege('authenticated','public.record_klaviyo_history(uuid,uuid,jsonb,jsonb,jsonb,boolean)','execute'), 'history writes remain worker only');
select ok(private.finding_value_ok('promotion','{"kind":"shipping"}'), 'conditional shipping wording can be retained');
select ok(private.finding_value_ok('promotion','{"kind":"subscription"}'), 'subscription incentive');
select ok(private.finding_value_ok('promotion','{"kind":"loyalty"}'), 'rewards incentive');
select ok(private.finding_value_ok('promotion','{"kind":"bogo"}'), 'buy one get one');
select ok(not private.finding_value_ok('promotion','{"kind":"shipping","invented":true}'), 'unknown structured promises refused');
select ok(not private.finding_value_ok('promotion','{"kind":"invented"}'), 'unknown kind refused');

insert into public.job_runs(id,tenant_id,kind,idempotency_key,input,status,lease_token,lease_until,created_by)
values ('00000000-0000-4000-8000-00000000ab01','00000000-0000-4000-8000-000000000101','brand.read_site','offer-test-1','{"domain":"cedar-lane.example"}','running','00000000-0000-4000-8000-00000000aaaa',now()+interval '1 minute','00000000-0000-4000-8000-000000000001');
create function pg_temp.promo(url text default 'https://cedar-lane.example/collections/bundles') returns jsonb language sql as $$
select jsonb_build_array(jsonb_build_object('topic','promotion','statement','Bundle and save','value','{"kind":"bundle"}'::jsonb,
 'evidence',jsonb_build_object('url',url,'quote','Bundle and save','page','offers'),'confidence',1,'pass','code','model',null))
$$;
create function pg_temp.pages() returns jsonb language sql as $$
select '[{"url":"https://cedar-lane.example/collections/bundles","kind":"offers","state":"read"}]'::jsonb
$$;
create function pg_temp.record(findings jsonb default pg_temp.promo()) returns jsonb language sql as $$
select public.record_site_findings('00000000-0000-4000-8000-00000000ab01','00000000-0000-4000-8000-00000000aaaa',findings,pg_temp.pages(),true)
$$;
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select throws_ok($$select pg_temp.record(pg_temp.promo('https://other.example/collections/bundles'))$$,'23514',null,'evidence must remain on the brand site');
select throws_ok($$select pg_temp.record(pg_temp.promo('https://cedar-lane.example/collections/unread'))$$,'23514',null,'evidence must cite an actually read URL');
select throws_ok($$select pg_temp.record(jsonb_set(pg_temp.promo(),'{0,topic}','"tone"'))$$,'23514',null,'code cannot manufacture other brand facts');
select lives_ok($$select pg_temp.record()$$,'the leased worker stores a linked offer-page promotion');
reset role;
select is((select count(*)::integer from public.brand_findings where run_id='00000000-0000-4000-8000-00000000ab01' and topic='promotion'),1,'promotion retained once');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select is((select count(*)::integer from public.brand_findings where run_id='00000000-0000-4000-8000-00000000ab01'),1,'owner can read the offer');
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000004","role":"authenticated"}',true);
select is((select count(*)::integer from public.brand_findings where run_id='00000000-0000-4000-8000-00000000ab01'),0,'another tenant cannot read it');
reset role;


-- A code-only refresh must not erase model facts or offers on an unread sibling.
insert into public.brand_findings(tenant_id,run_id,source,topic,statement,value,evidence,confidence,pass)
values ('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-00000000ab01','site','tone','Warm and direct.','{}',
 '{"url":"https://cedar-lane.example/collections/bundles","quote":"Warm and direct.","page":"offers"}',0.9,'sample'),
 ('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-00000000ab01','site','promotion','Free mug with purchase.','{"kind":"gift"}',
 '{"url":"https://cedar-lane.example/pages/rewards","quote":"Free mug with purchase.","page":"offers"}',1,'code');
update public.job_runs set status='running',lease_token='00000000-0000-4000-8000-00000000aaaa',lease_until=now()+interval '1 minute'
 where id='00000000-0000-4000-8000-00000000ab01';
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select lives_ok($$select public.record_site_findings('00000000-0000-4000-8000-00000000ab01','00000000-0000-4000-8000-00000000aaaa',pg_temp.promo(),jsonb_set(pg_temp.pages(),'{0,offersOnly}','true'),true)$$,'code-only offer refresh succeeds');
reset role;
select is((select count(*)::integer from public.brand_findings where tenant_id='00000000-0000-4000-8000-000000000101' and statement='Warm and direct.' and superseded_at is null),1,'earlier general facts remain current');
select is((select count(*)::integer from public.brand_findings where tenant_id='00000000-0000-4000-8000-000000000101' and statement='Free mug with purchase.' and superseded_at is null),1,'offer on an unread sibling page remains current');
select is((select count(*)::integer from public.brand_findings where tenant_id='00000000-0000-4000-8000-000000000101' and statement='Bundle and save' and superseded_at is null),1,'a reread page replaces its own promotion once');

-- History promotions must cite an actual sent message in this snapshot.
create function pg_temp.snap(extra jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('currency','USD','timezone','America/Los_Angeles','sendsPerWeek',1.3,'usualSendTime','11:00',
    'sent',jsonb_build_array(jsonb_build_object('id','MsgA02','campaignId','CmpA02','name','20% off','subject','20% off knitwear',
      'preview',null,'sentAt','2026-11-05T18:00:00.000Z','offer',true,'collecting',false,'abTest',false,'strategy','static',
      'recipients',2380,'opens',1050,'clicks',210,'orders',31,'revenue',3120,
      'revenuePerRecipient',1.31,'openRate',0.4412,'clickRate',0.0882,'unsubscribeRate',0.002)),
    'scheduled',jsonb_build_array(jsonb_build_object('id','MsgS01','campaignId','CmpS01','subject','Winter layers',
      'sendAt','2026-11-13T18:00:00.000Z','date','2026-11-13','audienceIds',jsonb_build_array('SegEng90'),'offer',false)),
    'flows',jsonb_build_array(jsonb_build_object('id','FlwCart','name','Abandoned cart','status','live','trigger','Metric',
      'sends90d',1020,'orders90d',52,'revenue90d',5350.5)),
    'audiences',jsonb_build_array(jsonb_build_object('id','SegEng90','kind','segment','name','Engaged 90 days','active',true,'starred',true,
      'excludedOnly',false)),
    'flowsRead',true,
    'window',jsonb_build_object('sentDays',365,'sentCap',300,'flowDays',90),
    'parts',jsonb_build_object('sent',true,'scheduled',true,'audiences',true,'campaignReport',true,'flows',true,'flowReport',true,
      'lists',true,'segments',true)) || extra
$$;
insert into public.job_runs(id,tenant_id,kind,idempotency_key,input,status,lease_token,lease_until,created_by)
values ('00000000-0000-4000-8000-00000000ab02','00000000-0000-4000-8000-000000000101','brand.read_history','offer-history-test','{"mode":"live"}','running','00000000-0000-4000-8000-00000000aaaa',now()+interval '1 minute','00000000-0000-4000-8000-000000000001');
create function pg_temp.history_promo(ref text default 'klaviyo:campaign:MsgA02') returns jsonb language sql as $$
select jsonb_build_array(jsonb_build_object('topic','promotion','statement','20% off knitwear','value','{"kind":"percent_off","percent":20}'::jsonb,
 'evidence',jsonb_build_object('ref',ref),'confidence',1,'pass','code','model',null))
$$;
create function pg_temp.record_history(findings jsonb default pg_temp.history_promo()) returns jsonb language sql as $$
select public.record_klaviyo_history('00000000-0000-4000-8000-00000000ab02','00000000-0000-4000-8000-00000000aaaa',pg_temp.snap(),findings,
 '{"state":"ready","complete":true,"flowsRead":true}',true)
$$;
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select throws_ok($$select pg_temp.record_history(pg_temp.history_promo('klaviyo:campaign:OtherMessage'))$$,'23514',null,'cannot attach an offer to an unknown message');
select throws_ok($$select pg_temp.record_history(pg_temp.history_promo('klaviyo:campaigns'))$$,'23514',null,'an offer needs exact message evidence');
select throws_ok($$select pg_temp.record_history(jsonb_set(pg_temp.history_promo(),'{0,value,percent}','200'))$$,'23514',null,'invalid offer values refused');
select lives_ok($$select pg_temp.record_history()$$,'the worker stores a proven email promotion');
reset role;
select is((select count(*)::integer from public.brand_findings where run_id='00000000-0000-4000-8000-00000000ab02' and topic='promotion'),1,'email promotion is retained');
select is((select value->>'kind' from public.brand_findings where run_id='00000000-0000-4000-8000-00000000ab02'),'percent_off','structured discount retained');


-- A partial subject read does not erase a different proven body incentive.
insert into public.brand_findings(tenant_id,run_id,source,topic,statement,value,evidence,confidence,pass)
values ('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-00000000ab02','klaviyo_history','promotion','Free mug with purchase.','{"kind":"gift"}',
 '{"ref":"klaviyo:campaign:MsgA02"}',1,'code');
update public.job_runs set status='running',lease_token='00000000-0000-4000-8000-00000000aaaa',lease_until=now()+interval '1 minute'
 where id='00000000-0000-4000-8000-00000000ab02';
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select lives_ok($$select pg_temp.record_history()$$,'a later partial history read succeeds');
reset role;
select is((select count(*)::integer from public.brand_findings where tenant_id='00000000-0000-4000-8000-000000000101' and source='klaviyo_history' and statement='Free mug with purchase.' and superseded_at is null),1,'other proven offers from that message survive');

select * from finish();
rollback;
