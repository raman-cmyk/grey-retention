begin;
select plan(35);

-- Workspace 101: owner ...01, staff ...05. Workspace 102: owner ...04.
select ok(not has_table_privilege('authenticated','public.campaign_autopilot','insert,update,delete,truncate'),'members cannot write the autopilot directly');
select ok(not has_table_privilege('service_role','public.campaign_autopilot','insert,update,delete,truncate'),'nor can jobs');
select ok(not has_table_privilege('anon','public.campaign_autopilot','select'),'anon cannot read it');
select ok(not has_function_privilege('anon','public.save_campaign_autopilot(uuid,boolean,smallint,smallint[],date[],integer)','execute'),'anon cannot save rules');
select ok(not has_function_privilege('anon','public.pause_campaign_autopilot(uuid,boolean)','execute'),'anon cannot pause');
select ok(not has_function_privilege('authenticated','public.autopilot_tick(integer)','execute'),'members cannot run the autopilot step');
select ok(has_function_privilege('service_role','public.autopilot_tick(integer)','execute'),'the sweep runs the autopilot step');

-- Staff cannot save; another workspace's owner cannot either.
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000005","role":"authenticated"}',true);
set local role authenticated;
select throws_ok($$select public.save_campaign_autopilot('00000000-0000-4000-8000-000000000101',true,3::smallint,'{}',null,0)$$,'42501',null,'staff cannot turn the autopilot on');
reset role;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000004","role":"authenticated"}',true);
set local role authenticated;
select throws_ok($$select public.save_campaign_autopilot('00000000-0000-4000-8000-000000000101',true,3::smallint,'{}',null,0)$$,'42501',null,'another workspace cannot either');
select throws_ok($$select public.pause_campaign_autopilot('00000000-0000-4000-8000-000000000101',true)$$,'42501',null,'nor pause it');
reset role;

-- The owner saves the rules; wrong values are refused in words.
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
set local role authenticated;
select throws_ok($$select public.pause_campaign_autopilot('00000000-0000-4000-8000-000000000101',true)$$,'PT409','Run my emails is off','nothing to pause before it is on');
select throws_ok($$select public.save_campaign_autopilot('00000000-0000-4000-8000-000000000101',true,5::smallint,'{}',null,0)$$,'22023','Choose 2, 3 or 4 emails a week','emails a week are 2 to 4');
select throws_ok($$select public.save_campaign_autopilot('00000000-0000-4000-8000-000000000101',true,3::smallint,'{7}',null,0)$$,'22023','Choose days of the week','weekdays are 0 to 6');
select throws_ok($$select public.save_campaign_autopilot('00000000-0000-4000-8000-000000000101',true,3::smallint,'{0,1,2,3,4,5,6}',null,0)$$,'22023','Keep at least one day of the week for emails','one email day is left');
select throws_ok($$select public.save_campaign_autopilot('00000000-0000-4000-8000-000000000101',true,3::smallint,'{}',null,3)$$,'PT409','These rules changed in another window','a stale revision is refused');
select is(public.save_campaign_autopilot('00000000-0000-4000-8000-000000000101',false,3::smallint,'{6,0,0}',
  array[current_date - 3, current_date + 20, current_date + 20],0),1,'the first save is revision 1');
select is((select blackout_weekdays from public.campaign_autopilot where tenant_id='00000000-0000-4000-8000-000000000101'),'{0,6}'::smallint[],'weekdays are kept once, in order');
select is((select blackout_dates from public.campaign_autopilot where tenant_id='00000000-0000-4000-8000-000000000101'),array[current_date + 20],'past dates are dropped, the rest kept once');
select is((select enabled from public.campaign_autopilot where tenant_id='00000000-0000-4000-8000-000000000101'),false,'rules can be saved with the switch off');
select is(public.save_campaign_autopilot('00000000-0000-4000-8000-000000000101',true,3::smallint,'{6,0}',array[current_date + 20],1),2,'the owner turns Run my emails on');
reset role;
select is((select count(*) from public.workspace_events where tenant_id='00000000-0000-4000-8000-000000000101' and kind='autopilot_changed'),2::bigint,'each save is in the change record');

-- Staff read the rules; another workspace does not.
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000005","role":"authenticated"}',true);
set local role authenticated;
select is((select count(*) from public.campaign_autopilot),1::bigint,'staff read their workspace''s rules');
reset role;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000004","role":"authenticated"}',true);
set local role authenticated;
select is((select count(*) from public.campaign_autopilot where tenant_id='00000000-0000-4000-8000-000000000101'),0::bigint,'another workspace reads nothing');
reset role;

-- The sweep starts the next 15 days in the owner's name.
delete from public.strategy_runs where tenant_id='00000000-0000-4000-8000-000000000101';
select set_config('request.jwt.claims','{}',true);
set local role service_role;
select throws_ok($$select public.autopilot_tick()$$,'42501',null,'only the server worker runs the step');
reset role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
select is(public.autopilot_tick(),1,'a plan starts when there is none');
select is(public.autopilot_tick(),0,'never twice: one plan is open');
reset role;
select is((select autopilot and created_by='00000000-0000-4000-8000-000000000001' and state='pulse_queued'
  from public.strategy_runs where tenant_id='00000000-0000-4000-8000-000000000101'),true,'started by the autopilot, in the owner''s name');

-- After the pulse, GROS chooses the offers (within the owner's limits).
update public.strategy_runs set state='offers_ready', pulse='{"offers":[]}'::jsonb
  where tenant_id='00000000-0000-4000-8000-000000000101';
set local role service_role;
select is(public.autopilot_tick(),1,'a waiting autopilot plan moves on');
reset role;
select is((select offer_pick from public.strategy_runs where tenant_id='00000000-0000-4000-8000-000000000101'),'{"mode":"auto"}'::jsonb,'with GROS choosing the offers');

-- One tap pauses: the autopilot's waiting plan closes, and nothing starts.
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
set local role authenticated;
select lives_ok($$select public.pause_campaign_autopilot('00000000-0000-4000-8000-000000000101',true)$$,'the owner pauses with one tap');
reset role;
select is((select state || ':' || error_code from public.strategy_runs where tenant_id='00000000-0000-4000-8000-000000000101'),'failed:autopilot_paused','the autopilot''s waiting plan is closed');
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
select is(public.autopilot_tick(),0,'a paused autopilot starts nothing');
reset role;

-- A plan the owner started is never closed by a pause.
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
set local role authenticated;
select lives_ok($$select public.pause_campaign_autopilot('00000000-0000-4000-8000-000000000101',false)$$,'and resumes with one tap');
select set_config('test.own',public.start_strategy_run('00000000-0000-4000-8000-000000000101')::text,true);
select lives_ok($$select public.pause_campaign_autopilot('00000000-0000-4000-8000-000000000101',true)$$,'pauses again');
reset role;
select is((select state from public.strategy_runs where id=current_setting('test.own')::uuid),'pulse_queued','the owner''s own plan keeps going');

select * from finish();
rollback;
