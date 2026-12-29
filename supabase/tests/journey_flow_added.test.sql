begin;
select no_plan();

-- FLOW-121: the owner adds a message to a flow, and can undo it.
-- Workspace 101: owner ...01, staff ...05. Workspace 102: owner ...04.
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
  select jsonb_agg(jsonb_build_array(position,wait_hours*60+wait_minutes) order by wait_hours,wait_minutes)
  from public.journey_flow_messages where flow_id=pg_temp.id('flow') and removed_at is null
$$;
create function pg_temp.request(n integer) returns uuid language sql as $$select ('00000000-0000-4000-8000-0000000062'||lpad(n::text,2,'0'))::uuid$$;
create function pg_temp.add(n integer,kind text,minutes integer,about text default null,seen jsonb default pg_temp.seen(),words text default 'Add it',look uuid default '00000000-0000-4000-8000-000000002101') returns uuid language sql as $$
  select public.add_journey_flow_message('00000000-0000-4000-8000-000000000101',pg_temp.request(n),pg_temp.id('flow'),kind,words,seen,minutes,about,look)
$$;
create function pg_temp.move(message integer,minutes integer) returns uuid language sql as $$
  select public.time_journey_flow_message('00000000-0000-4000-8000-000000000101',gen_random_uuid(),pg_temp.id('flow'),message::smallint,'Then',pg_temp.seen(),minutes)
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

select ok(not bool_or(has_function_privilege(r,'public.add_journey_flow_message(uuid,uuid,uuid,text,text,jsonb,integer,text,uuid)','execute')),'only a signed-in owner adds a message')
from unnest(array['anon','service_role']) r;
select ok(not bool_or(has_function_privilege('authenticated',f,'execute')),'the helpers are for the commands only')
from unnest(array['private.journey_flow_seen(uuid)','private.journey_flow_message_name(uuid,smallint)','private.journey_flow_fits(uuid,smallint,integer)','private.journey_flow_place(uuid,jsonb)']) f;

-- A flow with emails only: after 1 hour and after 1 day.
select pg_temp.as_user('01');
insert into jt values('flow',public.begin_journey_flow('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000006290','cart',
  '[{"reference":"00000000-0000-4000-8000-000000002101","waitHours":1},{"reference":"00000000-0000-4000-8000-000000002102","waitHours":24}]'));

-- A text between them.
select lives_ok($$insert into jt values('text',pg_temp.add(1,'text',270,'  how we make it ',words=>' Add a text after 4.5 hours about how we make it ',look=>null))$$,'the owner adds a text');
select is(pg_temp.seen(),'[[1,60],[3,270],[2,1440]]'::jsonb,'it has its own number and goes out between the emails');
select is((select what||' '||state||' '||message||' '||coalesce(from_minutes::text,'new')||' '||to_minutes||' '||words from public.journey_flow_changes),
  'add done Text 1 new 270 Add a text after 4.5 hours about how we make it','kept in the owner’s words');
select is((select string_agg(m->>'position','' order by n) from jsonb_array_elements(pg_temp.built()->'messages') with ordinality x(m,n)),'132','the page shows them as they are sent');
select is((select (m->>'added')||' '||(m->>'about')||' '||(m->>'channel')||' '||(m->>'status') from jsonb_array_elements(pg_temp.built()->'messages') m where m->>'position'='3'),'true how we make it text queued','and what was added');
select is(pg_temp.built()->>'texts','false','the flow was still built without texts');
select is(pg_temp.told(3)-'pack',jsonb_build_object('flow',pg_temp.id('flow'),'kind','cart','position',3,'of',3,'waitHours',4,'waitMinutes',30,
  'nth',2,'own','{"nth":1,"of":1}'::jsonb,'added','{"channel":"text","about":"how we make it"}'::jsonb),'its task says what it is');
select is(pg_temp.told(2)-'pack'-'flow'-'kind','{"position":2,"of":3,"waitHours":24,"nth":3,"own":{"nth":2,"of":2},"beside":["how we make it"]}'::jsonb,'and the others know their place and what it is about');
select is(pg_temp.add(1,'text',270,null,'[]','Add a text after 4.5 hours about how we make it'),pg_temp.id('text'),'the same request twice adds one text');
select throws_ok($$select pg_temp.add(1,'text',270)$$,'PT409','Your earlier words were saved','other words are never taken for it');

-- What cannot be added.
select throws_ok($$select pg_temp.add(2,'email',1440)$$,'PT409','Another message goes out then','never two at once');
select throws_ok($$select pg_temp.add(2,'email',2880,null,'[[1,60],[2,1440]]')$$,'PT409','This flow changed','not from an old page');
select throws_ok($$select pg_temp.add(2,'email',2880,look=>null)$$,'22023',null,'an email needs a look');
select throws_ok($$select pg_temp.add(2,'push',2880)$$,'22023',null,'only an email or a text');
select throws_ok($$select pg_temp.add(2,'email',302401)$$,'22023',null,'not after 210 days');
select throws_ok($$select pg_temp.add(2,'email',-1)$$,'22023',null,'nor before the start');
select throws_ok($$select pg_temp.add(2,'email',null)$$,'22023',null,'nor without a time');
select throws_ok($$select pg_temp.add(2,'email',2880,repeat('a',301))$$,'22023',null,'nor with a story of its own');
select throws_ok($$select pg_temp.add(2,'email',2880,null,null)$$,'22023',null,'nor without saying what was seen');

-- An added message moves like any other, and keeps its side.
select throws_ok($$select pg_temp.move(1,300)$$,'PT409','Another message goes out then','an email never moves past it');
select throws_ok($$select pg_temp.move(3,1440)$$,'PT409','Another message goes out then','nor at the time of another');
select lives_ok($$insert into jt values('moved',pg_temp.move(3,600))$$,'it can move between them');
select is((select message from public.journey_flow_changes where id=pg_temp.id('moved')),'Text 1','by its name on the page');
select throws_ok($$select pg_temp.undo(pg_temp.id('text'))$$,'PT409','Undo the newer change first','the newest change goes first');
select lives_ok($$select pg_temp.undo(pg_temp.id('moved'))$$,'and is taken back');

-- Taken out by name, with another message at its time since.
insert into jt values('no text',pg_temp.move(3,null));
select is(pg_temp.told(2)-'pack'-'flow'-'kind','{"position":2,"of":2,"waitHours":24,"removed":[3]}'::jsonb,'without it the others say what they said before');
insert into jt values('same time',pg_temp.add(3,'email',270));
select is((select position from public.journey_flow_messages where campaign_id=(select campaign_id from public.journey_flow_changes where id=pg_temp.id('same time'))),4::smallint,'a number is never used again');
select is((select message from public.journey_flow_changes where id=pg_temp.id('same time')),'Email 2','the new email is the second one now');
select throws_ok($$select pg_temp.undo(pg_temp.id('no text'))$$,'PT409','Another message goes out then','the text does not come back at the same time');
select is(pg_temp.undo(pg_temp.id('same time')),true,'the owner takes the new email back');
select is(pg_temp.seen(),'[[1,60],[2,1440]]'::jsonb,'it is out of the flow');
select is(pg_temp.job(4),'cancelled','and no Claude makes it');
select lives_ok($$select pg_temp.undo(pg_temp.id('same time'))$$,'a second click does nothing');
select is(pg_temp.undo(pg_temp.id('no text')),true,'then the text comes back');
select is(pg_temp.job(3),'queued','for Claude to write');

-- Six messages at most.
select lives_ok(format($$select pg_temp.add(%s,'email',%s)$$,n,n*1440),'one more') from generate_series(5,7) n;
select throws_ok($$select pg_temp.add(8,'email',14400)$$,'PT409','A flow has six messages at most','never seven');
insert into jt values('out',pg_temp.move(2,null));
select lives_ok($$select pg_temp.add(9,'email',14400)$$,'until one is out');
select throws_ok($$select pg_temp.undo(pg_temp.id('out'))$$,'PT409','A flow has six messages at most','and that one waits for room');

-- One email always stays.
do $$ declare p smallint; begin
  for p in select (x->>0)::smallint from jsonb_array_elements(pg_temp.seen()) x where x->>0 not in ('3','5') loop perform pg_temp.move(p,null); end loop;
end $$;
select is(pg_temp.seen(),'[[3,270],[5,7200]]'::jsonb,'one added email is left, with the text');
select throws_ok(format($$select pg_temp.undo(%L)$$,(select id from public.journey_flow_changes where request_key=pg_temp.request(5))),'PT409','A flow has at least one email','the last email stays');

-- Claude claims an added text and saves its words like any other.
reset role;
insert into jt select 'job',campaign_id from public.journey_flow_messages where flow_id=pg_temp.id('flow') and position=3;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
select is(public.client_design_claim('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',pg_temp.id('job'),'00000000-0000-4000-8000-0000000062ff','{"version":"v1","text":"Fixture"}')->>'status','claimed','Claude takes the added text');
select pg_temp.as_user('01');
select throws_ok($$select pg_temp.undo(pg_temp.id('text'))$$,'PT409','Claude is working on this email','nobody takes it away then');
reset role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
select is(public.client_design_submit_text('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',pg_temp.id('job'),'00000000-0000-4000-8000-0000000062ff',1,'Made by hand, every one of them.')->>'status','awaiting_approval','and saves its words');

-- Not once it is on its way to Klaviyo.
reset role;
update public.client_design_jobs set status='awaiting_approval' where status='queued' and campaign_id in (select campaign_id from public.journey_flow_messages where flow_id=pg_temp.id('flow'));
select pg_temp.as_user('01');
savepoint claimed;
select ok(public.claim_journey_flow_save('00000000-0000-4000-8000-000000000101',pg_temp.id('flow'))->>'token' is not null,'the flow with added messages can be saved');
select throws_ok($$select pg_temp.add(10,'email',20160)$$,'PT409','This flow is in Klaviyo','nothing is added while it is saved in Klaviyo');
select throws_ok($$select pg_temp.undo(pg_temp.id('text'))$$,'PT409','This flow is in Klaviyo','and nothing added is taken back');
rollback to claimed;

-- Who may do it.
select pg_temp.as_user('05');
select throws_ok($$select pg_temp.add(11,'email',20160)$$,'42501',null,'staff cannot');
select throws_ok($$select pg_temp.undo(pg_temp.id('text'))$$,'42501',null,'nor undo');
select pg_temp.as_user('04');
select throws_ok(format($$select public.add_journey_flow_message('00000000-0000-4000-8000-000000000102',gen_random_uuid(),%L,'text','Add it','[]',60)$$,pg_temp.id('flow')),'PT409','This flow was deleted','another store cannot reach it');
select throws_ok($$select pg_temp.add(11,'email',20160)$$,'42501',null,'nor by naming this one');
select throws_ok(format($$select public.undo_journey_flow_change('00000000-0000-4000-8000-000000000102',%L,%L)$$,pg_temp.id('flow'),pg_temp.id('text')),'22023',null,'nor undo there');

-- A flow built with texts, whose first message is out.
reset role;
update public.journey_flows set state='cancelled' where id=pg_temp.id('flow');
delete from jt;
select pg_temp.as_user('01');
insert into jt values('flow',public.begin_journey_flow('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000006291','welcome',
  '[{"reference":"00000000-0000-4000-8000-000000002101","waitHours":0},{"reference":"00000000-0000-4000-8000-000000002101","waitHours":0,"waitMinutes":10,"channel":"text"},{"reference":"00000000-0000-4000-8000-000000002102","waitHours":48}]'));
select lives_ok($$select pg_temp.move(1,null)$$,'the first email is out');
select lives_ok($$insert into jt values('more',pg_temp.add(20,'email',1440))$$,'an email comes in');
select is(pg_temp.told(4)-'pack'-'flow','{"kind":"welcome","position":4,"of":3,"waitHours":24,"waitMinutes":0,"texts":true,"removed":[1],"nth":2,"own":{"nth":1,"of":2},"added":{"channel":"email","about":null}}'::jsonb,'it takes nothing from the one that is out');
insert into jt values('gone',pg_temp.move(4,null));
select throws_ok($$select pg_temp.undo(pg_temp.id('more'))$$,'PT409','This message was taken out of the flow','what was taken out since is not taken back twice');
reset role;
update public.journey_flow_messages set position=30 where flow_id=pg_temp.id('flow') and position=4;
select pg_temp.as_user('01');
select throws_ok($$select pg_temp.add(21,'email',1440)$$,'PT409','Too many messages were added','the numbers end at 30');

reset role;
select * from finish();
rollback;
