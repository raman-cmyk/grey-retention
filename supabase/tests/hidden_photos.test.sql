begin;
select plan(13);

-- UI-BRAND-11: the owner hides a photo. Owner ...01 and staff ...05 are in
-- workspace 101; owner ...04 runs workspace 102.
select ok(has_function_privilege('authenticated','public.set_photo_hidden(uuid,text,text,boolean)','execute')
  and not has_function_privilege('anon','public.set_photo_hidden(uuid,text,text,boolean)','execute')
  and not has_function_privilege('service_role','public.set_photo_hidden(uuid,text,text,boolean)','execute'),'a signed-in person only');
select ok(not has_table_privilege('authenticated','public.brand_hidden_photos','insert')
  and not has_table_privilege('authenticated','public.brand_hidden_photos','delete')
  and not has_table_privilege('anon','public.brand_hidden_photos','select'),'no direct writes, nothing for visitors');

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000005","role":"authenticated"}',true);
select throws_ok($$select public.set_photo_hidden('00000000-0000-4000-8000-000000000101','cdn.example/a.jpg','https://cdn.example/a.jpg',true)$$,'42501',null,'staff cannot hide a photo');
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000004","role":"authenticated"}',true);
select throws_ok($$select public.set_photo_hidden('00000000-0000-4000-8000-000000000101','cdn.example/a.jpg','https://cdn.example/a.jpg',true)$$,'42501',null,'nor another workspace''s owner');

select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select throws_ok($$select public.set_photo_hidden('00000000-0000-4000-8000-000000000101','cdn.example/a.jpg','http://cdn.example/a.jpg',true)$$,'23514',null,'only an https photo');
select throws_ok($$select public.set_photo_hidden('00000000-0000-4000-8000-000000000101','','https://cdn.example/a.jpg',true)$$,'23514',null,'and a real key');
select lives_ok($$select public.set_photo_hidden('00000000-0000-4000-8000-000000000101','cdn.example/a.jpg','https://cdn.example/a_800x.jpg',true)$$,'the owner hides a photo');
select lives_ok($$select public.set_photo_hidden('00000000-0000-4000-8000-000000000101','cdn.example/a.jpg','https://cdn.example/a.jpg',true)$$,'hiding it twice is fine');
select is((select count(*)::int from public.brand_hidden_photos where tenant_id = '00000000-0000-4000-8000-000000000101'),1,'kept once, by its key');
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000005","role":"authenticated"}',true);
select is((select count(*)::int from public.brand_hidden_photos),1,'his staff sees what is hidden');
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000004","role":"authenticated"}',true);
select is((select count(*)::int from public.brand_hidden_photos),0,'another workspace sees nothing');
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select lives_ok($$select public.set_photo_hidden('00000000-0000-4000-8000-000000000101','cdn.example/a.jpg',null,false)$$,'the owner shows it again');
select is((select count(*)::int from public.brand_hidden_photos),0,'and it is gone from the list');

select * from finish();
rollback;
