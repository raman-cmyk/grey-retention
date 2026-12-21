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
select * from finish();
rollback;
