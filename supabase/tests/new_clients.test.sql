begin;
select no_plan();

-- ONB-CLIENT-001: the website's forms are saved by the server only and read
-- by admins only; only a super admin (...02) uploads the design skill.
create function pg_temp.as_user(sub text) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',sub,'role','authenticated')::text,true)
$$;
insert into public.platform_admins(profile_id,role) values ('00000000-0000-4000-8000-000000000005','admin') on conflict (profile_id) do nothing;

select ok(not bool_or(has_table_privilege(r,'public.website_messages',p)),'nobody touches the table directly')
  from unnest(array['anon','authenticated','service_role']) r, unnest(array['select','insert','update','delete','truncate']) p;
select ok(not bool_or(has_function_privilege(r,'public.save_website_message(text,text,text,text,text,text,text,text)','execute')),'only the server saves a message')
  from unnest(array['anon','authenticated']) r;
select ok(not bool_or(has_function_privilege(r,f,'execute')),'visitors and jobs cannot run the admin commands')
  from unnest(array['anon','service_role']) r, unnest(array['public.admin_website_messages()','public.admin_answer_website_message(uuid,boolean)','public.admin_note_claude_skill(integer)']) f;
select is((select public from storage.buckets where id='claude-skills'),false,'the skill is kept in a private bucket');

set local role service_role;
select is(public.save_website_message('demo',' Sam ','Sam@Cedar.Example','cedar.example','','morning','Europe/Paris'),true,'a demo request is saved');
select throws_ok($$select public.save_website_message('other','Sam','a@b.example')$$,'23514',null,'of a known kind');
select throws_ok($$select public.save_website_message('contact','Sam','not an address')$$,'23514',null,'with a real address');
select is((select count(*) from generate_series(1,6) n where public.save_website_message('contact','Sam','sam@cedar.example',null,'Hello '||n)),4::bigint,'five an hour from one address');
select is(public.save_website_message('contact','Kim','kim@cedar.example',null,'Hi'),true,'someone else still can');

select is((select count(*) from generate_series(1,12) n where public.save_website_message('contact','Bot','bot'||n||'@spam.example',null,'Buy',null,null,repeat('a',64))),10::bigint,'ten an hour from one connection, whatever the address');
select is(public.save_website_message('contact','Ann','ann@cedar.example',null,'Hi',null,null,repeat('b',64)),true,'another connection still can');
reset role;
update public.website_messages set created_at=now()-interval '2 days' where email='ann@cedar.example';
select public.save_website_message('contact','Joe','joe@cedar.example',null,'Hi');
select is((select sender_hash from public.website_messages where email='ann@cedar.example'),null,'the connection is forgotten after a day');
insert into public.website_messages(kind,name,email) select 'contact','Many','many'||n||'@spam.example' from generate_series(1,1000) n;
select is(public.save_website_message('contact','Kim','kim2@cedar.example',null,'Hi'),false,'a limit for everyone together');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
select is(public.admin_website_messages()#>>'{messages,0,email}','ann@cedar.example','the longest waiting one is first, behind no flood');
reset role;
delete from public.website_messages where name in ('Many','Bot','Ann','Joe');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select throws_ok($$select public.admin_website_messages()$$,'42501',null,'a store owner reads no messages');
select throws_ok($$select public.admin_answer_website_message(gen_random_uuid(),true)$$,'42501',null,'nor answers one');
select throws_ok($$select public.admin_note_claude_skill(10)$$,'42501',null,'nor uploads the skill');

select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
select is((public.admin_website_messages()->>'open')::int,6,'an admin sees what is open');
select is((select m->>'email' from jsonb_array_elements(public.admin_website_messages()->'messages') m where m->>'kind'='demo'),'sam@cedar.example','as it was sent');
select lives_ok($$select public.admin_answer_website_message((public.admin_website_messages()#>>'{messages,0,id}')::uuid,true)$$,'an admin marks one answered');
select is((public.admin_website_messages()->>'open')::int,5,'and it is no longer open');
select throws_ok($$select public.admin_answer_website_message((select (m->>'id')::uuid from jsonb_array_elements(public.admin_website_messages()->'messages') m where m->>'doneAt' is not null),true)$$,'PT409','Message changed','nobody answers it twice');
select lives_ok($$select public.admin_answer_website_message((select (m->>'id')::uuid from jsonb_array_elements(public.admin_website_messages()->'messages') m where m->>'doneAt' is not null),false)$$,'and opens it again');
select is((public.admin_website_messages()->>'open')::int,6,'it is open again');
select throws_ok($$select public.admin_answer_website_message(gen_random_uuid(),true)$$,'PT409','Message changed','one that is gone is said');
select throws_ok($$select public.admin_note_claude_skill(10)$$,'42501','Super admin required','a plain admin does not upload the skill');

select pg_temp.as_user('00000000-0000-4000-8000-000000000002');
select lives_ok($$select public.admin_note_claude_skill(10)$$,'a super admin does');
select throws_ok($$select public.admin_note_claude_skill(9000000)$$,'23514',null,'within the size');
reset role;
select is((select count(*) from public.admin_audit_events where action='claude_skill_uploaded'),1::bigint,'and it is in the log');

select * from finish();
rollback;
