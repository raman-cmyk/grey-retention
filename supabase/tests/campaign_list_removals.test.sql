begin;
select no_plan();

insert into public.reference_campaigns(id,tenant_id,actor_id,request_key,reference_id,timezone,state,checkpoint)
values ('00000000-0000-4000-8000-000000002222','00000000-0000-4000-8000-000000000101',
  '00000000-0000-4000-8000-000000000001',gen_random_uuid(),gen_random_uuid(),'UTC','scheduled',
  '{"delivery":{"campaignId":"FixtureCampaign","messageId":"FixtureMessage"}}');
insert into public.campaigns(id,tenant_id,created_by,title,channel,timezone,planned_at,delivery_state)
values ('00000000-0000-4000-8000-000000002223','00000000-0000-4000-8000-000000000101',
  '00000000-0000-4000-8000-000000000001','Fixture sent campaign','email_design','UTC',now(),'sent');
insert into public.reference_campaigns(id,tenant_id,actor_id,request_key,reference_id,timezone,state,checkpoint)
values ('00000000-0000-4000-8000-000000002224','00000000-0000-4000-8000-000000000101',
  '00000000-0000-4000-8000-000000000001',gen_random_uuid(),gen_random_uuid(),'UTC','unknown',
  '{"replica":{"inFlight":true}}'),
  ('00000000-0000-4000-8000-000000002225','00000000-0000-4000-8000-000000000101',
  '00000000-0000-4000-8000-000000000001',gen_random_uuid(),gen_random_uuid(),'UTC','unknown',
  '{"scheduleStarted":true,"delivery":{"campaignId":"FixtureCampaign2","messageId":"FixtureMessage2"}}');

set local role authenticated;
select set_config('request.jwt.claim.role','authenticated',true);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',true);
select throws_ok($$select public.remove_campaign_list_item('00000000-0000-4000-8000-000000000101','fixture-card','local')$$,'42501',null,'staff cannot delete a campaign');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
select is(public.remove_campaign_list_item('00000000-0000-4000-8000-000000000101','fixture-card','local'),'removed','local drafts can be removed');
select is(public.remove_campaign_list_item('00000000-0000-4000-8000-000000000101','fixture-card','local'),'removed','retry does not insert another removal');
select throws_ok($$select public.remove_campaign_list_item('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000002223','campaign')$$,'P0001',null,'sent campaigns stay protected');
select is(public.remove_campaign_list_item('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000002222','reference'),'pending','scheduled campaign waits for pullback');
select is((select state from public.reference_campaigns where id='00000000-0000-4000-8000-000000002222'),'pulling_back','removal uses the real pullback queue');
select is(public.remove_campaign_list_item('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000002224','reference'),'removed','design that stalled before Klaviyo can be deleted');
select throws_ok($$select public.remove_campaign_list_item('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000002225','reference')$$,'P0001',null,'uncertain Klaviyo schedule still needs a status check');
select ok(not has_table_privilege('authenticated','public.campaign_list_removals','UPDATE'),'browser cannot confirm a provider cancellation');
reset role;

set local role service_role;
select set_config('request.jwt.claim.role','service_role',true);
select lives_ok($$select public.finish_reference_pullback('00000000-0000-4000-8000-000000002222',
  (public.claim_reference_campaign('00000000-0000-4000-8000-000000002222')->>'lease_token')::uuid,
  'FixtureCampaign','FixtureMessage')$$,'worker confirms the exact provider campaign after pullback');
select is((select state from public.campaign_list_removals where card_id='00000000-0000-4000-8000-000000002222'),'removed','confirmation finishes the persisted removal');
reset role;
select throws_ok($$update public.reference_campaigns set state='scheduling' where id='00000000-0000-4000-8000-000000002222'$$,'PT409',null,'removed campaign cannot be scheduled again');

-- KLV-DEL-001: deleted in Klaviyo, so deleted here too.
insert into public.reference_campaigns(id,tenant_id,actor_id,request_key,reference_id,timezone,state,checkpoint,created_at)
select ('00000000-0000-4000-8000-00000000223'||n)::uuid,'00000000-0000-4000-8000-000000000101',
  '00000000-0000-4000-8000-000000000001',gen_random_uuid(),gen_random_uuid(),'UTC',case n when 1 then 'scheduled' else 'unknown' end,
  jsonb_build_object('delivery',jsonb_build_object('campaignId','Gone'||n,'messageId','GoneMessage'||n)),now()+interval '1 day'
from generate_series(1,3) n;
insert into public.campaign_list_removals(tenant_id,card_id,actor_id,kind,state,provider_campaign_id,cancelled_schedule,error)
values ('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000002232','00000000-0000-4000-8000-000000000001','reference','blocked','Gone2',true,'Klaviyo did not confirm the pullback.');
insert into public.campaign_list_removals(tenant_id,card_id,actor_id,kind,state,provider_campaign_id,message_id,cancelled_schedule,asked_at)
select '00000000-0000-4000-8000-000000000101',card,'00000000-0000-4000-8000-000000000001','provider','blocked',campaign,campaign||'M',true,asked
from (values ('klaviyo-draft','Draft1',now()+interval '1 day'),('klaviyo-old','Old1',null),('klaviyo-gone','Kept1',now()+interval '1 day'),('klaviyo-switch','Switch1',now()+interval '1 day')) v(card,campaign,asked);
select ok(not has_function_privilege('authenticated','public.settle_klaviyo_removal(uuid,text,text,text,boolean)','EXECUTE'),'browser cannot say a campaign is gone from Klaviyo');
set local role service_role;
select set_config('request.jwt.claim.role','service_role',true);
select is(public.settle_klaviyo_removal('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000002231','reference','Other',true),false,'another Klaviyo campaign settles nothing');
select is(public.settle_klaviyo_removal('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000002231','reference','Gone1',false),false,'a draft nobody asked to delete stays');
select is(public.settle_klaviyo_removal('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000002231','reference','Gone1',true),true,'a scheduled campaign gone from Klaviyo is deleted here');
select is((select state||':'||error from public.campaign_list_removals where card_id='00000000-0000-4000-8000-000000002231'),'removed:deleted_in_klaviyo','the reason is kept for the owner');
select is((select state from public.reference_campaigns where id='00000000-0000-4000-8000-000000002231'),'failed','its day is free again');
select is(public.settle_klaviyo_removal('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000002231','reference','Gone1',true),false,'settling twice does nothing');
select is(public.settle_klaviyo_removal('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000002232','reference','Gone2',true),true,'a delete Klaviyo did not confirm finishes');
select is((select state from public.campaign_list_removals where card_id='00000000-0000-4000-8000-000000002232'),'removed','the blocked delete is done');
select is(public.settle_klaviyo_removal('00000000-0000-4000-8000-000000000101','klaviyo-draft','provider','Draft1',false),true,'a delete finishes once Klaviyo has a draft');
select ok((select state='removed' and error is null from public.campaign_list_removals where card_id='klaviyo-draft'),'a draft is not told as deleted in Klaviyo');
select is(public.settle_klaviyo_removal('00000000-0000-4000-8000-000000000101','klaviyo-old','provider','Old1',true),false,'a delete with no time proves nothing');
select is(public.settle_klaviyo_removal('00000000-0000-4000-8000-000000000101','klaviyo-gone','provider','Kept1',true),true,'a Klaviyo campaign the owner asked to delete is gone');
reset role;
insert into public.workspace_connections(tenant_id,provider,status,fixture_account,connected_at)
values ('00000000-0000-4000-8000-000000000101','klaviyo','connected','Fixture account',now()+interval '2 days')
on conflict(tenant_id,provider) do update set connected_at=excluded.connected_at;
set local role service_role;
select is(public.settle_klaviyo_removal('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000002233','reference','Gone3',true),false,'after connecting again, a missing campaign is not taken for deleted');
select is(public.settle_klaviyo_removal('00000000-0000-4000-8000-000000000101','klaviyo-switch','provider','Switch1',true),false,'nor one the owner asked to delete before connecting again');
reset role;
select * from finish();
rollback;
