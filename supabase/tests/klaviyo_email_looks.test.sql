begin;
select plan(8);

-- CAMP-LOOK-001. Owner ...01 is in workspace 101; workspace 102 is another.
create function pg_temp.as_user(sub text) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',sub,'role','authenticated')::text,true)
$$;

set local role service_role;
insert into public.klaviyo_email_looks(tenant_id,message_id,look) values
  ('00000000-0000-4000-8000-000000000101','LookA','text'),
  ('00000000-0000-4000-8000-000000000101','LookNone',null),
  ('00000000-0000-4000-8000-000000000102','LookOther','design');
select is((select count(*)::integer from public.klaviyo_email_looks where message_id like 'Look%'),3,'the server keeps them, also one without an answer');
select throws_ok($$insert into public.klaviyo_email_looks(tenant_id,message_id,look) values ('00000000-0000-4000-8000-000000000101','LookB','sms')$$,'23514',null,'another look is refused');
select throws_ok($$update public.klaviyo_email_looks set tries=4 where message_id='LookA'$$,'23514',null,'it is tried three times at most');
reset role;

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select is((select count(*)::integer from public.klaviyo_email_looks where message_id in ('LookA','LookNone')),2,'the owner reads the own workspace');
select is((select count(*)::integer from public.klaviyo_email_looks where message_id='LookOther'),0,'and never another one');
select throws_ok($$update public.klaviyo_email_looks set look='design' where message_id='LookA'$$,'42501',null,'the owner cannot change them');
select throws_ok($$insert into public.klaviyo_email_looks(tenant_id,message_id,look) values ('00000000-0000-4000-8000-000000000101','LookC','text')$$,'42501',null,'or add one');
reset role;
set local role anon;
select throws_ok($$select look from public.klaviyo_email_looks$$,'42501',null,'a visitor reads nothing');
reset role;
select * from finish();
rollback;
