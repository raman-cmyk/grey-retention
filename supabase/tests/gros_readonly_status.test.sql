begin;
select no_plan();
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claim.role','authenticated',true);
select set_config('test.readonly_turn',public.begin_gros_turn('00000000-0000-4000-8000-000000000101',gen_random_uuid(),'Read-only polling fixture')::text,true);
select ok(current_setting('test.readonly_turn')::jsonb->>'id' is not null,'the saved fixture and pgTAP result bookkeeping are ready');
-- Match PostgREST's STABLE-RPC transaction mode after pgTAP creates its
-- temporary bookkeeping. Permission checks must not acquire row locks.
set local transaction_read_only=on;
select is(public.klaviyo_mcp_connection_status('00000000-0000-4000-8000-000000000101')->>'configured','false','Connections status works in a read-only PostgREST transaction');
select is(public.klaviyo_mcp_status('00000000-0000-4000-8000-000000000101'),false,'MCP status works in a read-only transaction');
select is(public.gros_turn_status('00000000-0000-4000-8000-000000000101',(current_setting('test.readonly_turn')::jsonb->>'id')::uuid)->>'status','queued','saved turns can be polled in a read-only transaction');
select throws_ok($$select public.gros_turn_status('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000999')$$,'42501',null,'an unavailable turn stays private without a forbidden row lock');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',true);
select throws_ok($$select public.klaviyo_mcp_status('00000000-0000-4000-8000-000000000101')$$,'42501',null,'read-only status still refuses another tenant');
reset role;
select * from finish();
rollback;
