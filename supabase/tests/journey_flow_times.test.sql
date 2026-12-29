begin;
select no_plan();

-- FLOW-117: the owner changes when a message goes out, or takes it out of
-- the flow, and can undo it. Workspace 101: owner ...01, staff ...05.
-- Workspace 102: owner ...04.
create temp table jt(k text primary key,v uuid) on commit drop;
grant all on jt to authenticated,service_role;
create function pg_temp.as_user(who text) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims',jsonb_build_object('sub','00000000-0000-4000-8000-0000000000'||who,'role','authenticated')::text,true);
  set local role authenticated;
end $$;
create function pg_temp.id(name text) returns uuid language sql as $$select v from jt where k=name$$;
create function pg_temp.seen() returns jsonb language sql security definer as $$
  select jsonb_agg(jsonb_build_array(position,wait_hours*60+wait_minutes) order by position)
  from public.journey_flow_messages where flow_id=pg_temp.id('flow') and removed_at is null
$$;
create function pg_temp.move(request integer,message integer,minutes integer,seen jsonb default pg_temp.seen(),words text default 'Send it then') returns uuid language sql as $$
  select public.time_journey_flow_message('00000000-0000-4000-8000-000000000101',
    ('00000000-0000-4000-8000-0000000061'||lpad(request::text,2,'0'))::uuid,pg_temp.id('flow'),message::smallint,words,seen,minutes)
$$;
create function pg_temp.undo(change uuid) returns boolean language sql as $$
  select public.undo_journey_flow_change('00000000-0000-4000-8000-000000000101',pg_temp.id('flow'),change)
$$;
create function pg_temp.built() returns jsonb language sql as $$
  select public.journey_flows_built('00000000-0000-4000-8000-000000000101',pg_temp.id('flow'))->0
$$;
create function pg_temp.told(message integer) returns jsonb language sql security definer as $$
  select c.checkpoint->'journeyFlow' from public.journey_flow_messages m join public.reference_campaigns c on c.id=m.campaign_id
  where m.flow_id=pg_temp.id('flow') and m.position=message
$$;
create function pg_temp.job(message integer) returns text language sql security definer as $$
  select j.status from public.journey_flow_messages m join public.client_design_jobs j on j.campaign_id=m.campaign_id
  where m.flow_id=pg_temp.id('flow') and m.position=message
$$;

select ok(not bool_or(has_function_privilege(r,'public.time_journey_flow_message(uuid,uuid,uuid,smallint,text,jsonb,integer)','execute')),'only a signed-in owner changes a time')
from unnest(array['anon','service_role']) r;
select ok(not has_table_privilege('authenticated','public.journey_flow_messages','UPDATE'),'nobody writes a time past the command');

-- Email 1 hour, text 4 hours, email 1 day.
select pg_temp.as_user('01');
insert into jt values('flow',public.begin_journey_flow('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000006190','cart',
  '[{"reference":"00000000-0000-4000-8000-000000002101","waitHours":1},{"reference":"00000000-0000-4000-8000-000000002101","waitHours":4,"channel":"text"},{"reference":"00000000-0000-4000-8000-000000002102","waitHours":24}]'));

-- Another time.
select lives_ok($$insert into jt values('two days',pg_temp.move(1,3,2880,words=>'  Send the second email after 2 days '))$$,'the owner moves the second email');
select is(pg_temp.seen(),'[[1,60],[2,240],[3,2880]]'::jsonb,'it goes out after 2 days');
select is((select what||' '||state||' '||message||' '||from_minutes||' '||to_minutes||' '||words from public.journey_flow_changes),
  'time done Email 2 1440 2880 Send the second email after 2 days','kept in the owner’s words, by its name on the page');
select is(pg_temp.told(3)->>'waitHours','48','its design task says so too');
select is(pg_temp.told(3)->>'kind','cart','and still what it is');
select is(pg_temp.job(3),'queued','no Claude is asked for it');
select is(pg_temp.move(1,3,2880,'[]','Send the second email after 2 days'),pg_temp.id('two days'),'the same request twice is one change');
select throws_ok($$select pg_temp.move(1,3,2880)$$,'PT409','Your earlier words were saved','other words are never taken for it');
select throws_ok($$select pg_temp.move(2,3,2880)$$,'22023',null,'it goes out then already');
select throws_ok($$select pg_temp.move(2,1,240)$$,'PT409','Another message goes out then','never two at once');
select throws_ok($$select pg_temp.move(2,1,300)$$,'PT409','Another message goes out then','never past the next one');
select throws_ok($$select pg_temp.move(2,3,239)$$,'PT409','Another message goes out then','nor before the one before');
select throws_ok($$select pg_temp.move(2,3,302401)$$,'22023',null,'not after 210 days');
select throws_ok($$select pg_temp.move(2,1,-1)$$,'22023',null,'nor before the start');
select throws_ok($$select pg_temp.move(2,9,90)$$,'22023',null,'only a message of this flow');
select throws_ok($$select pg_temp.move(2,1,90,'[[1,60],[2,240],[3,1440]]')$$,'PT409','This flow changed','not from an old page');
select throws_ok($$select pg_temp.move(2,1,90,null)$$,'22023',null,'nor without saying what was seen');
select lives_ok($$select pg_temp.move(2,1,90)$$,'an email can wait an hour and a half');
select is((select (pg_temp.told(1)->>'waitHours')||' '||(pg_temp.told(1)->>'waitMinutes')),'1 30','in hours and minutes');

-- Whatever writes a design task, its place in the flow stays the tables' own.
reset role;
update public.reference_campaigns set checkpoint=checkpoint||'{"journeyFlow":{"flow":"x","waitHours":7}}' where id=(select campaign_id from public.journey_flow_messages where flow_id=pg_temp.id('flow') and position=3);
select is(pg_temp.told(3)-'pack'-'texts'-'waitMinutes',jsonb_build_object('flow',pg_temp.id('flow'),'kind','cart','position',3,'of',3,'waitHours',48),'nothing else can say another time');

-- Out of the flow, and back.
select pg_temp.as_user('01');
select lives_ok($$insert into jt values('no text',pg_temp.move(3,2,null))$$,'the owner takes the text out');
select is(pg_temp.seen(),'[[1,90],[3,2880]]'::jsonb,'the others keep their place');
select is((select message||' '||what||' '||from_minutes||' '||coalesce(to_minutes::text,'out') from public.journey_flow_changes where id=pg_temp.id('no text')),'Text 1 remove 240 out','and what was taken out is said');
select is(pg_temp.job(2),'cancelled','no Claude can write it any more');
select is(jsonb_array_length(pg_temp.built()->'messages'),2,'the page shows two messages');
select is(pg_temp.built()->>'texts','true','and still which version was built');
select is((pg_temp.told(3)->>'of')||' '||(pg_temp.told(3)->'removed')::text,'2 [2]','the other design tasks know it is gone');
select throws_ok(format($$select public.ask_journey_flow_change('00000000-0000-4000-8000-000000000101',gen_random_uuid(),%L,2::smallint,'Shorter')$$,pg_temp.id('flow')),'PT409','This message was taken out of the flow','it takes no changes');
select throws_ok($$select pg_temp.move(4,2,300)$$,'PT409','This message was taken out of the flow','and no time');
select lives_ok($$insert into jt values('early',pg_temp.move(4,3,180))$$,'the second email takes its time');
select is(pg_temp.undo(pg_temp.id('early')),true,'which the owner takes back');
select lives_ok($$insert into jt values('early 2',pg_temp.move(5,3,200))$$,'and does again');
select throws_ok($$select pg_temp.undo(pg_temp.id('no text'))$$,'PT409','Another message goes out then','the text does not come back out of order');
select is(pg_temp.undo(pg_temp.id('early 2')),true,'until its place is free');
select is(pg_temp.undo(pg_temp.id('no text')),true,'then it is back');
select is(pg_temp.seen(),'[[1,90],[2,240],[3,2880]]'::jsonb,'at the time it had');
select is(pg_temp.job(2),'queued','for Claude to write');
select is((pg_temp.told(3)->>'of')||' '||coalesce(pg_temp.told(3)->>'removed','none'),'3 none','the design tasks know');
select lives_ok($$select pg_temp.undo(pg_temp.id('no text'))$$,'a second click does nothing');
select is(pg_temp.seen(),'[[1,90],[2,240],[3,2880]]'::jsonb,'really nothing');

-- Two moves of one email: the newest one first.
insert into jt values('three days',pg_temp.move(6,3,4320));
select throws_ok($$select pg_temp.undo(pg_temp.id('two days'))$$,'PT409','Undo the newer change first','the older one waits');
select lives_ok($$select pg_temp.undo(pg_temp.id('three days'))$$,'the newer one is taken back');
select lives_ok($$select pg_temp.undo(pg_temp.id('two days'))$$,'then the older one');
select is(pg_temp.told(3)->>'waitHours','24','the email goes out as it was built');

-- A ready email keeps its design, and one email always stays.
reset role;
update public.client_design_jobs set status='awaiting_approval' where campaign_id=(select campaign_id from public.journey_flow_messages where flow_id=pg_temp.id('flow') and position=1);
update public.reference_campaigns set state='ready',draft='{"subject":"Hello","preview":"p","html":"<p>Hi</p>"}' where id=(select campaign_id from public.journey_flow_messages where flow_id=pg_temp.id('flow') and position=1);
select pg_temp.as_user('01');
select lives_ok($$select pg_temp.move(7,1,60)$$,'a ready email can move');
select is(pg_temp.job(1),'awaiting_approval','and stays ready');
insert into jt values('no first',pg_temp.move(8,1,null));
select throws_ok($$select pg_temp.move(9,3,null)$$,'PT409','A flow has at least one email','the last email stays');
select throws_ok(format($$select public.claim_journey_flow_save('00000000-0000-4000-8000-000000000101',%L)$$,pg_temp.id('flow')),'PT409','Not every email is ready','a flow still waits for the ones that are left');
reset role;
update public.client_design_jobs set status='awaiting_approval' where status='queued' and campaign_id in (select campaign_id from public.journey_flow_messages where flow_id=pg_temp.id('flow'));
select pg_temp.as_user('01');
savepoint claimed;
select ok(public.claim_journey_flow_save('00000000-0000-4000-8000-000000000101',pg_temp.id('flow'))->>'token' is not null,'and does not wait for the one taken out');
select throws_ok($$select pg_temp.move(10,3,4320)$$,'PT409','This flow is in Klaviyo','no time changes while it is saved in Klaviyo');
select throws_ok($$select pg_temp.undo(pg_temp.id('no first'))$$,'PT409','This flow is in Klaviyo','and nothing comes back');
rollback to claimed;
select pg_temp.as_user('01');
select lives_ok($$select pg_temp.undo(pg_temp.id('no first'))$$,'the first email comes back');
select is(pg_temp.job(1)||' '||(pg_temp.built()#>>'{messages,0,subject}'),'awaiting_approval Hello','ready, with its design');

-- A message Claude stopped on, or needs the owner for, comes back like that,
-- and Claude can take it again.
create function pg_temp.round_trip(was text) returns text language plpgsql as $$
declare c uuid; r text;
begin
  reset role;
  select campaign_id into c from public.journey_flow_messages where flow_id=pg_temp.id('flow') and position=2;
  update public.client_design_jobs set status=was,lease=gen_random_uuid(),lease_started_at=now()-interval '2 hours',lease_until=now()-interval '1 hour' where campaign_id=c;
  update public.reference_campaigns set state='generating' where id=c;
  perform pg_temp.as_user('01');
  perform pg_temp.undo(public.time_journey_flow_message('00000000-0000-4000-8000-000000000101',gen_random_uuid(),pg_temp.id('flow'),2::smallint,'Remove text 1',pg_temp.seen(),null));
  r:=pg_temp.job(2);
  reset role;
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  return r||' '||(public.client_design_claim('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',c,gen_random_uuid(),'{"version":"v1","text":"Fixture"}')->>'status');
end $$;
select is(pg_temp.round_trip(s),s||' claimed',s||' comes back as it was') from unnest(array['claimed','qa_failed','needs_you']) s;

-- Not under Claude's hands.
reset role;
update public.client_design_jobs set status='claimed',lease=gen_random_uuid(),lease_started_at=now(),lease_until=now()+interval '1 hour'
where campaign_id=(select campaign_id from public.journey_flow_messages where flow_id=pg_temp.id('flow') and position=3);
select pg_temp.as_user('01');
select throws_ok($$select pg_temp.move(11,3,4320)$$,'PT409','Claude is working on this email','not while Claude works on it');
select throws_ok($$select pg_temp.move(11,3,null)$$,'PT409','Claude is working on this email','nor is it taken away then');
select lives_ok($$select pg_temp.move(11,1,30)$$,'another message can move meanwhile');

-- Who may do it.
select pg_temp.as_user('05');
select throws_ok($$select pg_temp.move(12,1,45)$$,'42501',null,'staff cannot');
select throws_ok($$select pg_temp.undo(pg_temp.id('no first'))$$,'42501',null,'nor undo');
select pg_temp.as_user('04');
select throws_ok(format($$select public.time_journey_flow_message('00000000-0000-4000-8000-000000000102',gen_random_uuid(),%L,1::smallint,'Now','[]',0)$$,pg_temp.id('flow')),'PT409','This flow was deleted','another store cannot reach it');
select throws_ok(format($$select public.undo_journey_flow_change('00000000-0000-4000-8000-000000000102',%L,%L)$$,pg_temp.id('flow'),pg_temp.id('no text')),'22023',null,'nor undo there');

reset role;
select * from finish();
rollback;
