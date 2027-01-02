begin;
select plan(10);

-- WIN-IDEAS-001. Owner ...01 is in workspace 101; workspace 102 is another.
create function pg_temp.as_user(sub text) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',sub,'role','authenticated')::text,true)
$$;

set local role service_role;
insert into public.winning_emails(tenant_id,message_id,parts) values
  ('00000000-0000-4000-8000-000000000101','WinA','{"element":"Gift finder"}'),
  ('00000000-0000-4000-8000-000000000102','WinOther','{"element":"Gift finder"}');
insert into public.winning_ideas(tenant_id,month,made_from) values
  ('00000000-0000-4000-8000-000000000101','2031-02','x'),
  ('00000000-0000-4000-8000-000000000102','2031-02','x');
select throws_ok($$update public.winning_emails set tries=4 where message_id='WinA'$$,'23514',null,'an email is tried three times at most');
select throws_ok($$update public.winning_emails set parts='[]' where message_id='WinA'$$,'23514',null,'parts are an object');
select throws_ok($$insert into public.winning_ideas(tenant_id,month) values ('00000000-0000-4000-8000-000000000101','2031-13')$$,'23514',null,'a month that is none is refused');
reset role;

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select is((select count(*)::integer from public.winning_emails where message_id='WinA'),1,'the owner reads the own emails');
select is((select count(*)::integer from public.winning_emails where message_id='WinOther'),0,'and never those of another workspace');
select is((select count(*)::integer from public.winning_ideas where month='2031-02'),1,'the same for the ideas');
select throws_ok($$update public.winning_ideas set ideas='[]'$$,'42501',null,'the owner cannot change ideas');
select throws_ok($$delete from public.winning_emails$$,'42501',null,'or take an email out');
reset role;
set local role anon;
select throws_ok($$select ideas from public.winning_ideas$$,'42501',null,'a visitor reads no ideas');
select throws_ok($$select parts from public.winning_emails$$,'42501',null,'and no emails');
reset role;
select * from finish();
rollback;
