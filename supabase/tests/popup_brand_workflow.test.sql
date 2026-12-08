begin;
select plan(16);
create function pg_temp.as_user(sub text) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',sub,'role','authenticated')::text,true)
$$;
create function pg_temp.save_to_library(title text) returns jsonb language sql as $$
  select public.save_popup_template_to_library(null,jsonb_build_object('title',title,'category','Signup'),
    '<h1>Hello</h1>','','{}','{"html":"<h1>Hello</h1>","css":""}',2,'[]','')
$$;
select ok(not has_function_privilege('anon','public.save_popup_template_to_library(uuid,jsonb,text,text,jsonb,jsonb,integer,jsonb,text)','execute'),'anonymous cannot add library designs');
select ok(not has_function_privilege('anon','public.create_brand_popup_from_version(uuid,uuid,text,jsonb,integer)','execute'),'anonymous cannot generate drafts');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select throws_ok($$select pg_temp.save_to_library('Unauthorized')$$,'42501',null,'brand owners cannot add global designs');
select pg_temp.as_user('00000000-0000-4000-8000-000000000002');
select null from (select set_config('test.tpl',(pg_temp.save_to_library('Atomic library design')->>'id'),true)) x;
select is((select status||' v'||published_version from public.popup_templates where id=current_setting('test.tpl')::uuid),'published v1','one save publishes the exact saved version');
select is((select count(*)::integer from public.brand_popups where template_id=current_setting('test.tpl')::uuid),0,'adding to the library creates no storefront popup');
select throws_ok($$select public.save_popup_template_to_library(null,jsonb_build_object('title','Broken','category','Signup'),
  '<h1>Hello</h1>','','{}','{"html":"<h1>Hello</h1>","css":""}',2,'[{"severity":"error"}]','')$$,'23514',null,'invalid uploads are refused');
select is((select count(*)::integer from public.popup_templates where title='Broken'),0,'failed upload leaves no partial template');
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select is((select count(*)::integer from public.popup_templates where id=current_setting('test.tpl')::uuid),1,'the saved design is immediately visible to the owner');
select null from (select set_config('test.popup',public.create_brand_popup_from_version('00000000-0000-4000-8000-000000000101',current_setting('test.tpl')::uuid,'Meadow popup','{"values":{"heading":"Meadow"}}',1)::text,true)) x;
select is((select status||' v'||template_version from public.brand_popups where id=current_setting('test.popup')::uuid),'draft v1','Use creates an independent draft bound to version 1');
select throws_ok($$select public.create_brand_popup_from_version('00000000-0000-4000-8000-000000000101',current_setting('test.tpl')::uuid,'Wrong version','{}',2)$$,'PT409',null,'stale selection cannot silently become another design');
select throws_ok($$select public.create_brand_popup_from_version('00000000-0000-4000-8000-000000000102',current_setting('test.tpl')::uuid,'Wrong workspace','{}',1)$$,'42501',null,'an owner cannot generate into another workspace');
select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
select throws_ok($$select public.create_brand_popup_from_version('00000000-0000-4000-8000-000000000101',current_setting('test.tpl')::uuid,'Staff','{}',1)$$,'42501',null,'staff cannot generate drafts');
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select is((select count(*)::integer from public.brand_popups where id=current_setting('test.popup')::uuid),0,'another workspace cannot read the generated popup');
select pg_temp.as_user('00000000-0000-4000-8000-000000000002');
select public.set_popup_template_status(current_setting('test.tpl')::uuid,'unpublish');
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select throws_ok($$select public.create_brand_popup_from_version('00000000-0000-4000-8000-000000000101',current_setting('test.tpl')::uuid,'Unpublished','{}',1)$$,'PT409',null,'withdrawn designs cannot be used from an old page');
select is((select template_version from public.brand_popups where id=current_setting('test.popup')::uuid),1,'withdrawing a library design preserves the existing draft');
select is((select count(*)::integer from public.brand_popup_revisions where popup_id=current_setting('test.popup')::uuid),1,'generation records its initial revision');
select * from finish();
rollback;
