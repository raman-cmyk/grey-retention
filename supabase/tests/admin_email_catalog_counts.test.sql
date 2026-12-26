begin;
select plan(17);

select ok(not has_function_privilege('authenticated',
  'public.count_admin_email_catalog(text,text,text,text,jsonb,integer,text)','execute'),'counts are service only');
select ok(not has_function_privilege('anon',
  'public.count_admin_email_catalog(text,text,text,text,jsonb,integer,text)','execute'),'counts are closed to visitors');
set local request.jwt.claim.role = 'service_role';
insert into public.admin_email_catalog(source_key,kind,title,source_data,created_by,labels,deleted_at) values
 ('count-1','upload','Brand__A-subject__1a2b3c4d.jpg','{}','00000000-0000-4000-8000-000000009911','{"brand":"One Co","industry":"skincare","emailType":"sale","designQuality":5}',null),
 ('count-2','upload','a-page-name.jpg','{}','00000000-0000-4000-8000-000000009911','{"brand":"OneCo","industry":"skincare","emailType":"launch","designQuality":3}',null),
 ('count-3','upload','picked-by-hand.jpg','{"origin":"milled"}','00000000-0000-4000-8000-000000009911','{"brand":"Two","industry":"pet","emailType":"sale","designQuality":4}',null),
 ('count-4','upload','My File.png','{"origin":"nonsense"}','00000000-0000-4000-8000-000000009911',null,null),
 ('count-5','figma_frame','Frame','{}','00000000-0000-4000-8000-000000009911','{"brand":"Two","industry":"pet","emailType":"sale","isCopyBrief":true}',null),
 ('count-6','upload','deleted-email.jpg','{}','00000000-0000-4000-8000-000000009911','{"brand":"Two","industry":"pet","emailType":"sale"}',now()),
 ('count-7','figma_file','A file','{}','00000000-0000-4000-8000-000000009911',null,null);

select is((select origin from public.admin_email_catalog where source_key='count-1'),'email_donut','a collector name gives its source');
select is((select origin from public.admin_email_catalog where source_key='count-2'),'really_good_emails','a page name gives its source');
select is((select origin from public.admin_email_catalog where source_key='count-3'),'milled','the picked source wins over the file name');
select is((select origin from public.admin_email_catalog where source_key='count-4'),null,'an unknown source is not guessed');
select is((select origin from public.admin_email_catalog where source_key='count-5'),'figma','a Figma frame is from Figma');

select is(public.count_admin_email_catalog()->'total','4'::jsonb,'hidden briefs, deleted emails and import files are not counted');
select is(public.count_admin_email_catalog()->'brands','2'::jsonb,'one brand spelled two ways counts once');
select is(public.count_admin_email_catalog()->'niches','{"skincare":2,"pet":1,"unlabelled":1}'::jsonb,'emails per niche');
select is(public.count_admin_email_catalog()->'types','{"sale":2,"launch":1,"unlabelled":1}'::jsonb,'emails per type');
select is(public.count_admin_email_catalog()->'origins',
  '{"email_donut":1,"really_good_emails":1,"milled":1,"unknown":1}'::jsonb,'emails per source');
select is(public.count_admin_email_catalog(industry => 'skincare')->'total','2'::jsonb,'the total follows the chosen niche');
select is(public.count_admin_email_catalog(industry => 'skincare')->'niches'->'pet','1'::jsonb,'other niches keep their count');
select is(public.count_admin_email_catalog(from_origin => 'milled')->'niches','{"pet":1}'::jsonb,'niches follow the chosen source');
select is(public.count_admin_email_catalog(min_quality => 4)->'total','2'::jsonb,'counts follow the design quality filter');
select is(public.count_admin_email_catalog(industry => 'baby'),
  '{"total":0,"brands":0,"niches":{"skincare":2,"pet":1,"unlabelled":1},"types":{},"origins":{}}'::jsonb,'an empty niche counts zero');
select * from finish();
rollback;
