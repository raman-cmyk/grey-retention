begin;
select no_plan();

-- FLOW-107: the owner asks for a change to one email of a flow, their Claude
-- makes it, and the owner can undo it. Workspace 101: owner ...01, staff
-- ...05. Workspace 102: owner ...04.
create temp table jf(k text primary key,v uuid) on commit drop;
grant all on jf to authenticated,service_role;
create function pg_temp.owner() returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims',jsonb_build_object('sub','00000000-0000-4000-8000-000000000001','role','authenticated')::text,true);
  set local role authenticated;
end $$;
create function pg_temp.id(name text) returns uuid language sql as $$select v from jf where k=name$$;
create function pg_temp.ask(request integer,words text,email smallint default 1::smallint) returns uuid language sql as $$
  select public.ask_journey_flow_change('00000000-0000-4000-8000-000000000101',
    ('00000000-0000-4000-8000-0000000060'||lpad(request::text,2,'0'))::uuid,pg_temp.id('flow'),email,words)
$$;
create function pg_temp.undo(change uuid) returns boolean language sql as $$
  select public.undo_journey_flow_change('00000000-0000-4000-8000-000000000101',pg_temp.id('flow'),change)
$$;
-- The owner's Claude claims the first email, and submits a design for it.
create function pg_temp.claim(lease integer) returns text language plpgsql as $$
declare r text;
begin
  reset role;
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  select public.client_design_claim('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',pg_temp.id('email1'),
    ('00000000-0000-4000-8000-0000000070'||lpad(lease::text,2,'0'))::uuid,'{"version":"v1","text":"Fixture"}')->>'status' into r;
  return r;
end $$;
create function pg_temp.submit(lease integer,version integer,subject text) returns text language sql as $$
  select public.client_design_submit('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',pg_temp.id('email1'),
    ('00000000-0000-4000-8000-0000000070'||lpad(lease::text,2,'0'))::uuid,version,repeat(version::text,64),jsonb_build_object('subject',subject),
    '{"passed":true,"issues":[]}',jsonb_build_object('subject',subject,'preview','p','html','<p>'||subject||'</p>'),
    '00000000-0000-4000-8000-000000000101/'||pg_temp.id('email1')::text||'/'||version||'.jpg')->>'status'
$$;
create function pg_temp.subject() returns text language sql security definer as $$
  select c.draft->>'subject'||' '||c.state||' '||j.status from public.reference_campaigns c
  join public.client_design_jobs j on j.campaign_id=c.id where c.id=pg_temp.id('email1')
$$;

select ok((select relrowsecurity from pg_class where oid='public.journey_flow_changes'::regclass),'changes have RLS');
select ok(not has_table_privilege('authenticated','public.journey_flow_changes','INSERT') and not has_table_privilege('authenticated','public.journey_flow_changes','UPDATE')
  and not has_table_privilege('service_role','public.journey_flow_changes','UPDATE') and not has_table_privilege('anon','public.journey_flow_changes','SELECT'),'nobody writes a change past the commands');
select ok(not bool_or(has_function_privilege(r,'public.ask_journey_flow_change(uuid,uuid,uuid,smallint,text)','execute')
  or has_function_privilege(r,'public.undo_journey_flow_change(uuid,uuid,uuid)','execute')),'only a signed-in owner asks and undoes') from unnest(array['anon','service_role']) r;

select pg_temp.owner();
insert into jf values('flow',public.begin_journey_flow('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000006100','cart',
  '[{"reference":"00000000-0000-4000-8000-000000002101","waitHours":1},{"reference":"00000000-0000-4000-8000-000000002102","waitHours":24}]'));
insert into jf select 'email'||position,campaign_id from public.journey_flow_messages where flow_id=pg_temp.id('flow');

-- An email nobody designed yet takes a request, and there is nothing to undo to.
select lives_ok($$insert into jf values('early',pg_temp.ask(1,'  Keep it very short  '))$$,'the owner asks before the first design');
select is((select words||' '||state||' '||coalesce(before_version::text,'none') from public.journey_flow_changes),'Keep it very short open none','kept in the owner’s words');
select is(pg_temp.ask(1,'Keep it very short'),pg_temp.id('early'),'the same request twice is one change');
select throws_ok($$select pg_temp.ask(1,'Something else')$$,'PT409','Your earlier words were saved','other words are never taken for it');
select throws_ok($$select pg_temp.ask(2,'   ')$$,'22023',null,'words are needed');
select throws_ok($$select pg_temp.ask(2,repeat('a',501))$$,'22023',null,'and not a whole page of them');
select throws_ok($$select pg_temp.ask(2,'x',5::smallint)$$,'22023',null,'only an email of this flow');

select is(pg_temp.claim(1),'claimed','Claude starts');
select pg_temp.owner();
select throws_ok($$select pg_temp.ask(2,'Another subject')$$,'PT409','Claude is working on this email','not while Claude works on it');
select throws_ok($$select pg_temp.undo(pg_temp.id('early'))$$,'PT409','Claude is working on this email','nor undone then');
select pg_temp.claim(1);
select is(pg_temp.submit(1,1,'First'),'awaiting_approval','the first design passes');
select pg_temp.owner();
select is((select state from public.journey_flow_changes),'done','the request is part of it');
select throws_ok($$select pg_temp.undo(pg_temp.id('early'))$$,'PT409','Nothing to go back to','there was no design before it');

-- A change to a ready email, with a second one before Claude starts.
insert into jf values('photo',pg_temp.ask(3,'Bigger photo'));
select is(pg_temp.subject(),'First generating queued','the email waits for Claude and still shows its design');
insert into jf values('words',pg_temp.ask(4,'Shorter words'));
select is((select array_agg(before_version order by seq) from public.journey_flow_changes where state='open'),array[1,1],'both go back to the same design');
select throws_ok(format($$select public.claim_journey_flow_save('00000000-0000-4000-8000-000000000101',%L)$$,pg_temp.id('flow')),'PT409',null,'a flow with an open change is not saved in Klaviyo');
insert into jf values('typo',pg_temp.ask(10,'Shorter wrods'));
select is(pg_temp.undo(pg_temp.id('typo')),false,'one waiting request is taken back alone');
select is((select count(*)::integer from public.journey_flow_changes where state='open'),2,'the others still wait');
select is(pg_temp.subject(),'First generating queued','and Claude still has work');
select is(pg_temp.claim(2),'claimed','a new session claims it');
select is(pg_temp.submit(2,2,'Second'),'awaiting_approval','and the change passes');
select pg_temp.owner();
select is((select count(*)::integer from public.journey_flow_changes where state='done'),3,'both are done');

-- A third, then back one step at a time.
insert into jf values('subject',pg_temp.ask(5,'Another subject'));
select pg_temp.claim(3);
select pg_temp.submit(3,3,'Third');
select pg_temp.owner();
select is(pg_temp.subject(),'Third ready awaiting_approval','the third design is the email');
select is(pg_temp.undo(pg_temp.id('subject')),true,'the owner undoes the last change');
select is(pg_temp.subject(),'Second ready awaiting_approval','the design from before is back and ready');
select lives_ok($$select pg_temp.undo(pg_temp.id('subject'))$$,'a second click does nothing');
select is((select array_agg(state order by seq) from public.journey_flow_changes),array['done','done','done','undone','undone'],'the earlier changes stay');
reset role;
select is((select version||' '||(design->>'subject') from public.client_design_submissions where job_id=pg_temp.id('email1') order by version desc limit 1),'4 Second','Claude would start from the design that is back');
select pg_temp.owner();
select lives_ok($$select pg_temp.undo(pg_temp.id('photo'))$$,'and the ones made together before it');
select is(pg_temp.subject(),'First ready awaiting_approval','back to the first design');
select is((select array_agg(state order by seq) from public.journey_flow_changes),array['done','undone','undone','undone','undone'],'both are undone');

-- An open change is taken back before Claude starts: nothing is lost.
insert into jf values('open',pg_temp.ask(6,'Fewer words'));
select lives_ok($$select pg_temp.undo(pg_temp.id('open'))$$,'the owner takes a request back');
select is(pg_temp.subject(),'First ready awaiting_approval','the email is ready again');
reset role;
select is((select max(version) from public.client_design_submissions where job_id=pg_temp.id('email1')),5,'without another copy of the same design');

-- Who may ask.
select set_config('request.jwt.claims',jsonb_build_object('sub','00000000-0000-4000-8000-000000000005','role','authenticated')::text,true);
set local role authenticated;
select throws_ok($$select pg_temp.ask(7,'Hello')$$,'42501',null,'staff cannot ask');
select throws_ok($$select pg_temp.undo(pg_temp.id('photo'))$$,'42501',null,'nor undo');
select is((select count(*)::integer from public.journey_flow_changes),6,'staff can read them');
select set_config('request.jwt.claims',jsonb_build_object('sub','00000000-0000-4000-8000-000000000004','role','authenticated')::text,true);
select is((select count(*)::integer from public.journey_flow_changes),0,'another store cannot');
select throws_ok(format($$select public.ask_journey_flow_change('00000000-0000-4000-8000-000000000102','00000000-0000-4000-8000-000000006099',%L,1::smallint,'Hello')$$,pg_temp.id('flow')),'PT409',null,'nor ask through its own workspace');
select throws_ok(format($$select public.undo_journey_flow_change('00000000-0000-4000-8000-000000000102',%L,%L)$$,pg_temp.id('flow'),pg_temp.id('photo')),'22023',null,'nor undo that way');

-- A flow that is in Klaviyo is not changed here.
reset role;
insert into public.journey_flow_saves(flow_id,tenant_id,state,token,klaviyo_flow_id) values(pg_temp.id('flow'),'00000000-0000-4000-8000-000000000101','saved',gen_random_uuid(),'Abc123');
select pg_temp.owner();
select throws_ok($$select pg_temp.ask(8,'Bigger photo')$$,'PT409','This flow is in Klaviyo','a saved flow keeps what Klaviyo has');
reset role;
update public.journey_flow_saves set sending='gone',sending_at=now();
select pg_temp.owner();
select throws_ok($$select pg_temp.ask(8,'Bigger photo')$$,'PT409','This flow is in Klaviyo','not even just after Klaviyo said it is gone');
reset role;
delete from public.journey_flow_saves;

-- Claude reported a problem and still builds the draft: nobody takes the
-- email away. After the draft is saved the owner can ask, and the reason it
-- stopped stays until a design passes.
update public.client_design_jobs set status='needs_you',lease=gen_random_uuid(),lease_started_at=now()+interval '1 second',lease_until=now()+interval '1 hour',problem='Wrong price' where id=pg_temp.id('email1');
update public.reference_campaigns set state='failed',error='Wrong price' where id=pg_temp.id('email1');
select pg_temp.owner();
select throws_ok($$select pg_temp.ask(8,'Bigger photo')$$,'PT409','Claude is working on this email','a draft being built is not lost');
reset role;
update public.client_design_jobs set lease_started_at=now()-interval '1 second' where id=pg_temp.id('email1');
select pg_temp.owner();
insert into jf values('look',pg_temp.ask(8,'Bigger photo'));
reset role;
select is((select status||' '||coalesce(lease::text,'free') from public.client_design_jobs where id=pg_temp.id('email1')),'queued free','a saved draft can be changed');
select is((select error from public.reference_campaigns where id=pg_temp.id('email1')),'Wrong price','and still says what was wrong');
select pg_temp.owner();
select is(pg_temp.undo(pg_temp.id('look')),false,'there was no ready design to go back to');

-- A check failed and Claude's hour still runs (FLOW-120): the draft it saved
-- can be changed, or picked up by a new Claude.
reset role;
create function pg_temp.failed() returns void language plpgsql security definer as $$ begin
  update public.client_design_jobs set status='qa_failed',lease=gen_random_uuid(),worker='00000000-0000-4000-8000-000000000001',
    lease_started_at=now()-interval '1 second',lease_until=now()+interval '1 hour',problem=null where id=pg_temp.id('email1');
  update public.reference_campaigns set state='generating',error='Wrong price' where id=pg_temp.id('email1');
end $$;
select pg_temp.failed();
select pg_temp.owner();
select lives_ok($$insert into jf values('failed',pg_temp.ask(20,'Bigger photo'))$$,'a draft that failed a check can be changed at once');
reset role;
select is((select status||' '||coalesce(lease::text,'free') from public.client_design_jobs where id=pg_temp.id('email1')),'queued free','and the old lease is gone');
select pg_temp.owner();
select is(pg_temp.undo(pg_temp.id('failed')),false,'taken back again');
reset role;
select pg_temp.failed();
select is(pg_temp.claim(30),'claimed','a new Claude picks it up');
reset role;
-- Taken back while the Claude that read it may still correct its draft.
insert into public.journey_flow_changes(tenant_id,flow_id,campaign_id,actor_id,request_key,words)
  select tenant_id,flow_id,campaign_id,actor_id,gen_random_uuid(),'Red button' from public.journey_flow_changes where id=pg_temp.id('failed');
insert into jf select 'read',id from public.journey_flow_changes where words='Red button';
update public.client_design_jobs set status='qa_failed',lease_started_at=now()-interval '1 second' where id=pg_temp.id('email1');
select pg_temp.owner();
select is(pg_temp.undo(pg_temp.id('read')),false,'a request Claude read can be taken back');
reset role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
select throws_ok($$select public.client_design_renew('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',pg_temp.id('email1'),'00000000-0000-4000-8000-000000007030')$$,'PT409',null,'and that Claude cannot save it any more');
select is(pg_temp.claim(32),'claimed','only a new one that no longer reads it');
reset role;
select throws_ok($$select pg_temp.claim(31)$$,'PT409',null,'but not one that is being built');
reset role;
select pg_temp.failed();
-- The versions run out before they break.
reset role;
insert into public.client_design_submissions(job_id,version,digest,design,qa,playbook_version)
  select job_id,97,digest,design,qa,playbook_version from public.client_design_submissions where job_id=pg_temp.id('email1') and version=1;
select pg_temp.owner();
select throws_ok($$select pg_temp.ask(11,'Bigger photo')$$,'PT409','Too many versions','the last versions are kept for an undo');
reset role;
update public.journey_flows set state='cancelled' where id=pg_temp.id('flow');
select pg_temp.owner();
select throws_ok($$select pg_temp.ask(9,'Bigger photo')$$,'PT409','This flow was deleted','a deleted flow is not changed');

reset role;
select * from finish();
rollback;
