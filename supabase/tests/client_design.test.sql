begin;
select no_plan();
create temporary table cd_fixture(k text primary key,v uuid not null);
grant all on cd_fixture to authenticated,service_role;
select ok((select relrowsecurity from pg_class where oid='public.client_design_jobs'::regclass),'the client queue has RLS');
select ok(not has_table_privilege('authenticated','public.client_design_credentials','SELECT'),'ordinary sessions cannot read connector tokens');
select ok(not has_function_privilege('authenticated','public.client_design_claim(uuid,uuid,uuid,uuid,jsonb)','execute'),'only the scoped server may claim connector work');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claim.role','authenticated',true);
insert into cd_fixture values('job',public.begin_client_design_campaign('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000001111','00000000-0000-4000-8000-000000001112'));
select is(public.begin_client_design_campaign('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000001111','00000000-0000-4000-8000-000000001112'),(select v from cd_fixture where k='job'),'repeated selection creates one design');
select is((select checkpoint->>'referenceEngine' from public.reference_campaigns where id=(select v from cd_fixture where k='job')),'client_claude','normal Steal entry pins the client connector');
select is((select available_at::text from public.reference_campaigns where id=(select v from cd_fixture where k='job')),'infinity','client job is unavailable to the paid GROS worker');
insert into cd_fixture values('problem',public.begin_client_design_campaign('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000001121','00000000-0000-4000-8000-000000001112'));
reset role;

set local role service_role;
select set_config('request.jwt.claim.role','service_role',true);
select is((select status from public.client_design_jobs where id=(select v from cd_fixture where k='job')),'queued','the new campaign contains one claimable job');
select is(public.claim_reference_campaign((select v from cd_fixture where k='job')),null::jsonb,'an old GROS worker cannot claim this design');
select throws_ok($$select public.client_design_claim('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000005',(select v from cd_fixture where k='job'),'00000000-0000-4000-8000-000000001113','{"version":"v1","text":"Fixture"}')$$,'42501',null,'staff cannot claim from the connector');
select is(public.client_design_claim('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',(select v from cd_fixture where k='job'),'00000000-0000-4000-8000-000000001113','{"version":"v1","text":"Fixture"}')->>'status','claimed','an owner can claim the queued job');
select is(public.client_design_claim('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',(select v from cd_fixture where k='job'),'00000000-0000-4000-8000-000000001113','{"version":"v2","text":"Changed"}')#>>'{playbook,version}','v1','the same request returns its pinned playbook');
select throws_ok($$select public.client_design_claim('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',(select v from cd_fixture where k='job'),'00000000-0000-4000-8000-000000001114','{"version":"v1","text":"Fixture"}')$$,'PT409',null,'another run from the same owner cannot steal the active lease');
select is(public.client_design_submit('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',(select v from cd_fixture where k='job'),'00000000-0000-4000-8000-000000001113',1,repeat('a',64),'{}','{"passed":false,"issues":[{"message":"Use the correct price"}]}',null,null)->>'status','qa_failed','a failed QA submission stays with Claude');
select is((select state from public.reference_campaigns where id=(select v from cd_fixture where k='job')),'generating','failed QA does not publish a campaign draft');
select is(public.client_design_submit('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',(select v from cd_fixture where k='job'),'00000000-0000-4000-8000-000000001113',2,repeat('b',64),'{}','{"passed":true,"issues":[]}','{"subject":"Gift ideas","preview":"View the collection","html":"<p>Store content</p>","links":[]}', '00000000-0000-4000-8000-000000000101/'||(select v::text from cd_fixture where k='job')||'/review.jpg')->>'status','awaiting_approval','passed QA persists a review-only artifact');
select is(public.client_design_submit('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',(select v from cd_fixture where k='job'),'00000000-0000-4000-8000-000000001113',2,repeat('b',64),'{}','{"passed":true}',null,null)->>'status','awaiting_approval','the same accepted version is idempotent after lease release');
select is((select count(*)::integer from public.client_design_submissions where job_id=(select v from cd_fixture where k='job')),2,'there is one durable artifact per version');
select is((select checkpoint->>'autopilotHold' from public.reference_campaigns where id=(select v from cd_fixture where k='job')),'true','an accepted preview still waits for the owner');
select is(public.client_design_claim('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',(select v from cd_fixture where k='problem'),'00000000-0000-4000-8000-000000001123','{"version":"v1","text":"Fixture"}')->>'status','claimed','claim a job for issue recovery');
select public.client_design_problem('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',(select v from cd_fixture where k='problem'),'00000000-0000-4000-8000-000000001123','Missing packshot');
select is((select lease from public.client_design_jobs where id=(select v from cd_fixture where k='problem')),'00000000-0000-4000-8000-000000001123'::uuid,'reporting a problem keeps the lease');
select is((public.client_design_renew('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',(select v from cd_fixture where k='problem'),'00000000-0000-4000-8000-000000001123')->>'lease_until')::timestamptz,now()+interval '2 hours','renewing adds an hour');
select public.client_design_renew('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',(select v from cd_fixture where k='problem'),'00000000-0000-4000-8000-000000001123') from generate_series(1,3);
select is((select lease_until from public.client_design_jobs where id=(select v from cd_fixture where k='problem')),now()+interval '4 hours','renewal cannot go past four hours');
select is(public.client_design_submit('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',(select v from cd_fixture where k='problem'),'00000000-0000-4000-8000-000000001123',1,repeat('c',64),'{}','{"passed":false,"issues":[]}','{"subject":"Work in progress","preview":"Saved for review","html":"<p>Draft</p>","links":[]}',null)->>'status','needs_you','an open problem can save a draft without a render');
select is((select draft->>'subject' from public.reference_campaigns where id=(select v from cd_fixture where k='problem')),'Work in progress','the existing campaign UI can read the saved draft');
select is((select state from public.reference_campaigns where id=(select v from cd_fixture where k='problem')),'failed','the saved draft stays outside the approval state');
select public.sync_client_photo_gallery(
  '00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000301',
  '{"shopify_product_id":"60","variants":[{"id":"61","title":"Large"}],"photos":[{"url":"https://cdn.shopify.com/products/sourced.png","position":0,"shopify_image_id":"62","shopify_product_id":"60","shopify_variant_ids":["61"]}]}'
);
select is((select shopify_manifest#>>'{photos,0,shopify_variant_ids,0}' from public.product_galleries where product_id='00000000-0000-4000-8000-000000000301'),'61','the synced variant stays with the asset manifest');
select is(public.client_design_add_asset(
  '00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',
  (select v from cd_fixture where k='problem'),'00000000-0000-4000-8000-000000001123',
  '00000000-0000-4000-8000-000000001129','https://images.example/generated.png',
  '00000000-0000-4000-8000-000000000101/'||(select v::text from cd_fixture where k='problem')||'/00000000-0000-4000-8000-000000001129',
  'generated','00000000-0000-4000-8000-000000000301',repeat('d',64)
)->>'source_photo_id',repeat('d',64),'registered generated artwork retains its source');
reset role;
set local role authenticated;
select set_config('request.jwt.claim.role','authenticated',true);
insert into public.brand_design_facts(tenant_id,fact,source_url)
values('00000000-0000-4000-8000-000000000101','Source supplied by owner','https://store.example/facts');
select is((select approved_by from public.brand_design_facts where fact='Source supplied by owner'),auth.uid(),'facts are attributed to the authenticated owner');
select public.save_brand_design_social('00000000-0000-4000-8000-000000000101','instagram','https://instagram.com/fixture/',null,null);
select is((select url from public.brand_design_socials where platform='instagram'),'https://instagram.com/fixture/','owner social profiles are readable');
reset role;
set local role service_role;
select set_config('request.jwt.claim.role','service_role',true);
insert into public.client_design_credentials(tenant_id,actor_id,code_hash,challenge)
values('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001','code','challenge');
select ok(not public.exchange_client_design_grant('code','code','wrong','access','refresh'),'a code cannot be exchanged without its PKCE verifier');
select ok(public.exchange_client_design_grant('code','code','challenge','access','refresh'),'PKCE authorizes the scoped access and refresh tokens');
select ok(not public.exchange_client_design_grant('code','code','challenge','duplicate','duplicate'),'an authorization code is single use');
select ok(public.exchange_client_design_grant('refresh','refresh','','replacement','new-refresh'),'a refresh token rotates');
select ok(not public.exchange_client_design_grant('refresh','refresh','','duplicate','duplicate'),'a rotated refresh token cannot replay');
reset role;
set local role service_role;
select set_config('request.jwt.claim.role','service_role',true);
-- Nothing leaves an email stuck.
select is(public.client_design_submit('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',(select v from cd_fixture where k='problem'),'00000000-0000-4000-8000-000000001123',2,repeat('e',64),'{}','{"passed":false,"issues":[{"check":"links","message":"Fix a link."},{"check":"links","message":"Fix a link."},{"check":"price","message":"Check the price."}]}','{"subject":"Held draft","preview":"Saved","html":"<p>Draft</p>","links":[]}',null)->>'status','needs_you','a held draft can be replaced');
select is((select error from public.reference_campaigns where id=(select v from cd_fixture where k='problem')),'Missing packshot Fix a link. Check the price.','the owner sees each open point once');
select is(public.client_design_claim('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',(select v from cd_fixture where k='problem'),'00000000-0000-4000-8000-000000001125','{"version":"v1","text":"Fixture"}')->>'status','claimed','a new session takes over a held job at once');
select is((select error from public.reference_campaigns where id=(select v from cd_fixture where k='problem')),'Missing packshot Fix a link. Check the price.','taking over keeps the warnings of the saved draft');
reset role;
update public.client_design_jobs set lease_started_at=now()-interval '5 hours',lease_until=now()-interval '1 hour',attempts=3 where id=(select v from cd_fixture where k='problem');
set local role service_role;
select is(public.client_design_claim('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',(select v from cd_fixture where k='problem'),'00000000-0000-4000-8000-000000001124','{"version":"v1","text":"Fixture"}')->>'status','claimed','a held job can be continued after its lease and three attempts');
select is((select draft->>'subject' from public.reference_campaigns where id=(select v from cd_fixture where k='problem')),'Held draft','continuing keeps the saved draft');
select is(public.client_design_submit('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',(select v from cd_fixture where k='problem'),'00000000-0000-4000-8000-000000001124',3,repeat('f',64),'{}','{"passed":false,"issues":[]}','{"subject":"First correction","preview":"Saved","html":"<p>Draft</p>","links":[]}',null)->>'status','qa_failed','Claude may still correct a failed check');
select is((select error from public.reference_campaigns where id=(select v from cd_fixture where k='problem')),'The design did not pass its checks.','an unfinished draft carries a warning');
select is((select draft->>'subject' from public.reference_campaigns where id=(select v from cd_fixture where k='problem')),'First correction','a failed check keeps the draft');
select throws_ok($$select public.client_design_keep_draft('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',(select v from cd_fixture where k='problem'),'00000000-0000-4000-8000-000000001123','{"subject":"Old lease"}',null,null)$$,'PT409',null,'an old lease cannot replace the draft');
select lives_ok($$select public.client_design_keep_draft('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',(select v from cd_fixture where k='problem'),'00000000-0000-4000-8000-000000001124','{"subject":"Previewed","preview":"Saved","html":"<p>Draft</p>","links":[]}',null,'Check the offer.')$$,'a preview is kept as the working draft');
select is((select draft->>'subject' from public.reference_campaigns where id=(select v from cd_fixture where k='problem')),'Previewed','a session that stops after its preview leaves an email');
select is((select error from public.reference_campaigns where id=(select v from cd_fixture where k='problem')),'Check the offer.','a previewed draft carries its own warnings');
select throws_ok(format($$select public.client_design_keep_draft('00000000-0000-4000-8000-000000000102','00000000-0000-4000-8000-000000000001',%L,'00000000-0000-4000-8000-000000001124','{}',null,null)$$,(select v from cd_fixture where k='problem')),null,null,'a working draft cannot cross workspaces');
select throws_ok(format($$select public.client_design_keep_draft('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',%L,'00000000-0000-4000-8000-000000001124','{}','other/path.jpg',null)$$,(select v from cd_fixture where k='problem')),'P0001','Preview path mismatch','a preview stays in its own campaign folder');
reset role;
select ok(not has_function_privilege('anon','public.accept_client_design(uuid,uuid,integer)','execute'),'visitors cannot accept a draft');
select ok(not has_function_privilege('authenticated','public.client_design_keep_draft(uuid,uuid,uuid,uuid,jsonb,text,text)','execute'),'only the scoped server may save a working draft');
insert into cd_fixture values('stop','00000000-0000-4000-8000-000000001999');
set local role authenticated;
select set_config('request.jwt.claim.role','authenticated',true);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',true);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',true);
select throws_ok(format($$select public.accept_client_design('00000000-0000-4000-8000-000000000101',%L,1)$$,(select v from cd_fixture where k='problem')),'42501',null,'another store owner cannot accept this draft');
select throws_ok(format($$select public.accept_client_design('00000000-0000-4000-8000-000000000102',%L,1)$$,(select v from cd_fixture where k='problem')),'42501',null,'another store owner cannot reach it through their own workspace');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',true);
select throws_ok(format($$select public.accept_client_design('00000000-0000-4000-8000-000000000101',%L,1)$$,(select v from cd_fixture where k='problem')),'42501',null,'staff cannot accept a draft');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
select throws_ok(format($$select public.accept_client_design('00000000-0000-4000-8000-000000000101',%L,1)$$,(select v from cd_fixture where k='stop')),'42501',null,'an unknown design cannot be accepted');
select throws_ok(format($$select public.accept_client_design('00000000-0000-4000-8000-000000000101',%L,1)$$,(select v from cd_fixture where k='problem')),'PT409',null,'the owner accepts only the version on screen');
select lives_ok(format($$select public.accept_client_design('00000000-0000-4000-8000-000000000101',%L,%s)$$,(select v from cd_fixture where k='problem'),(select revision from public.reference_campaigns where id=(select v from cd_fixture where k='problem'))),'the owner can accept a saved draft at any point');
select is((select state from public.reference_campaigns where id=(select v from cd_fixture where k='problem')),'ready','an accepted draft opens for editing');
reset role;
select is((select status from public.client_design_jobs where id=(select v from cd_fixture where k='problem')),'awaiting_approval','acceptance closes the design run');
select is((select count(*)::integer from public.client_design_events where job_id=(select v from cd_fixture where k='problem') and event='accepted'),1,'the decision is recorded');
select is((select details->>'warnings' from public.client_design_events where job_id=(select v from cd_fixture where k='problem') and event='accepted'),'Check the offer.','the record keeps the warnings the owner saw');
update public.reference_campaigns set edits='{"subject":"Mine","links":[]}' where id=(select v from cd_fixture where k='problem');
set local role service_role;
select set_config('request.jwt.claim.role','service_role',true);
select is(public.client_design_claim('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',(select v from cd_fixture where k='problem'),'00000000-0000-4000-8000-000000001126','{"version":"v1","text":"Fixture"}')->>'status','claimed','Claude can take an accepted draft back');
select is((select state||coalesce(checkpoint->>'ownerAccepted','')||coalesce(edits::text,'') from public.reference_campaigns where id=(select v from cd_fixture where k='problem')),'generating','a draft that is taken back is no longer accepted and drops its edits');
select ok((select draft is not null from public.reference_campaigns where id=(select v from cd_fixture where k='problem')),'taking a draft back keeps the design');
reset role;
update public.client_design_jobs set status='awaiting_approval',lease=null,lease_until=null where id=(select v from cd_fixture where k='problem');
update public.reference_campaigns set state='ready' where id=(select v from cd_fixture where k='problem');
set local role service_role;
select throws_ok($$select public.client_design_claim('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',(select v from cd_fixture where k='problem'),'00000000-0000-4000-8000-000000001127','{"version":"v1"}')$$,'PT409',null,'a design that passed its checks stays closed');
reset role;
update public.reference_campaigns set state='pushing',checkpoint=checkpoint||'{"ownerAccepted":true}' where id=(select v from cd_fixture where k='problem');
set local role service_role;
select throws_ok($$select public.client_design_claim('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',(select v from cd_fixture where k='problem'),'00000000-0000-4000-8000-000000001127','{"version":"v1"}')$$,'PT409',null,'an email on its way to Klaviyo cannot be taken back');
reset role;
select * from finish();
rollback;
