begin;
select no_plan();
-- ONB-NEW-001 (migration 20261230220000). Tenant 101: owner ...001, staff
-- ...005, admin ...006; tenant 102: owner ...004. Synthetic seed only.
insert into public.products(id,tenant_id,title,url,stock_observed_at,source,synthetic) values
  ('00000000-0000-4000-8000-0000000fa101','00000000-0000-4000-8000-000000000101','Cedar tote','https://cedar-lane.example/tote',now(),'fixture',true),
  ('00000000-0000-4000-8000-0000000fa102','00000000-0000-4000-8000-000000000102','North mug','https://north-studio.example/mug',now(),'fixture',true);
create function pg_temp.letter(over jsonb default '{}') returns jsonb language sql as
  $$select '{"feel":"note","signer":"founder","link":"text","logo":false,"photo":false,"ps":true}'::jsonb || over$$;
create function pg_temp.direction(mix jsonb, over jsonb default '{}') returns jsonb language sql as
  $$select jsonb_build_object('mix',mix,'goal','loyal','slow','stay') || over$$;

select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
set local role authenticated;
select lives_ok($$select public.save_setup_choice('00000000-0000-4000-8000-000000000101','products')$$,'the owner looked at his products');
select ok((select products_at is not null and customers_at is null and letter is null from public.setup_choices),'only that step is marked');
select lives_ok($$select public.save_setup_choice('00000000-0000-4000-8000-000000000101','words',pg_temp.letter())$$,'his text emails');
select lives_ok($$select public.save_setup_choice('00000000-0000-4000-8000-000000000101','words',pg_temp.letter('{"feel":"story"}'))$$,'and again');
select is((select letter->>'feel' from public.setup_choices),'story','the newest answer is kept');
select lives_ok($$select public.save_setup_choice('00000000-0000-4000-8000-000000000101','growth',pg_temp.direction('{"offer":2,"product":3,"education":0,"story":5}'))$$,'his direction');
select is((select direction->'mix'->>'story' from public.setup_choices),'5','the mix is kept');
select ok((select products_at is not null and letter is not null from public.setup_choices),'the other answers stay');

select throws_ok($$select public.save_setup_choice('00000000-0000-4000-8000-000000000101','rivals')$$,'23514',null,'not a step of this command');
select throws_ok($$select public.save_setup_choice('00000000-0000-4000-8000-000000000101','products','{}')$$,'23514',null,'Products carries no answer');
select throws_ok($$select public.save_setup_choice('00000000-0000-4000-8000-000000000101','words')$$,'23514',null,'Words needs its answer');
select throws_ok($$select public.save_setup_choice('00000000-0000-4000-8000-000000000101','words',pg_temp.letter('{"feel":"loud"}'))$$,'23514',null,'an unknown feel');
select throws_ok($$select public.save_setup_choice('00000000-0000-4000-8000-000000000101','words',pg_temp.letter('{"ps":"yes"}'))$$,'23514',null,'yes or no only');
select throws_ok($$select public.save_setup_choice('00000000-0000-4000-8000-000000000101','words',pg_temp.letter('{"note":"x"}'))$$,'23514',null,'nothing extra is kept');
select throws_ok($$select public.save_setup_choice('00000000-0000-4000-8000-000000000101','growth',pg_temp.direction('{"offer":2,"product":3,"education":0,"story":4}'))$$,'23514',null,'the mix is ten emails');
select throws_ok($$select public.save_setup_choice('00000000-0000-4000-8000-000000000101','growth',pg_temp.direction('{"offer":2.5,"product":2.5,"education":0,"story":5}'))$$,'23514',null,'whole emails only');
select throws_ok($$select public.save_setup_choice('00000000-0000-4000-8000-000000000101','growth',pg_temp.direction('{"offer":-1,"product":6,"education":0,"story":5}'))$$,'23514',null,'none below zero');
select throws_ok($$select public.save_setup_choice('00000000-0000-4000-8000-000000000101','growth',pg_temp.direction('{"offer":0,"product":5,"education":0,"story":5}','{"goal":"rich"}'))$$,'23514',null,'an unknown goal');

select lives_ok($$select public.save_setup_product_choice('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-0000000fa101','never')$$,'never promote this product');
select ok((select owner_hidden_at is not null and not featurable and hidden_reason='owner_hidden' from public.products where id='00000000-0000-4000-8000-0000000fa101'),'hidden the way Brand hides it');
select lives_ok($$select public.save_setup_product_choice('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-0000000fa101','sold_out_ok')$$,'changed to promote it anyway');
select ok((select owner_hidden_at is null and hidden_reason is distinct from 'owner_hidden' from public.products where id='00000000-0000-4000-8000-0000000fa101') and exists (select 1 from public.sold_out_promotions),'shown again, and promoted while sold out');
select throws_ok($$select public.save_setup_product_choice('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-0000000fa102','never')$$,'23514',null,'not another workspace''s product');
select throws_ok($$select public.save_setup_product_choice('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-0000000fa101','hide')$$,'23514',null,'an unknown choice');
select lives_ok($$select public.save_setup_product_choice('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-0000000fa101',null)$$,'taken back');
select is((select count(*) from public.sold_out_promotions),0::bigint,'no choice left');
select lives_ok($$select public.save_setup_product_choice('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-0000000fa101','never')$$,'never again');
select is((select count(*) from public.sold_out_promotions),0::bigint,'never clears promote anyway');
select throws_ok($$update public.setup_choices set letter=null$$,'42501',null,'no direct update');
select throws_ok($$delete from public.sold_out_promotions$$,'42501',null,'no direct delete');

-- Staff read; staff, admins and other workspaces write nothing.
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000005","role":"authenticated"}',true);
select is((select count(*) from public.setup_choices),1::bigint,'staff read the choices');
select throws_ok($$select public.save_setup_choice('00000000-0000-4000-8000-000000000101','products')$$,'42501',null,'staff save no step');
select throws_ok($$select public.save_setup_product_choice('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-0000000fa101','never')$$,'42501',null,'staff choose no product');
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000006","role":"authenticated"}',true);
select throws_ok($$select public.save_setup_choice('00000000-0000-4000-8000-000000000101','products')$$,'42501',null,'an admin saves no step');
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000004","role":"authenticated"}',true);
select is((select count(*) from public.setup_choices),0::bigint,'another workspace sees no choices');
select is((select count(*) from public.sold_out_promotions),0::bigint,'nor any product choices');
select throws_ok($$select public.save_setup_choice('00000000-0000-4000-8000-000000000101','products')$$,'42501',null,'nor saves a step');

reset role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
select is((select count(*) from public.setup_choices),1::bigint,'the worker reads the choices');
select throws_ok($$select public.save_setup_choice('00000000-0000-4000-8000-000000000101','products')$$,'42501',null,'the worker cannot call the owner command');
reset role;
set local role anon;
select throws_ok($$select count(*) from public.setup_choices$$,'42501',null,'anonymous callers read nothing');

select * from finish();
rollback;
