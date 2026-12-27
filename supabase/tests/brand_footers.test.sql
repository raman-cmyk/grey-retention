begin;
select plan(11);

-- GROS-FOOTER-001. Tenant 101: owner ...001, admin ...006, staff ...005.
-- Tenant 102: owner ...004. Synthetic seed only.
create function pg_temp.as_user(sub text) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',sub,'role','authenticated')::text,true)
$$;

select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
set local role authenticated;
select is((select count(*) from public.brand_footers),0::bigint,'no footer chosen yet');
select lives_ok($$select public.set_brand_footer('00000000-0000-4000-8000-000000000101','logo')$$,'the owner chooses');
select lives_ok($$select public.set_brand_footer('00000000-0000-4000-8000-000000000101','band')$$,'and changes it');
select is((select string_agg(style,',') from public.brand_footers),'band','one row keeps the last choice');
select throws_ok($$select public.set_brand_footer('00000000-0000-4000-8000-000000000101','loud')$$,'23514',null,'an unknown footer is refused');
select throws_ok($$insert into public.brand_footers(tenant_id,style) values('00000000-0000-4000-8000-000000000101','logo')$$,'42501',null,'no direct writes');
select throws_ok($$select public.set_brand_footer('00000000-0000-4000-8000-000000000102','logo')$$,'42501',null,'another workspace is refused');

select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
select is((select style from public.brand_footers),'band','staff read the choice');
select throws_ok($$select public.set_brand_footer('00000000-0000-4000-8000-000000000101','logo')$$,'42501',null,'staff cannot change it');
select pg_temp.as_user('00000000-0000-4000-8000-000000000006');
select throws_ok($$select public.set_brand_footer('00000000-0000-4000-8000-000000000101','logo')$$,'42501',null,'an admin cannot change it');
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select is((select count(*) from public.brand_footers),0::bigint,'another workspace never sees it');

select * from finish();
rollback;
