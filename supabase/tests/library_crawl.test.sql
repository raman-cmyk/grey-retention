begin;
select no_plan();
select public.enqueue_inbox_poll('fake');
insert into public.competitor_captures(domain) values('crawl-sections.example');
insert into public.inbox_messages(mailbox_id,message_key,uidvalidity,uid,raw_bytes,subject,received_at,synthetic,state,html_path,raw_path)
  select id,encode(extensions.digest('crawl-section-email','sha256'),'hex'),1,919199,10,'Crawl fixture',now(),true,'too_large','fake/crawl.html','fake/crawl.eml'
  from public.inbox_mailboxes where key='fake';
select set_config('test.crawl_message',(select id::text from public.inbox_messages where uid=919199),true);
insert into public.competitor_emails(capture_id,external_id,received_at,subject,text_content,safe_html,micro,synthetic,inbox_message_id)
  select id,'msg:crawl-fixture',now(),'Fixture','Hello','<p>Hello</p>','{}',true,current_setting('test.crawl_message')::uuid
  from public.competitor_captures where domain='crawl-sections.example';
create function pg_temp.crawl_bp() returns jsonb language sql as $$
 select jsonb_build_object('version',1,'width',600,'page','#ffffff','body','#ffffff','bottom',0,'margin',jsonb_build_object('top',0,'bottom',0),
  'sections',jsonb_build_array(jsonb_build_object('ordinal',1,'kind','text','unsupported',null,'background',null,'items','[]'::jsonb)))
$$;
insert into public.library_blocks(source,version,fingerprint,kind,roles,facts,blueprint,quality,geometry_message)
  select 'inbox',1,md5('crawl-layout-'||i),'text','{body}',jsonb_build_object('category',jsonb_build_object('key','text:section-'||i,'name','Section '||i)),
    pg_temp.crawl_bp(),'passed',current_setting('test.crawl_message')::uuid from generate_series(1,25)i;
select set_config('test.crawl_block',(select id::text from public.library_blocks where fingerprint=md5('crawl-layout-1')),true);
select ok((select count(*)>=25 from public.library_categories where key like 'text:section-%'),'categories are not limited to twenty');
select ok(not has_table_privilege('authenticated','public.library_categories','insert'),'browser cannot create categories directly');
select ok(not has_table_privilege('authenticated','public.library_crawl_runs','insert'),'browser cannot create runs directly');
select ok(not has_function_privilege('anon','public.admin_library_crawl(text)','execute'),'anonymous cannot start/read crawls');
select ok(not has_function_privilege('authenticated','public.claim_library_crawl()','execute'),'browser cannot claim worker leases');
select ok(not has_function_privilege('service_role','public.admin_library_crawl(text)','execute'),'workers cannot start a crawl');
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","sub":"00000000-0000-4000-8000-000000000001"}',true);
select throws_ok($$select public.admin_library_crawl()$$,'42501',null,'store owner cannot read crawl');
select throws_ok($$select public.admin_section_library()$$,'42501',null,'store owner cannot read source catalog');
select is((select count(*) from public.library_categories),0::bigint,'category table RLS hides admin data from stores');
select set_config('request.jwt.claims','{"role":"authenticated","sub":"00000000-0000-4000-8000-000000000002"}',true);
select is((public.admin_section_library('text','in_use',1,'text:section-1')->>'total')::int,1,'category filter is server-side');
select is((public.admin_section_library('text','in_use',1,null,'Section 25')->>'total')::int,1,'search matches dynamic category');
select is(jsonb_array_length(public.admin_section_library('text')->'blocks'),18,'large category catalog remains paginated');
select throws_ok($$select public.admin_section_library(null,'in_use',1,null,repeat('x',101))$$,'23514',null,'search bound enforced');
select set_config('test.crawl_shown',(select updated_at::text from public.library_blocks where id=current_setting('test.crawl_block')::uuid),true);
select lives_ok(format($$select public.admin_move_library_block(%L,'Custom benefits strip',%L)$$,current_setting('test.crawl_block'),current_setting('test.crawl_shown')),'super admin can create a new category');
select is((select c.name from public.library_blocks b join public.library_categories c on c.key=b.category_key where b.id=current_setting('test.crawl_block')::uuid),'Custom benefits strip','block moved into actual new category');
select throws_ok(format($$select public.admin_move_library_block(%L,'Another',%L)$$,current_setting('test.crawl_block'),current_setting('test.crawl_shown')),'PT409',null,'stale category edit refused');
select set_config('test.crawl_run',(public.admin_library_crawl('start')->>'id'),true);
select is(public.admin_library_crawl('start')->>'id',current_setting('test.crawl_run'),'double click resumes one durable run');
select is(public.admin_library_crawl()->>'status','running','crawl starts');
select is(public.admin_library_crawl('pause')->>'status','paused','pause is persisted');
select is(public.admin_library_crawl('resume')->>'status','running','same run can resume');
select throws_ok($$select public.admin_library_crawl('destroy')$$,'23514',null,'unknown command refused');
reset role;
update public.library_blocks set facts='{}'::jsonb where id=current_setting('test.crawl_block')::uuid;
select is((select c.name from public.library_blocks b join public.library_categories c on c.key=b.category_key where b.id=current_setting('test.crawl_block')::uuid),'Custom benefits strip','automatic extraction cannot overwrite manual category');
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select set_config('test.crawl_worker',public.claim_library_crawl()->>'token',true);
select ok(current_setting('test.crawl_worker') is not null,'worker gets durable coordinator lease');
select is(public.claim_library_crawl(),null::jsonb,'another tab or cron cannot launch concurrent crawl');
select throws_ok(format($$select public.library_crawl_allowed_sources(%L,'00000000-0000-4000-8000-000000000099')$$,current_setting('test.crawl_run')),'PT409',null,'wrong worker cannot read sources');
select ok(jsonb_array_length(public.library_crawl_allowed_sources(current_setting('test.crawl_run')::uuid,current_setting('test.crawl_worker')::uuid))>=1,'snapshot includes archived email');
select ok(public.library_crawl_step(current_setting('test.crawl_run')::uuid,current_setting('test.crawl_worker')::uuid,array[current_setting('test.crawl_message')::uuid]) is not null,'step queues archived email without a screenshot');
select ok(exists(select 1 from public.platform_jobs where kind='inbox.assets' and subject_key=current_setting('test.crawl_message')),'uses existing durable asset jobs');
select is(public.library_crawl_step(current_setting('test.crawl_run')::uuid,'00000000-0000-4000-8000-000000000099'),null::jsonb,'stale worker cannot advance');
select is(public.library_crawl_step(current_setting('test.crawl_run')::uuid,current_setting('test.crawl_worker')::uuid,'{}'::uuid[]),null::jsonb,'withdrawn selection is skipped');
reset role;
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","sub":"00000000-0000-4000-8000-000000000002"}',true);
select is(public.admin_library_crawl()->>'status','completed','all excluded sources reconcile to a completed run');
select ok((public.admin_library_crawl()->>'skipped')::int>=1,'skipped sources are visible, never counted as extracted');
select * from finish();
rollback;
