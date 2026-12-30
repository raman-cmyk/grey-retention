begin;
select no_plan();
select ok((select relrowsecurity from pg_class where oid='public.campaign_moves'::regclass),'moves enforce RLS');
select ok(not has_table_privilege('authenticated','public.campaign_moves','INSERT'),'browser cannot forge a move');
select ok(not has_table_privilege('authenticated','public.campaign_moves','UPDATE'),'browser cannot confirm a move');
select ok(not has_function_privilege('authenticated','public.begin_campaign_move(uuid,uuid,text,text,text,text,timestamptz,timestamptz)','execute'),'browser cannot skip the checks of a move');
select ok(not has_function_privilege('authenticated','public.save_campaign_move(uuid,uuid,jsonb)','execute'),'browser cannot settle a move');
select ok(not has_function_privilege('anon','public.place_campaign(uuid,text,text,date,timestamptz)','execute'),'anonymous cannot place a campaign');

create temp table times as select date_trunc('minute',now()+interval '10 days') as old_at,date_trunc('minute',now()+interval '14 days') as new_at;
grant select on times to authenticated,service_role;
insert into public.reference_campaigns(id,tenant_id,actor_id,request_key,reference_id,timezone,state,send_at,edits,checkpoint)
 select '00000000-0000-4000-8000-000000003301','00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',gen_random_uuid(),
 gen_random_uuid(),(select timezone from public.tenants where id='00000000-0000-4000-8000-000000000101'),'scheduled',old_at,
 '{"subject":"Hi","preview":"","links":[],"date":"2020-01-01","time":"10:00","audience":"Seg1","occurrence":"later"}',
 '{"scheduleStarted":true,"delivery":{"campaignId":"C01","messageId":"M01"}}' from times;

-- Days kept in GROS only.
set local role authenticated;
select set_config('request.jwt.claim.role','authenticated',true);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
select lives_ok($$select public.place_campaign('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000003399-0','plan',current_date+3)$$,'owner moves an idea');
select lives_ok($$select public.place_campaign('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000003399-0','plan',current_date+4)$$,'and moves it again');
select is((select day from public.campaign_moves),current_date+4,'the last day counts');
select throws_ok($$select public.place_campaign('00000000-0000-4000-8000-000000000101','klaviyo-M01','plan',current_date+4)$$,'23514',null,'a Klaviyo campaign is not an idea');
select throws_ok($$select public.place_campaign('00000000-0000-4000-8000-000000000101','klaviyo-M01',null,current_date+4)$$,'23514',null,'a kind is needed');
select throws_ok($$select public.place_campaign('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000003301','build',current_date+4,now()+interval '4 days')$$,'42501',null,'only a build of his own moves');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',true);
select throws_ok($$select public.place_campaign('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000003399-0','plan',current_date+5)$$,'42501',null,'staff cannot move campaigns');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',true);
select is((select count(*)::integer from public.campaign_moves),0,'a foreign owner reads no moves');
select throws_ok($$select public.place_campaign('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000003399-0','plan',current_date+5)$$,'42501',null,'a foreign owner cannot move them');

-- One scheduled campaign, moved in Klaviyo.
set local role service_role;
select set_config('request.jwt.claim.role','service_role',true);
create function pg_temp.begin_move(card text default '00000000-0000-4000-8000-000000003301',kind text default 'reference',message text default 'M01',at timestamptz default null) returns uuid language sql as $$
 select public.begin_campaign_move('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',card,kind,'C01',message,(select old_at from times),coalesce(at,(select new_at from times))) $$;
select throws_ok($$select pg_temp.begin_move(at=>now()+interval '1 minute')$$,'23514',null,'a passed time is refused');
select throws_ok($$select pg_temp.begin_move(message=>'M99')$$,'PT409',null,'another message is refused');
select throws_ok($$select pg_temp.begin_move(card=>'klaviyo-M02',kind=>'provider',message=>'M02',at=>(select old_at+interval '1 minute' from times))$$,'23514',null,'an occupied day is refused');
select lives_ok($$select pg_temp.begin_move()$$,'a move begins');
select is((select state||':'||(available_at='infinity')::text from public.reference_campaigns where id='00000000-0000-4000-8000-000000003301'),'scheduling:true','no other worker takes the campaign while it moves');
select is((select edits->>'date' from public.reference_campaigns where id='00000000-0000-4000-8000-000000003301'),
 (select to_char(new_at at time zone (select timezone from public.tenants where id='00000000-0000-4000-8000-000000000101'),'YYYY-MM-DD') from times),'the saved day follows');
select ok((select not edits ? 'occurrence' from public.reference_campaigns where id='00000000-0000-4000-8000-000000003301'),'an old clock change choice is dropped');
select is((select public.claim_reference_campaign('00000000-0000-4000-8000-000000003301')),null,'the design worker leaves it alone');
select throws_ok($$select pg_temp.begin_move()$$,'PT409',null,'one move at a time');

-- The day it moves to is taken, and a delete waits for the end of the move.
reset role;
select throws_ok($$insert into public.reference_campaigns(tenant_id,actor_id,request_key,reference_id,timezone,state,send_at)
 select '00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',gen_random_uuid(),gen_random_uuid(),'UTC','pushing',new_at from times$$,'23514',null,'nothing else goes to the new day meanwhile');
set local role authenticated;
select set_config('request.jwt.claim.role','authenticated',true);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
select throws_ok($$select public.remove_campaign_list_item('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000003301','local')$$,'PT409',null,'a moving campaign cannot be deleted by its card');
select throws_ok($$select public.remove_campaign_list_item('00000000-0000-4000-8000-000000000101','klaviyo-M01','provider','C01','M01')$$,'PT409',null,'nor by its Klaviyo campaign');
set local role service_role;
select set_config('request.jwt.claim.role','service_role',true);
create temp table lease as select public.claim_campaign_move() as m;
select is((select m->>'state' from lease),'reverting','the worker claims the move');
select is(public.claim_campaign_move(),null,'a second worker gets nothing');
select throws_ok($$select public.save_campaign_move((select (m->>'id')::uuid from lease),gen_random_uuid(),'{"state":"moved"}')$$,'PT409',null,'a foreign lease cannot settle it');
select lives_ok($$select public.save_campaign_move((select (m->>'id')::uuid from lease),(select (m->>'lease_token')::uuid from lease),'{"state":"stopped","reverted":false,"error":"No"}')$$,'a refusal ends the move');
select is((select state||':'||(send_at=(select old_at from times))::text||':'||(edits->>'date') from public.reference_campaigns where id='00000000-0000-4000-8000-000000003301'),'scheduled:true:2020-01-01','it keeps its old day');

select pg_temp.begin_move();
update lease set m=public.claim_campaign_move();
select public.save_campaign_move((select (m->>'id')::uuid from lease),(select (m->>'lease_token')::uuid from lease),'{"state":"moved"}');
select is((select state||':'||(send_at=(select new_at from times))::text from public.reference_campaigns where id='00000000-0000-4000-8000-000000003301'),'scheduled:true','a confirmed move is scheduled for the new time');
select is((select state from public.campaign_moves where card_id='00000000-0000-4000-8000-000000003301'),'moved','and is kept');

reset role;
update public.reference_campaigns set send_at=(select old_at from times) where id='00000000-0000-4000-8000-000000003301';
set local role service_role;
select pg_temp.begin_move();
update lease set m=public.claim_campaign_move();
select public.save_campaign_move((select (m->>'id')::uuid from lease),(select (m->>'lease_token')::uuid from lease),'{"state":"stopped","reverted":true,"error":"Draft"}');
select is((select state||':'||(send_at is null)::text||':'||(checkpoint ? 'scheduleStarted')::text||':'||(checkpoint->>'autopilotHold')||':'||error from public.reference_campaigns where id='00000000-0000-4000-8000-000000003301'),'ready:true:false:true:Draft','a draft in Klaviyo is a draft here, and autopilot leaves it');
reset role;
-- A written email that already has a delivery job: its kept day, the job's day
-- and the day autopilot looks at stay the same.
insert into public.strategy_runs(id,tenant_id,start_on,state,pulse,offer_pick,plan,created_by) values
 ('00000000-0000-4000-8000-000000003310','00000000-0000-4000-8000-000000000101',current_date,'planned','{"offers":[]}','{"mode":"auto"}','{"slots":[{"date":"2099-01-01","time":"10:00","emailType":"launch"}]}','00000000-0000-4000-8000-000000000001');
insert into public.email_builds(id,tenant_id,run_id,slot,state,step,sample_draft,email,klaviyo_campaign_id,created_by) values
 ('00000000-0000-4000-8000-000000003311','00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000003310',0,'drafted','push',false,'{"plannedSendAt":"2020-01-01T10:00:00Z","sample":false}','C11','00000000-0000-4000-8000-000000000001');
insert into public.build_delivery_jobs(tenant_id,actor_id,build_id,state,send_at,timezone,campaign_id,message_id,snapshot_email,snapshot_push)
 values('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000003311','ready',now()+interval '20 days','UTC','C11','M11','{}','{}');
insert into public.campaign_controls(tenant_id,actor_id,mode,revision) values('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001','autopilot',5)
 on conflict(tenant_id) do update set actor_id=excluded.actor_id,mode='autopilot',revision=5;
-- AUTOPILOT-001: the owner called this email final.
insert into public.autopilot_items(tenant_id,actor_id,source,answer,card_id,title,version) values('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001','draft','final','00000000-0000-4000-8000-000000003311','Launch',private.autopilot_version('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000003311'));
create function pg_temp.candidates() returns integer language sql as $$select jsonb_array_length(public.auto_build_candidates('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',5))$$;
set local role service_role;
select is(pg_temp.candidates(),0,'autopilot skips an email whose day passed');
set local role authenticated;
select set_config('request.jwt.claim.role','authenticated',true);
select lives_ok($$select public.place_campaign('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000003311','build',current_date+25,date_trunc('minute',now()+interval '25 days'))$$,'a written email with a job moves');
select is((select to_at from public.campaign_moves where card_id='00000000-0000-4000-8000-000000003311'),(select send_at from public.build_delivery_jobs where build_id='00000000-0000-4000-8000-000000003311'),'the kept day is the day of the job');
set local role service_role;
select set_config('request.jwt.claim.role','service_role',true);
select is(pg_temp.candidates(),1,'autopilot takes it for its new day');
reset role;
update public.build_delivery_jobs set state='scheduled',send_at=date_trunc('minute',now()+interval '27 days') where build_id='00000000-0000-4000-8000-000000003311';
select is((select to_at from public.campaign_moves where card_id='00000000-0000-4000-8000-000000003311'),(select send_at from public.build_delivery_jobs where build_id='00000000-0000-4000-8000-000000003311'),'a later schedule replaces the kept day');
set local role service_role;
select lives_ok($$select public.begin_campaign_move('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000003311','build','C11','M11',date_trunc('minute',now()+interval '27 days'),date_trunc('minute',now()+interval '29 days'))$$,'a scheduled email moves in Klaviyo');
update lease set m=public.claim_campaign_move();
select public.save_campaign_move((select (m->>'id')::uuid from lease),(select (m->>'lease_token')::uuid from lease),'{"state":"unknown","error":"Check"}');
select is((select state||':'||(send_at=date_trunc('minute',now()+interval '29 days'))::text from public.build_delivery_jobs where build_id='00000000-0000-4000-8000-000000003311'),'unknown:true','an unconfirmed move asks for a check');
reset role;
select * from finish();
rollback;
