begin;
select plan(17);

-- UI-BRAND-9: the owner hides a product or pushes it first. Owner ...01 and
-- staff ...05 are in workspace 101; owner ...04 runs workspace 102.
insert into public.products(id, tenant_id, title, url, stock_observed_at, source, synthetic)
  values ('00000000-0000-4000-8000-00000000c001','00000000-0000-4000-8000-000000000101','Field jacket','https://cedar-lane.example/p/jacket',now(),'fixture',true),
         ('00000000-0000-4000-8000-00000000c002','00000000-0000-4000-8000-000000000101','Trail cap','https://cedar-lane.example/p/cap',now(),'fixture',true);
create function pg_temp.state(p uuid) returns text language sql as $$
  select concat_ws(' ', featurable, coalesce(hidden_reason,'-'), owner_hidden_at is not null, owner_first_at is not null,
    coalesce(read_featurable::text,'-'), coalesce(read_hidden_reason,'-')) from public.products where id = p
$$;

select ok(has_function_privilege('authenticated','public.set_product_choice(uuid,uuid,text)','execute')
  and not has_function_privilege('anon','public.set_product_choice(uuid,uuid,text)','execute')
  and not has_function_privilege('service_role','public.set_product_choice(uuid,uuid,text)','execute'),'a signed-in person only');
select ok(not bool_or(has_function_privilege(r,'private.keep_owner_product_choice()','execute')),'the trigger function stays private')
  from unnest(array['anon','authenticated','service_role']) r;

-- Staff and another workspace's owner change nothing.
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000005","role":"authenticated"}',true);
select throws_ok($$select public.set_product_choice('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-00000000c001','hide')$$,'42501',null,'staff cannot hide a product');
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000004","role":"authenticated"}',true);
select throws_ok($$select public.set_product_choice('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-00000000c001','hide')$$,'42501',null,'nor another workspace''s owner');
select throws_ok($$select public.set_product_choice('00000000-0000-4000-8000-000000000102','00000000-0000-4000-8000-00000000c001','hide')$$,'P0002',null,'nor through his own workspace');

-- The owner hides, and a later catalog read does not bring it back.
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select throws_ok($$select public.set_product_choice('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-00000000c001','maybe')$$,'23514',null,'only hide, first or none');
select lives_ok($$select public.set_product_choice('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-00000000c001','hide')$$,'the owner hides a product');
reset role;
select is(pg_temp.state('00000000-0000-4000-8000-00000000c001'),'f owner_hidden t f true -','hidden: emails cannot feature it, and what the read said is kept');
update public.products set featurable = true, hidden_reason = null, title = 'Field jacket 2' where id = '00000000-0000-4000-8000-00000000c001';
select is(pg_temp.state('00000000-0000-4000-8000-00000000c001'),'f owner_hidden t f true -','a catalog read does not bring it back');
update public.products set featurable = false, hidden_reason = 'duplicate' where id = '00000000-0000-4000-8000-00000000c001';
select is(pg_temp.state('00000000-0000-4000-8000-00000000c001'),'f owner_hidden t f false duplicate','and the newest read is the one kept');

-- Shown again: exactly what the last read said.
set local role authenticated;
select lives_ok($$select public.set_product_choice('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-00000000c001','none')$$,'the owner shows it again');
reset role;
select is(pg_temp.state('00000000-0000-4000-8000-00000000c001'),'f duplicate f f - -','back to what the read said');

-- First: only a product emails can show; hiding it takes it off first.
set local role authenticated;
select throws_ok($$select public.set_product_choice('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-00000000c001','first')$$,'23514',null,'a product emails cannot show is not pushed first');
select lives_ok($$select public.set_product_choice('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-00000000c002','first')$$,'the owner pushes a product first');
reset role;
select is(pg_temp.state('00000000-0000-4000-8000-00000000c002'),'t - f t - -','it leads, and is still featurable');
set local role authenticated;
select lives_ok($$select public.set_product_choice('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-00000000c002','hide')$$,'then hides it');
reset role;
select is(pg_temp.state('00000000-0000-4000-8000-00000000c002'),'f owner_hidden t f true -','hidden wins: it is no longer first');

select * from finish();
rollback;
