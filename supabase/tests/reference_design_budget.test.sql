begin;
select no_plan();
select ok((select relrowsecurity from pg_class where oid='private.reference_design_usage'::regclass),'design reservation mappings have RLS');
select ok(not has_table_privilege('authenticated','private.reference_design_usage','SELECT'),'members cannot read private design mappings');
select ok(not has_table_privilege('service_role','private.reference_design_usage','INSERT'),'workers must use the checked reservation RPC instead of inserting mappings');
select ok(not has_function_privilege('anon','public.reserve_reference_design_usage(uuid,uuid,text,text,bigint)','execute'),'anonymous callers cannot reserve design spend');
select ok(not has_function_privilege('authenticated','public.settle_reference_design_usage(uuid,uuid,uuid,bigint)','execute'),'members cannot settle design spend');
select ok(has_function_privilege('service_role','public.reserve_reference_design_usage(uuid,uuid,text,text,bigint)','execute'),'the trusted worker can use the reservation gate');
-- Synthetic seed workspaces only. Give the tenant enough room to prove
-- designs can exceed $1 without bypassing package/day allowances.
select private.ensure_package_cycle('00000000-0000-4000-8000-000000000101');
update public.package_cycles set allocation_micro=100000000,daily_micro=100000000
 where tenant_id='00000000-0000-4000-8000-000000000101' and state='active';
-- A failed legacy build and its owner-created retry have distinct job IDs
-- but retain the planned email's immutable push identity.
select set_config('test.build_run',gen_random_uuid()::text,true);
select set_config('test.build_push',gen_random_uuid()::text,true);
select set_config('test.build_first',gen_random_uuid()::text,true);
select set_config('test.build_retry',gen_random_uuid()::text,true);
insert into public.strategy_runs(id,tenant_id,start_on,state,pulse,offer_pick,plan,created_by)
 values(current_setting('test.build_run')::uuid,'00000000-0000-4000-8000-000000000101',current_date,'planned','{}','{}','{"slots":[]}', '00000000-0000-4000-8000-000000000001');
insert into public.email_builds(id,tenant_id,run_id,slot,push_key,state,created_by) values
 (current_setting('test.build_first')::uuid,'00000000-0000-4000-8000-000000000101',current_setting('test.build_run')::uuid,0,current_setting('test.build_push')::uuid,'failed','00000000-0000-4000-8000-000000000001'),
 (current_setting('test.build_retry')::uuid,'00000000-0000-4000-8000-000000000101',current_setting('test.build_run')::uuid,0,current_setting('test.build_push')::uuid,'build_queued','00000000-0000-4000-8000-000000000001');
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
set local role authenticated;
select set_config('test.design',public.begin_reference_campaign('00000000-0000-4000-8000-000000000101',gen_random_uuid(),gen_random_uuid())::text,true);
select set_config('test.other_design',public.begin_reference_campaign('00000000-0000-4000-8000-000000000101',gen_random_uuid(),gen_random_uuid())::text,true);
select set_config('test.legacy_design',public.begin_reference_campaign('00000000-0000-4000-8000-000000000101',gen_random_uuid(),gen_random_uuid())::text,true);
select set_config('test.zero_design',public.begin_reference_campaign('00000000-0000-4000-8000-000000000101',gen_random_uuid(),gen_random_uuid())::text,true);
select set_config('test.chat_design',(public.begin_gros_turn('00000000-0000-4000-8000-000000000101',gen_random_uuid(),'Build a synthetic reference design')->>'id'),true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000004","role":"authenticated"}',true);
select set_config('test.foreign_owned_design',public.begin_reference_campaign('00000000-0000-4000-8000-000000000102',gen_random_uuid(),gen_random_uuid())::text,true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select throws_ok($$select public.reserve_reference_design_usage('00000000-0000-4000-8000-000000000101',current_setting('test.design')::uuid,'ai:owner-attempt','design',1)$$,'42501',null,'owners cannot change the design usage ledger');
select throws_ok($$select public.settle_reference_design_usage('00000000-0000-4000-8000-000000000101',current_setting('test.design')::uuid,gen_random_uuid(),0)$$,'42501',null,'owners cannot erase design spend');
select throws_ok($$select count(*) from private.reference_design_usage$$,'42501',null,'private design mappings are not exposed to member SQL');
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000005","role":"authenticated"}',true);
select throws_ok($$select public.reserve_reference_design_usage('00000000-0000-4000-8000-000000000101',current_setting('test.design')::uuid,'ai:staff-attempt','design',1)$$,'42501',null,'staff cannot reserve paid work directly');
select set_config('request.jwt.claims','{}',true);
set local role anon;
select throws_ok($$select public.reserve_reference_design_usage('00000000-0000-4000-8000-000000000101',current_setting('test.design')::uuid,'ai:anonymous-attempt','design',1)$$,'42501',null,'anonymous SQL cannot enter the paid reservation function');

select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
select set_config('test.reserve',public.reserve_reference_design_usage('00000000-0000-4000-8000-000000000101',current_setting('test.design')::uuid,'ai:design-first','design',600000)::text,true);
select ok((select state='reserved' and expires_at='infinity' from public.usage_reservations where id=current_setting('test.reserve')::uuid),'uncertain design request keeps its full reservation forever');
-- Serial worker requests share usage accounting and may exceed $1.
select lives_ok($$select public.reserve_reference_design_usage('00000000-0000-4000-8000-000000000101',current_setting('test.design')::uuid,'ai:second-worker-600k','design',600000)$$,'two workers may reserve more than one dollar for the same design');
select lives_ok($$select public.reserve_reference_design_usage('00000000-0000-4000-8000-000000000101',current_setting('test.design')::uuid,'ai:design-over','design',400001)$$,'a design may continue beyond the former dollar ceiling');
select lives_ok($$select public.settle_reference_design_usage('00000000-0000-4000-8000-000000000101',current_setting('test.design')::uuid,current_setting('test.reserve')::uuid,100000)$$,'proven actual cost releases only unused reservation');
select set_config('test.repair',public.reserve_reference_design_usage('00000000-0000-4000-8000-000000000101',current_setting('test.design')::uuid,'ai:design-repair','copy',900000)::text,true);
select lives_ok($$select public.reserve_reference_design_usage('00000000-0000-4000-8000-000000000101',current_setting('test.design')::uuid,'ai:design-retry','design',1)$$,'initial usage and repair holds do not create a per-design ceiling');
select throws_ok($$select public.settle_reference_design_usage('00000000-0000-4000-8000-000000000101',current_setting('test.other_design')::uuid,current_setting('test.repair')::uuid,0)$$,'42501',null,'a different design cannot settle the reservation');
select lives_ok($$select public.reserve_reference_design_usage('00000000-0000-4000-8000-000000000101',current_setting('test.other_design')::uuid,'ai:different-design','gros',1000000)$$,'another design has its own group while existing feature classification remains');
select is((select feature from public.usage_reservations where tenant_id='00000000-0000-4000-8000-000000000101' and operation_id='ai:different-design'),'gros','grouping preserves the existing feature category');
select throws_ok($$select public.reserve_reference_design_usage('00000000-0000-4000-8000-000000000102',current_setting('test.design')::uuid,'ai:foreign-design','design',1)$$,'42501',null,'foreign workspace cannot assign usage to this design');
select lives_ok($$select public.reserve_reference_design_usage('00000000-0000-4000-8000-000000000102',current_setting('test.foreign_owned_design')::uuid,'ai:foreign-owned-design','design',600000)$$,'another workspace can reserve for its own design independently');
select throws_ok($$select public.reserve_reference_design_usage('00000000-0000-4000-8000-000000000101',gen_random_uuid(),'ai:missing-design','design',1)$$,'42501',null,'a worker cannot invent an unowned design identity');
select throws_ok($$select public.reserve_reference_design_usage('00000000-0000-4000-8000-000000000101',current_setting('test.zero_design')::uuid,'fixture:wrong-prefix','design',1)$$,'23514',null,'a grouped reservation still requires a live AI operation');
select throws_ok($$select public.reserve_reference_design_usage('00000000-0000-4000-8000-000000000101',current_setting('test.zero_design')::uuid,'ai:zero-estimate','design',0)$$,'23514',null,'zero estimates remain invalid');
select lives_ok($$select public.reserve_reference_design_usage('00000000-0000-4000-8000-000000000101',current_setting('test.zero_design')::uuid,'ai:oversized-estimate','design',1000001)$$,'one call may reserve more than one dollar within the workspace allowance');

-- A confirmed unbilled rejection frees headroom, while operation IDs remain
-- single use. The next retry still needs a fresh, checked reservation.
select set_config('test.unbilled',public.reserve_reference_design_usage('00000000-0000-4000-8000-000000000101',current_setting('test.zero_design')::uuid,'ai:confirmed-unbilled','design',600000)::text,true);
select lives_ok($$select public.settle_reference_design_usage('00000000-0000-4000-8000-000000000101',current_setting('test.zero_design')::uuid,current_setting('test.unbilled')::uuid,0)$$,'confirmed unbilled response settles at zero');
select is((select actual_micro from public.usage_reservations where id=current_setting('test.unbilled')::uuid),0::bigint,'the ledger records the confirmed zero cost');
select throws_ok($$select public.reserve_reference_design_usage('00000000-0000-4000-8000-000000000101',current_setting('test.zero_design')::uuid,'ai:confirmed-unbilled','design',600000)$$,'PT409',null,'a released reservation cannot be reused to dispatch again');
select lives_ok($$select public.reserve_reference_design_usage('00000000-0000-4000-8000-000000000101',current_setting('test.zero_design')::uuid,'ai:fresh-retry-after-zero','design',1000000)$$,'an unbilled response permits a fresh reservation');

-- A public retry clears its model checkpoint and changes revision. The
-- private usage mapping and settled/held reservations remain untouched.
reset role;
update public.reference_campaigns set state='failed',draft=null,source_path=tenant_id::text||'/'||id::text||'/reference.jpg',checkpoint='{"replica":{"inFlight":true,"attempt":0}}',lease_token=null,lease_until=null where id=current_setting('test.design')::uuid;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
set local role authenticated;
select lives_ok($$select public.retry_reference_campaign('00000000-0000-4000-8000-000000000101',current_setting('test.design')::uuid,1)$$,'the actual owner retry command resumes the saved design');
select is((select revision from public.reference_campaigns where id=current_setting('test.design')::uuid),2,'manual retry advances the campaign revision');
select throws_ok($$select public.reconcile_fixture_usage('00000000-0000-4000-8000-000000000101',current_setting('test.repair')::uuid,0)$$,'42501',null,'the owner cannot erase held design spend through fixture commands');
reset role;
update public.reference_campaigns set checkpoint='{}' where id=current_setting('test.design')::uuid;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
select lives_ok($$select public.reserve_reference_design_usage('00000000-0000-4000-8000-000000000101',current_setting('test.design')::uuid,'ai:after-checkpoint-clear','design',1)$$,'a checkpoint retry may continue beyond one dollar');

-- Historical prompt edits could choose review/label, so legacy matching
-- must include every supported tier rather than plan/copy only.
select set_config('test.legacy_reserve',public.reserve_ai_usage('00000000-0000-4000-8000-000000000101','ai:review:reference-email-replicator:replica:'||current_setting('test.legacy_design')||':7:0:'||gen_random_uuid(),'learning',900000)::text,true);
select lives_ok($$select public.reserve_reference_design_usage('00000000-0000-4000-8000-000000000101',current_setting('test.legacy_design')::uuid,'ai:legacy-repair','copy',100001)$$,'legacy usage does not impose a per-design dollar ceiling');

-- The alternate chat path starts with a GROS preparation call. Its immutable
-- turn identity owns both that preparation and the eventual replica writer.
select set_config('test.chat_preparation',public.reserve_ai_usage('00000000-0000-4000-8000-000000000101','ai:copy:gros-assistant:turn:'||current_setting('test.chat_design')||':0:'||gen_random_uuid(),'copy',600000)::text,true);
select lives_ok($$select public.reserve_reference_design_usage('00000000-0000-4000-8000-000000000101',current_setting('test.chat_design')::uuid,'ai:chat-writer-over','playbook',400001)$$,'chat preparation and reference writing may exceed one dollar together');
select lives_ok($$select public.reserve_reference_design_usage('00000000-0000-4000-8000-000000000101',current_setting('test.chat_design')::uuid,'ai:chat-writer-exact','playbook',400000)$$,'chat preparation and writer remain tracked together');
select lives_ok($$select public.reserve_reference_design_usage('00000000-0000-4000-8000-000000000101',current_setting('test.chat_design')::uuid,'ai:chat-repair-over','copy',1)$$,'chat repairs may continue beyond one dollar');

-- The old Plan/Studio route retains its accounting. Its prior stage calls
-- are found by an exact email-build UUID token, across manual retry job IDs.
select set_config('test.build_previous',public.reserve_ai_usage('00000000-0000-4000-8000-000000000101','ai:review:design-critic:email-build:'||current_setting('test.build_first')||':section:2:round:1:'||gen_random_uuid(),'learning',600000)::text,true);
select lives_ok($$select public.reserve_reference_design_usage('00000000-0000-4000-8000-000000000101',current_setting('test.build_retry')::uuid,'ai:legacy-build-over','copy',400001)$$,'legacy retry jobs may continue beyond one dollar');
select lives_ok($$select public.reserve_reference_design_usage('00000000-0000-4000-8000-000000000101',current_setting('test.build_retry')::uuid,'ai:legacy-build-exact','copy',400000)$$,'legacy build jobs retain usage accounting without a design ceiling');
select lives_ok($$select public.reserve_reference_design_usage('00000000-0000-4000-8000-000000000101',current_setting('test.build_first')::uuid,'ai:legacy-original-again','design',1)$$,'the original legacy job may continue within its workspace allowance');
select throws_ok($$select public.reserve_reference_design_usage('00000000-0000-4000-8000-000000000102',current_setting('test.build_retry')::uuid,'ai:foreign-legacy-build','design',1)$$,'42501',null,'legacy build ownership is still tenant checked');

-- If a provider reports more than an estimate, accounting records the truth
-- without imposing a design ceiling; it never clips to the earlier estimate.
select lives_ok($$select public.settle_reference_design_usage('00000000-0000-4000-8000-000000000101',current_setting('test.design')::uuid,current_setting('test.repair')::uuid,1100000)$$,'reported overrun is recorded rather than hidden');
select is((select actual_micro from public.usage_reservations where id=current_setting('test.repair')::uuid),1100000::bigint,'usage ledger retains full reported cost');
select lives_ok($$select public.reserve_reference_design_usage('00000000-0000-4000-8000-000000000101',current_setting('test.design')::uuid,'ai:after-overrun','design',1)$$,'reported overruns do not impose a per-design dollar ceiling');

-- Mapping and tenant-level usage persist across retries even without a
-- per-design dollar ceiling. These assertions exercise the real ledger.
reset role;
select ok((select count(*) >= 5 from private.reference_design_usage where tenant_id='00000000-0000-4000-8000-000000000101' and design_id=current_setting('test.design')::uuid),'all generation and retry reservations remain mapped to the design');
select ok((select state='reserved' and expires_at='infinity' from public.usage_reservations where tenant_id='00000000-0000-4000-8000-000000000101' and operation_id='ai:second-worker-600k'),'unknown holds remain counted after removing the design cap');
reset role;
update public.package_cycles set daily_micro=1 where tenant_id='00000000-0000-4000-8000-000000000101' and state='active';
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
select throws_ok($$select public.reserve_reference_design_usage('00000000-0000-4000-8000-000000000101',current_setting('test.design')::uuid,'ai:daily-allowance-exhausted','design',1)$$,'23514',null,'removing the design ceiling preserves the daily workspace allowance');
reset role;
update public.package_cycles set daily_micro=100000000,allocation_micro=1 where tenant_id='00000000-0000-4000-8000-000000000101' and state='active';
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
select throws_ok($$select public.reserve_reference_design_usage('00000000-0000-4000-8000-000000000101',current_setting('test.design')::uuid,'ai:cycle-allowance-exhausted','design',1)$$,'23514',null,'removing the design ceiling preserves the cycle workspace allowance');

select * from finish();
rollback;
