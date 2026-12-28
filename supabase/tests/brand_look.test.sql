begin;
select plan(41);

-- UI-BRAND-6: the owner's own logo, colors and fonts. Owner ...01 and staff
-- ...05 are in workspace 101 (cedar-lane.example); owner ...04 runs
-- workspace 102.
create function pg_temp.job(key text, age interval default '0', domain text default 'cedar-lane.example') returns uuid
language sql as $$
  insert into public.job_runs(tenant_id,kind,idempotency_key,input,created_by,created_at,status,lease_token,lease_until)
    values ('00000000-0000-4000-8000-000000000101','brand.read_site',key,jsonb_build_object('domain',domain),
      '00000000-0000-4000-8000-000000000001', now()-age,
      'running','00000000-0000-4000-8000-00000000aaaa',now()+interval '1 minute')
    returning id
$$;
create function pg_temp.font(family text, roles jsonb) returns jsonb language sql as $$
  select jsonb_build_object('family',family,'roles',roles,'kind','google','files','[]'::jsonb)
$$;
create function pg_temp.families() returns text language sql as $$
  select string_agg((f->>'family')||':'||coalesce((select string_agg(r,'+') from jsonb_array_elements_text(f->'roles') r),'-'),' ' order by n)
    from public.brand_fonts, jsonb_array_elements(fonts) with ordinality x(f,n)
    where tenant_id='00000000-0000-4000-8000-000000000101'
$$;
select set_config('test.one',pg_temp.job('look-1','1 hour')::text,true);
select set_config('test.two',pg_temp.job('look-2')::text,true);
delete from public.brand_logos where tenant_id='00000000-0000-4000-8000-000000000101';
delete from public.brand_fonts where tenant_id='00000000-0000-4000-8000-000000000101';
delete from public.brand_kits where tenant_id='00000000-0000-4000-8000-000000000101';
update public.brand_profiles set domain='www.cedar-lane.example' where tenant_id='00000000-0000-4000-8000-000000000101';

-- Grants.
select ok(has_function_privilege('authenticated',f,'execute') and not has_function_privilege('anon',f,'execute')
  and not has_function_privilege('service_role',f,'execute'),'a signed-in person only: '||f)
  from unnest(array['public.set_brand_logo(uuid,text,text)','public.save_brand_colors(uuid,integer,text[])',
    'public.choose_brand_fonts(uuid,text,text)']) f;
select ok(not bool_or(has_function_privilege(r,'private.fonts_chosen(jsonb,text,text)','execute')),'the helper stays private')
  from unnest(array['anon','authenticated','service_role']) r;
select ok(not bool_or(has_table_privilege(r,t,p)),'no direct write to '||t)
  from unnest(array['anon','authenticated']) r, unnest(array['public.brand_logos','public.brand_fonts','public.brand_kits']) t,
    unnest(array['insert','update','delete']) p group by t;
select is((select public from storage.buckets where id='brand-logos'),false,'uploaded logos are in a private bucket');

-- Staff and another workspace's owner change nothing.
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000005","role":"authenticated"}',true);
select throws_ok($$select public.set_brand_logo('00000000-0000-4000-8000-000000000101','light','https://app.example/a')$$,'42501',null,'staff cannot set a logo');
select throws_ok($$select public.save_brand_colors('00000000-0000-4000-8000-000000000101',0,'{#112233}')$$,'42501',null,'nor colors');
select throws_ok($$select public.choose_brand_fonts('00000000-0000-4000-8000-000000000101',null,null)$$,'42501',null,'nor fonts');
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000004","role":"authenticated"}',true);
select throws_ok($$select public.set_brand_logo('00000000-0000-4000-8000-000000000101','light','https://app.example/a')$$,'42501',null,'another workspace''s owner cannot set a logo');
select throws_ok($$select public.save_brand_colors('00000000-0000-4000-8000-000000000101',0,'{#112233}')$$,'42501',null,'nor colors there');
select throws_ok($$select public.choose_brand_fonts('00000000-0000-4000-8000-000000000101',null,null)$$,'42501',null,'nor fonts there');

-- Logos: an upload before any read, then a read, then back.
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select throws_ok($$select public.set_brand_logo('00000000-0000-4000-8000-000000000101','light','http://app.example/a')$$,'23514',null,'a logo needs an https address');
select throws_ok($$select public.set_brand_logo('00000000-0000-4000-8000-000000000101','both','https://app.example/a')$$,'23514',null,'and a background');
select lives_ok($$select public.set_brand_logo('00000000-0000-4000-8000-000000000101','light','https://app.example/own')$$,'the owner uploads a logo before any read');
select is((select concat_ws(' ',domain,on_light,coalesce(on_dark,'none')) from public.brand_logos),
  'cedar-lane.example https://app.example/own none','it is in use, for his website');
reset role;
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select ok(public.record_site_logos(current_setting('test.one')::uuid,'00000000-0000-4000-8000-00000000aaaa',
  'https://cdn.example/light.png','https://cdn.example/dark.png'),'a read keeps the website''s logos');
select is((select on_light||' '||on_dark||' '||site_light from public.brand_logos where tenant_id='00000000-0000-4000-8000-000000000101'),
  'https://app.example/own https://cdn.example/dark.png https://cdn.example/light.png','the owner''s logo stays in use');
reset role;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select public.set_brand_logo('00000000-0000-4000-8000-000000000101','light');
select is((select on_light||' '||coalesce(own_light,'none') from public.brand_logos),'https://cdn.example/light.png none','back to the website''s');
reset role;
update public.brand_profiles set domain='new-lane.example' where tenant_id='00000000-0000-4000-8000-000000000101';
set local role authenticated;
select public.set_brand_logo('00000000-0000-4000-8000-000000000101','dark','https://app.example/own-dark');
select is((select concat_ws(' ',domain,coalesce(on_light,'none'),on_dark) from public.brand_logos),
  'new-lane.example none https://app.example/own-dark','an earlier website''s logo is dropped');
reset role;
update public.brand_profiles set domain='www.newer-lane.example' where tenant_id='00000000-0000-4000-8000-000000000101';
select is((select concat_ws(' ',domain,coalesce(on_light,'none'),on_dark) from public.brand_logos where tenant_id='00000000-0000-4000-8000-000000000101'),
  'newer-lane.example none https://app.example/own-dark','his own logo follows him to a new website');
select set_config('test.late',pg_temp.job('look-late','-1 minute','new-lane.example')::text,true);
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select ok(not public.record_site_logos(current_setting('test.late')::uuid,'00000000-0000-4000-8000-00000000aaaa','https://cdn.example/old.png'),
  'a late read of the old website is passed over');
reset role;
select is((select domain||' '||on_dark from public.brand_logos where tenant_id='00000000-0000-4000-8000-000000000101'),
  'newer-lane.example https://app.example/own-dark','and changes nothing');
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
update public.brand_profiles set domain='' where tenant_id='00000000-0000-4000-8000-000000000101';
set local role authenticated;
select throws_ok($$select public.set_brand_logo('00000000-0000-4000-8000-000000000101','light','https://app.example/a')$$,'23514','Add your website first','a logo needs a website');

-- Colors.
select is(public.save_brand_colors('00000000-0000-4000-8000-000000000101',0,'{#1D3B2F,#ffffff,#1d3b2f}'),1,'the first colors');
select is((select main_color from public.brand_kits),'#1d3b2f','the first is his main color');
select is((select array_to_string(colors,' ')||' '||synthetic||' '||(approved_by=auth.uid()) from public.brand_kits),
  '#1d3b2f #ffffff false true','in his order, each once, his own');
select throws_ok($$select public.save_brand_colors('00000000-0000-4000-8000-000000000101',0,'{#112233}')$$,'PT409',null,'an older version is refused');
select is(public.save_brand_colors('00000000-0000-4000-8000-000000000101',1,'{#1d3b2f,#ffffff}'),1,'the same colors change nothing');
select is(public.save_brand_colors('00000000-0000-4000-8000-000000000101',1,'{}'),2,'he may clear them');
select throws_ok(format($$select public.save_brand_colors('00000000-0000-4000-8000-000000000101',2,%L)$$,c),'23514',null,'refused: '||left(c,30))
  from unnest(array['{red}','{#fff}','{NULL}','{#000001,#000002,#000003,#000004,#000005,#000006,#000007,#000008,#000009,#00000a,#00000b}']) c;

-- Fonts.
select throws_ok($$select public.choose_brand_fonts('00000000-0000-4000-8000-000000000101','Canela')$$,'23514',null,'no fonts found: nothing to choose');
reset role;
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select public.record_site_fonts(current_setting('test.one')::uuid,'00000000-0000-4000-8000-00000000aaaa',
  jsonb_build_array(pg_temp.font('Canela','["heading"]'),pg_temp.font('Inter','["body"]'),pg_temp.font('Lora','[]')));
reset role;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select public.choose_brand_fonts('00000000-0000-4000-8000-000000000101','lora');
select is(pg_temp.families(),'Lora:heading Inter:body Canela:-','his heading font comes first; the text font stays');
reset role;
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select public.record_site_fonts(current_setting('test.two')::uuid,'00000000-0000-4000-8000-00000000aaaa',
  jsonb_build_array(pg_temp.font('Inter','["heading","body"]'),pg_temp.font('Lora','[]')));
reset role;
select is(pg_temp.families(),'Lora:heading Inter:body','a later read keeps his choice');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select public.choose_brand_fonts('00000000-0000-4000-8000-000000000101');
select is(pg_temp.families(),'Inter:heading+body Lora:-','back to the website''s');

select public.choose_brand_fonts('00000000-0000-4000-8000-000000000101',null,'Lora');
reset role;
update public.brand_fonts set domain='older.example' where tenant_id='00000000-0000-4000-8000-000000000101';
update public.brand_profiles set domain='newest-lane.example' where tenant_id='00000000-0000-4000-8000-000000000101';
select is((select coalesce(own_body,'none') from public.brand_fonts where tenant_id='00000000-0000-4000-8000-000000000101')||' '||pg_temp.families(),
  'none Inter:heading+body Lora:-','a new website: the choice among the old one''s fonts is gone');

select * from finish();
rollback;
