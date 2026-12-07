begin;
select no_plan();

-- INS-BRK-001: competitor breakdowns. Tenant 101: owner ...001. Tenant 102:
-- owner ...004. Synthetic seed only; the brands below are made up.

insert into public.competitor_captures(id,domain,synthetic,status)
  values ('00000000-0000-4000-8000-00000000b001','followed.example',true,'live'),
         ('00000000-0000-4000-8000-00000000b002','elsewhere.example',true,'live');
insert into public.competitor_subscriptions(tenant_id,capture_id,label,created_by)
  values ('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-00000000b001','Followed',
          '00000000-0000-4000-8000-000000000001'),
         ('00000000-0000-4000-8000-000000000102','00000000-0000-4000-8000-00000000b002','Elsewhere',
          '00000000-0000-4000-8000-000000000004');

create function pg_temp.as_user(sub text) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',sub,'role','authenticated')::text,true)
$$;

-- Only the scheduled run (service role) saves.
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
set local role authenticated;
select throws_ok($$select public.save_competitor_breakdown('00000000-0000-4000-8000-00000000b001','{"version":1}','facts',3,30,now(),'',false)$$,
  '42501',null,'a member cannot save a breakdown');
select throws_ok($$insert into public.competitor_breakdowns(capture_id,breakdown,source,emails_read,window_days)
  values ('00000000-0000-4000-8000-00000000b001','{}','facts',1,30)$$,
  '42501',null,'nor write the table directly');
reset role;

select set_config('request.jwt.claims',jsonb_build_object('role','service_role')::text,true);
set local role service_role;
select lives_ok($$select public.save_competitor_breakdown('00000000-0000-4000-8000-00000000b001','{"version":1,"headline":"A"}','facts',3,30,now(),'https://followed.example/logo.png',true)$$,
  'the run saves a breakdown with a logo');
select lives_ok($$select public.save_competitor_breakdown('00000000-0000-4000-8000-00000000b002','{"version":1}','ai',5,30,now(),'',true)$$,
  'and another brand''s, with no logo');
select throws_ok($$select public.save_competitor_breakdown('00000000-0000-4000-8000-00000000b001','{"version":1}','guess',3,30,now(),'',false)$$,
  '23514',null,'only ai or facts');
select throws_ok($$select public.save_competitor_breakdown('00000000-0000-4000-8000-00000000b001','{"version":1}','ai',3,30,now(),'http://plain.example/logo.png',true)$$,
  '23514',null,'a logo must be https');
select throws_ok($$select public.save_competitor_breakdown('00000000-0000-4000-8000-00000000ffff','{"version":1}','ai',3,30,now(),'',false)$$,
  '23503',null,'an unknown brand is refused');
-- Saving again replaces the row; a logo not looked for keeps the stored one.
select lives_ok($$select public.save_competitor_breakdown('00000000-0000-4000-8000-00000000b001','{"version":1,"headline":"B"}','ai',4,30,now(),'',false)$$,
  'a later run replaces it');
reset role;
select is((select breakdown->>'headline'||' '||source||' '||emails_read||' '||logo_url
  from public.competitor_breakdowns where capture_id='00000000-0000-4000-8000-00000000b001'),
  'B ai 4 https://followed.example/logo.png','one row, the newest breakdown, the logo kept');

-- Members read only the brands their workspace follows.
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
set local role authenticated;
select is((select array_agg(capture_id::text) from public.competitor_breakdowns where capture_id::text like '00000000-0000-4000-8000-00000000b%'),
  array['00000000-0000-4000-8000-00000000b001'],'the owner of 101 reads only the brand 101 follows');
reset role;
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
set local role authenticated;
select is((select array_agg(capture_id::text) from public.competitor_breakdowns where capture_id::text like '00000000-0000-4000-8000-00000000b%'),
  array['00000000-0000-4000-8000-00000000b002'],'the owner of 102 reads only its own');
reset role;

-- Unfollowing hides it again.
update public.competitor_subscriptions set active = false
  where capture_id = '00000000-0000-4000-8000-00000000b002';
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
set local role authenticated;
select is((select count(*) from public.competitor_breakdowns where capture_id::text like '00000000-0000-4000-8000-00000000b%'),0::bigint,'an unfollowed brand''s breakdown is not read');
reset role;

-- A brand with no email left loses its breakdown (the run only).
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
set local role authenticated;
select throws_ok($$select public.clear_competitor_breakdown('00000000-0000-4000-8000-00000000b001')$$,
  '42501',null,'a member cannot clear a breakdown');
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','service_role')::text,true);
set local role service_role;
select lives_ok($$select public.clear_competitor_breakdown('00000000-0000-4000-8000-00000000b001')$$,
  'the run clears it');
reset role;
select is((select count(*) from public.competitor_breakdowns where capture_id = '00000000-0000-4000-8000-00000000b001'),
  0::bigint,'and it is gone');

select * from finish();
rollback;
