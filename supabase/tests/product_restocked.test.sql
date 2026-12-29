begin;
select plan(7);
-- CAMP-NEXT-001: the day a sold out product has stock again.
insert into public.products(id, tenant_id, title, url, stock, stock_known, stock_observed_at, source, synthetic)
  values ('00000000-0000-4000-8000-00000000d001','00000000-0000-4000-8000-000000000101','Field jacket','https://cedar-lane.example/p/jacket',0,true,now(),'fixture',true),
         ('00000000-0000-4000-8000-00000000d002','00000000-0000-4000-8000-000000000101','Trail cap','https://cedar-lane.example/p/cap',0,false,now(),'fixture',true);
create function pg_temp.back(p uuid) returns boolean language sql as $$
  select restocked_at is not null from public.products where id = p
$$;
select ok(not bool_or(has_function_privilege(r,'private.note_product_restock()','execute')),'the trigger function stays private')
  from unnest(array['anon','authenticated','service_role']) r;
select ok(not pg_temp.back('00000000-0000-4000-8000-00000000d001'),'a new product was not restocked');
update public.products set stock = 0 where id = '00000000-0000-4000-8000-00000000d001';
select ok(not pg_temp.back('00000000-0000-4000-8000-00000000d001'),'still sold out');
update public.products set stock = 12 where id = '00000000-0000-4000-8000-00000000d001';
select ok(pg_temp.back('00000000-0000-4000-8000-00000000d001'),'stock came back');
update public.products set stock = 5, stock_known = true where id = '00000000-0000-4000-8000-00000000d002';
select ok(not pg_temp.back('00000000-0000-4000-8000-00000000d002'),'a store that never said its stock was not sold out');
update public.products set restocked_at = '2026-01-01' where id = '00000000-0000-4000-8000-00000000d001';
update public.products set stock = 4 where id = '00000000-0000-4000-8000-00000000d001';
select is((select restocked_at from public.products where id = '00000000-0000-4000-8000-00000000d001'),'2026-01-01'::timestamptz,'selling some is no restock');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000005","role":"authenticated"}',true);
select lives_ok($$select id, restocked_at from public.products$$,'a member can read the day');
select * from finish();
rollback;
