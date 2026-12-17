begin;
select no_plan();

-- Synthetic requests only. No provider, network or paid dispatch is made.
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000002","role":"authenticated"}',true);
set local role authenticated;
select set_config('test.cost_before',public.admin_ai_usage(30)::text,true);
reset role;
select set_config('test.cost_known','{"version":1,"agent":"qa-cost-known","provider":"gemini","model":"priced-model","priceVersion":"synthetic-rate","billing":"usage","reportedCostMicro":37,"inputTokens":100,"outputTokens":3,"cachedInputTokens":10,"outcome":"ok"}',true);
select set_config('test.cost_unknown','{"version":1,"agent":"qa-cost-unknown","provider":"gemini","model":"priced-model","billing":"unknown","reportedCostMicro":null,"outcome":"failed"}',true);
select set_config('test.cost_none','{"version":1,"agent":"qa-cost-none","provider":"openai","model":"priced-model","billing":"none","reportedCostMicro":0,"outcome":"failed"}',true);

-- Old worker commands remain valid; only an explicit report is known usage.
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
select set_config('test.cost_a',public.reserve_ai_usage('00000000-0000-4000-8000-000000000101','ai:copy:qa-cost-known:same-caller:1','copy',100)::text,true);
select lives_ok($$select public.settle_ai_usage_report('00000000-0000-4000-8000-000000000101',current_setting('test.cost_a')::uuid,37,current_setting('test.cost_known')::jsonb)$$,'known token cost and budget settle together');
select lives_ok($$select public.settle_ai_usage_report('00000000-0000-4000-8000-000000000101',current_setting('test.cost_a')::uuid,37,current_setting('test.cost_known')::jsonb)$$,'identical accounting replay is idempotent');
select throws_ok($$select public.settle_ai_usage_report('00000000-0000-4000-8000-000000000101',current_setting('test.cost_a')::uuid,37,current_setting('test.cost_known')::jsonb||'{"priceVersion":"changed"}'::jsonb)$$,'PT409',null,'a replay cannot change the accounting evidence');
select throws_ok($$select public.settle_ai_usage_report('00000000-0000-4000-8000-000000000102',current_setting('test.cost_a')::uuid,37,current_setting('test.cost_known')::jsonb)$$,'42501',null,'another tenant cannot be substituted in a report');

select set_config('test.cost_u',public.reserve_ai_usage('00000000-0000-4000-8000-000000000101','ai:copy:qa-cost-unknown:same-caller:2','copy',200)::text,true);
select lives_ok($$select public.settle_ai_usage_report('00000000-0000-4000-8000-000000000101',current_setting('test.cost_u')::uuid,200,current_setting('test.cost_unknown')::jsonb)$$,'an unknown outcome keeps its ceiling without inventing a token bill');
select set_config('test.cost_z',public.reserve_ai_usage('00000000-0000-4000-8000-000000000101','ai:copy:qa-cost-none:1','copy',90)::text,true);
select lives_ok($$select public.settle_ai_usage_report('00000000-0000-4000-8000-000000000101',current_setting('test.cost_z')::uuid,0,current_setting('test.cost_none')::jsonb)$$,'a provably unbilled request is a known zero');
select set_config('test.cost_l',public.reserve_ai_usage('00000000-0000-4000-8000-000000000101','ai:copy:qa-cost-legacy:1','copy',100)::text,true);
select lives_ok($$select public.settle_ai_usage('00000000-0000-4000-8000-000000000101',current_setting('test.cost_l')::uuid,70)$$,'old worker settlement still works after expansion');
select set_config('test.cost_r',public.reserve_ai_usage('00000000-0000-4000-8000-000000000101','ai:copy:qa-cost-reserved:1','copy',400)::text,true);
select set_config('test.cost_bad',public.reserve_ai_usage('00000000-0000-4000-8000-000000000101','ai:copy:qa-cost-invalid:1','copy',500)::text,true);
select throws_ok($$select public.settle_ai_usage_report('00000000-0000-4000-8000-000000000101',current_setting('test.cost_bad')::uuid,37,current_setting('test.cost_known')::jsonb||'{"promptText":"private input"}'::jsonb)$$,'23514',null,'accounting refuses private input and unknown fields');
select throws_ok($$select public.settle_ai_usage_report('00000000-0000-4000-8000-000000000101',current_setting('test.cost_bad')::uuid,37,current_setting('test.cost_known')::jsonb-'inputTokens'-'outputTokens')$$,'23514',null,'known usage requires provider input and output token evidence');
select throws_ok($$select public.settle_ai_usage_report('00000000-0000-4000-8000-000000000101',current_setting('test.cost_bad')::uuid,37,current_setting('test.cost_unknown')::jsonb)$$,'23514',null,'an unknown report must retain its full estimate');
select set_config('test.cost_over',public.reserve_ai_usage('00000000-0000-4000-8000-000000000101','ai:copy:qa-cost-over:1','copy',100)::text,true);
select lives_ok($$select public.settle_ai_usage_report('00000000-0000-4000-8000-000000000101',current_setting('test.cost_over')::uuid,123,current_setting('test.cost_known')::jsonb||'{"agent":"qa-cost-over","reportedCostMicro":123}'::jsonb)$$,'full observed cost is retained even if the budget ceiling was exceeded');
select set_config('test.cost_old',public.reserve_ai_usage('00000000-0000-4000-8000-000000000101','ai:copy:qa-cost-old:1','copy',100)::text,true);
select public.settle_ai_usage('00000000-0000-4000-8000-000000000101',current_setting('test.cost_old')::uuid,70);
select set_config('test.cost_p',public.reserve_platform_ai_usage('ai:copy:qa-cost-platform:1','copy',100)::text,true);
select lives_ok($$select public.settle_platform_ai_usage_report(current_setting('test.cost_p')::uuid,17,current_setting('test.cost_known')::jsonb||'{"agent":"qa-cost-platform","reportedCostMicro":17}'::jsonb)$$,'platform calls use the same per-reservation accounting');
select set_config('test.cost_pr',public.reserve_platform_ai_usage('ai:copy:qa-cost-platform-reserved:1','copy',300)::text,true);
reset role;
select is((select state from public.usage_reservations where id=current_setting('test.cost_bad')::uuid),'reserved','invalid metadata rolls back the budget settlement atomically');
select is((select count(*) from private.ai_call_accounting where reservation_id=current_setting('test.cost_bad')::uuid),0::bigint,'invalid metadata leaves no partial accounting row');
select is((select count(*) from private.ai_call_accounting where reservation_id=current_setting('test.cost_a')::uuid),1::bigint,'idempotent settlement creates exactly one fact');
select is((select report->>'reportedCostMicro' from private.ai_call_accounting where reservation_id=current_setting('test.cost_over')::uuid),'123','observed over-ceiling usage is never truncated in the report');
select ok((select estimate_micro=123 and actual_micro=123 from public.usage_reservations where id=current_setting('test.cost_over')::uuid),'ordinary store settlement consumes the full measured overrun');
update public.usage_reservations set created_at=((now() at time zone 'utc')::date-30)::timestamp at time zone 'utc' where id=current_setting('test.cost_old')::uuid;
-- Non-live fixture usage and unrelated run logs must never add to provider cost.
insert into public.usage_reservations(tenant_id,cycle_id,operation_id,feature,estimate_micro,actual_micro,state,local_date)
  select tenant_id,cycle_id,'qa-cost-synthetic-fixture','copy',999,999,'reconciled',local_date from public.usage_reservations where id=current_setting('test.cost_a')::uuid;
insert into public.agent_runs(tenant_id,agent,version,caller_key,prompt_digest,provider,model,cost_micro,verdict,run_key) values
  ('00000000-0000-4000-8000-000000000101','qa-cost-known','v1','same-caller',repeat('a',64),'gemini','priced-model',999999,'ok',gen_random_uuid()),
  ('00000000-0000-4000-8000-000000000101','qa-cost-known','v1','same-caller',repeat('b',64),'gemini','priced-model',999999,'failed',gen_random_uuid());

-- The direct rewrite worker has an exact reservation id, independent of run logs.
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
set local role authenticated;
select set_config('test.cost_import',public.import_pasted_reference('00000000-0000-4000-8000-000000000101',gen_random_uuid(),'{"subject":"Synthetic cost test","body":"<table width=\"600\"><tr><td>Our collection</td></tr></table>","readable_text":"Our collection","source_description":"","source_url":""}')::text,true);
select set_config('test.cost_rewrite',public.create_email_result('00000000-0000-4000-8000-000000000101',gen_random_uuid(),current_setting('test.cost_import')::uuid,'rewrite','{"productId":"00000000-0000-4000-8000-000000000301","note":"Show the collection"}')::text,true);
select set_config('test.cost_gen',(select id::text from public.email_generations where result_id=current_setting('test.cost_rewrite')::uuid),true);
reset role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
select set_config('test.cost_claim',(select row_to_json(c)::text from public.claim_email_generation('00000000-0000-4000-8000-000000000101',current_setting('test.cost_gen')::uuid) c),true);
select public.begin_email_dispatch((current_setting('test.cost_claim')::jsonb->>'job_id')::uuid,(current_setting('test.cost_claim')::jsonb->>'lease_token')::uuid,100,'openai','gpt-6.1-terra','email-rewrite-v1');
select is(public.fail_email_generation_report((current_setting('test.cost_claim')::jsonb->>'job_id')::uuid,(current_setting('test.cost_claim')::jsonb->>'lease_token')::uuid,'{"code":"invalid_output","billing":"usage","retryable":false,"costMicro":11,"inputTokens":10,"outputTokens":2}',current_setting('test.cost_known')::jsonb||'{"agent":"email-rewriter","provider":"openai","model":"gpt-6.1-terra","reportedCostMicro":11,"inputTokens":10,"outputTokens":2,"outcome":"failed"}'::jsonb),'failed','direct writer settles usage and metadata atomically without retrying paid work');
reset role;
select is((select count(*) from private.ai_call_accounting a join private.email_dispatches d on d.reservation_id=a.reservation_id where d.generation_id=current_setting('test.cost_gen')::uuid),1::bigint,'direct worker evidence joins one exact dispatch reservation');

-- Reads stay admin-only; no private prompt or invoice claim is exposed.
select ok(not has_table_privilege('authenticated','private.ai_call_accounting','SELECT'),'clients cannot read private accounting');
select ok(not has_table_privilege('service_role','private.ai_call_accounting','INSERT'),'workers cannot bypass accounting validation with a direct insert');
select ok(not has_function_privilege('anon','public.settle_ai_usage_report(uuid,uuid,bigint,jsonb)','EXECUTE'),'anonymous users cannot settle accounting');
select ok(not has_function_privilege('authenticated','public.fail_email_generation_report(uuid,uuid,jsonb,jsonb)','EXECUTE'),'owners cannot forge direct-worker accounting');
select ok(not has_function_privilege('service_role','public.admin_ai_usage(integer)','EXECUTE'),'the worker cannot read the admin report');
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
set local role authenticated;
select throws_ok($$select public.admin_ai_usage(30)$$,'42501',null,'a store owner cannot read all-store AI accounting');
select throws_ok($$select public.settle_ai_usage_report('00000000-0000-4000-8000-000000000101',current_setting('test.cost_a')::uuid,37,current_setting('test.cost_known')::jsonb)$$,'42501',null,'an owner cannot change recorded billing');
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select set_config('test.cost_after',public.admin_ai_usage(30)::text,true);
select is((current_setting('test.cost_after')::jsonb->'accounting'->>'usageMicro')::bigint-(current_setting('test.cost_before')::jsonb->'accounting'->>'usageMicro')::bigint,188::bigint,'usage total includes store, platform and direct jobs once, never the run logs');
select is((current_setting('test.cost_after')::jsonb->'accounting'->>'estimatedMicro')::bigint-(current_setting('test.cost_before')::jsonb->'accounting'->>'estimatedMicro')::bigint,1400::bigint,'lost replies and in-flight requests remain explicitly estimated');
select is((current_setting('test.cost_after')::jsonb->'accounting'->>'unclassifiedMicro')::bigint-(current_setting('test.cost_before')::jsonb->'accounting'->>'unclassifiedMicro')::bigint,70::bigint,'old settlements stay unclassified rather than being called real bills');
select is((current_setting('test.cost_after')::jsonb->'accounting'->>'budgetMicro')::bigint-(current_setting('test.cost_before')::jsonb->'accounting'->>'budgetMicro')::bigint,1658::bigint,'budget includes full observed overruns and unconfirmed reservation ceilings');
select is((current_setting('test.cost_after')::jsonb->'accounting'->>'calls')::bigint-(current_setting('test.cost_before')::jsonb->'accounting'->>'calls')::bigint,10::bigint,'all metered attempts are counted including released zero-cost requests');
select is((current_setting('test.cost_after')::jsonb->'cap'->>'spentTodayMicro')::bigint-(current_setting('test.cost_before')::jsonb->'cap'->>'spentTodayMicro')::bigint,17::bigint,'settled platform allowance excludes still-reserved calls');
select is((current_setting('test.cost_after')::jsonb->'cap'->>'reservedTodayMicro')::bigint-(current_setting('test.cost_before')::jsonb->'cap'->>'reservedTodayMicro')::bigint,300::bigint,'platform reservations are counted separately exactly once');
select ok(current_setting('test.cost_after')::jsonb->'byAgent' @> '[{"agent":"qa-cost-known","runs":1,"costMicro":37,"knownCalls":1}]','matching caller text cannot duplicate a cost through run logs');
select ok(current_setting('test.cost_after')::jsonb->'byAgent' @> '[{"agent":"qa-cost-unknown","costMicro":0,"estimatedMicro":200,"knownCalls":0,"failed":1}]','a failed uncertain call never masquerades as known-free usage');
select ok(current_setting('test.cost_after')::jsonb->'byAgent' @> '[{"agent":"qa-cost-none","costMicro":0,"estimatedMicro":0,"knownCalls":1}]','a known-unbilled failure remains distinguishable from missing evidence');
select ok(current_setting('test.cost_after')::jsonb->'byAgent' @> '[{"agent":"qa-cost-legacy","costMicro":0,"unclassifiedMicro":70,"unclassifiedCalls":1}]','legacy per-agent costs retain an explicit evidence gap');
select is((select count(*)::integer from jsonb_array_elements(current_setting('test.cost_after')::jsonb->'byAgent') a where a->>'agent'='qa-cost-old'),0,'the UTC cutoff excludes out-of-window requests');
select is((select sum((d->>'storesMicro')::bigint+(d->>'platformMicro')::bigint) from jsonb_array_elements(current_setting('test.cost_after')::jsonb->'byDay') d),(current_setting('test.cost_after')::jsonb->'accounting'->>'budgetMicro')::numeric,'daily budget bars reconcile exactly to the budget total');
select is((select sum((a->>'costMicro')::bigint) from jsonb_array_elements(current_setting('test.cost_after')::jsonb->'byAgent') a),(current_setting('test.cost_after')::jsonb->'accounting'->>'usageMicro')::numeric,'per-agent usage adds exactly to usage total');
select is((select sum((a->>'costMicro')::bigint) from jsonb_array_elements(current_setting('test.cost_after')::jsonb->'byModel') a),(current_setting('test.cost_after')::jsonb->'accounting'->>'usageMicro')::numeric,'per-model usage adds exactly to usage total');
select ok(position('promptText' in current_setting('test.cost_after'))=0 and position('providerResponseId' in current_setting('test.cost_after'))=0,'admin aggregates do not expose private inputs or response identifiers');

-- Platform overruns follow the same truthful accounting policy, under its
-- own cap lock, without allowing partial expansion on invalid metadata.
reset role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
select set_config('test.cost_platform_over',public.reserve_platform_ai_usage('ai:copy:qa-platform-over:1','copy',50)::text,true);
select lives_ok($$select public.settle_platform_ai_usage_report(current_setting('test.cost_platform_over')::uuid,70,current_setting('test.cost_known')::jsonb||'{"agent":"qa-platform-over","reportedCostMicro":70,"responseModel":"resolved-priced-model"}'::jsonb)$$,'platform settlement records full measured usage above its estimate');
select set_config('test.cost_platform_bad',public.reserve_platform_ai_usage('ai:copy:qa-platform-bad:1','copy',50)::text,true);
select throws_ok($$select public.settle_platform_ai_usage_report(current_setting('test.cost_platform_bad')::uuid,70,current_setting('test.cost_known')::jsonb||'{"reportedCostMicro":70,"promptText":"invalid"}'::jsonb)$$,'23514',null,'invalid platform metadata rolls back the overrun expansion');
reset role;
select ok((select state='reconciled' and estimate_micro=70 and actual_micro=70 from private.platform_ai_usage where id=current_setting('test.cost_platform_over')::uuid),'platform cap accounting retains the full measured amount');
select ok((select state='reserved' and estimate_micro=50 and actual_micro is null from private.platform_ai_usage where id=current_setting('test.cost_platform_bad')::uuid),'refused platform evidence leaves the original estimate reserved');
select is((select report->>'responseModel' from private.ai_call_accounting where reservation_id=current_setting('test.cost_platform_over')::uuid),'resolved-priced-model','provider response model identity survives accounting settlement');

-- Integration with the durable reference-design group: use an existing
-- reserved synthetic call, and keep all baseline report assertions above.
reset role;
select set_config('test.cost_design',gen_random_uuid()::text,true);
insert into private.reference_design_usage(tenant_id,design_id,reservation_id)
  values('00000000-0000-4000-8000-000000000101',current_setting('test.cost_design')::uuid,current_setting('test.cost_bad')::uuid);
select ok(not has_function_privilege('authenticated','public.settle_reference_design_usage_report(uuid,uuid,uuid,bigint,jsonb)','EXECUTE'),'members cannot forge grouped cost reports');
select ok(has_function_privilege('service_role','public.settle_reference_design_usage_report(uuid,uuid,uuid,bigint,jsonb)','EXECUTE'),'only the trusted worker can record grouped settlement evidence');
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
select throws_ok($$select public.settle_reference_design_usage_report('00000000-0000-4000-8000-000000000101',gen_random_uuid(),current_setting('test.cost_bad')::uuid,37,current_setting('test.cost_known')::jsonb)$$,'42501',null,'a different design cannot attach accounting to the reservation');
select throws_ok($$select public.settle_reference_design_usage_report('00000000-0000-4000-8000-000000000102',current_setting('test.cost_design')::uuid,current_setting('test.cost_bad')::uuid,37,current_setting('test.cost_known')::jsonb)$$,'42501',null,'a foreign tenant cannot settle a grouped reservation');
select throws_ok($$select public.settle_reference_design_usage_report('00000000-0000-4000-8000-000000000101',current_setting('test.cost_design')::uuid,current_setting('test.cost_bad')::uuid,700,current_setting('test.cost_known')::jsonb||'{"reportedCostMicro":700,"promptText":"invalid"}'::jsonb)$$,'23514',null,'invalid evidence rolls back grouped overrun and settlement together');
select throws_ok($$select public.settle_reference_design_usage_report('00000000-0000-4000-8000-000000000101',current_setting('test.cost_design')::uuid,current_setting('test.cost_bad')::uuid,37,current_setting('test.cost_known')::jsonb||'{"reportedCostMicro":38}'::jsonb)$$,'23514',null,'grouped reported cost must agree with the ledger settlement');
reset role;
select ok((select state='reserved' and estimate_micro=500 and actual_micro is null from public.usage_reservations where id=current_setting('test.cost_bad')::uuid),'a refused report leaves the original grouped reservation and ceiling intact');
select is((select count(*) from private.ai_call_accounting where reservation_id=current_setting('test.cost_bad')::uuid),0::bigint,'refused grouped metadata leaves no partial evidence');
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
select lives_ok($$select public.settle_reference_design_usage_report('00000000-0000-4000-8000-000000000101',current_setting('test.cost_design')::uuid,current_setting('test.cost_bad')::uuid,700,current_setting('test.cost_known')::jsonb||'{"agent":"qa-cost-grouped","provider":"anthropic","model":"claude-opus-5-5","reportedCostMicro":700,"cacheWriteInputTokens":45}'::jsonb)$$,'a grouped provider overrun is fully recorded with its usage evidence');
select lives_ok($$select public.settle_reference_design_usage_report('00000000-0000-4000-8000-000000000101',current_setting('test.cost_design')::uuid,current_setting('test.cost_bad')::uuid,700,current_setting('test.cost_known')::jsonb||'{"agent":"qa-cost-grouped","provider":"anthropic","model":"claude-opus-5-5","reportedCostMicro":700,"cacheWriteInputTokens":45}'::jsonb)$$,'identical grouped accounting replays safely');
select throws_ok($$select public.settle_reference_design_usage_report('00000000-0000-4000-8000-000000000101',current_setting('test.cost_design')::uuid,current_setting('test.cost_bad')::uuid,700,current_setting('test.cost_known')::jsonb||'{"agent":"qa-cost-grouped","provider":"anthropic","model":"claude-opus-5-5","reportedCostMicro":700,"cacheWriteInputTokens":45,"priceVersion":"changed"}'::jsonb)$$,'PT409',null,'a grouped replay cannot rewrite billing evidence');
reset role;
select ok((select state='reconciled' and estimate_micro=700 and actual_micro=700 from public.usage_reservations where id=current_setting('test.cost_bad')::uuid),'full observed grouped cost is retained instead of being clipped to the old estimate');
select is((select count(*) from private.ai_call_accounting where reservation_id=current_setting('test.cost_bad')::uuid),1::bigint,'grouped retries retain one immutable accounting row');
select is((select report->>'reportedCostMicro' from private.ai_call_accounting where reservation_id=current_setting('test.cost_bad')::uuid),'700','accounting stores the same full grouped overrun');

select is((select report->>'provider' from private.ai_call_accounting where reservation_id=current_setting('test.cost_bad')::uuid),'anthropic','the settlement preserves Claude provider attribution');

select * from finish();
rollback;
