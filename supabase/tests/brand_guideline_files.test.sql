begin;
select no_plan();

-- BDI-004: brand guidelines files. Tenant 101: owner ...001, admin ...006, staff ...005.
-- Tenant 102: owner ...004. Synthetic seed only.

create function pg_temp.as_user(sub text) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',sub,'role','authenticated')::text,true)
$$;
create function pg_temp.sha(n int) returns text language sql as $$ select lpad(to_hex(n),64,'0') $$;

-- The bucket is private and takes PDFs only, up to 4 MB.
select ok(exists(select 1 from storage.buckets where id = 'brand-guidelines' and not public
  and file_size_limit = 4194304 and allowed_mime_types = array['application/pdf']),
  'a private PDF-only bucket of 4 MB');

-- The app uploads the bytes before it registers them (a004 and b002 have none).
insert into storage.objects(bucket_id,name)
  select 'brand-guidelines', t||'/00000000-0000-4000-8000-00000000'||f||'.pdf'
  from (values ('00000000-0000-4000-8000-000000000101','a001'),('00000000-0000-4000-8000-000000000101','a002'),
    ('00000000-0000-4000-8000-000000000101','a003'),('00000000-0000-4000-8000-000000000101','a005'),
    ('00000000-0000-4000-8000-000000000101','a006'),('00000000-0000-4000-8000-000000000101','a007'),
    ('00000000-0000-4000-8000-000000000101','a008'),('00000000-0000-4000-8000-000000000102','b001')) x(t,f);

select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
set local role authenticated;
select is((select count(*) from public.brand_guideline_files),0::bigint,'no files yet');
select throws_ok($$select public.add_guideline_file('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-00000000a009',
  'Ghost.pdf',pg_temp.sha(99),300,2)$$,'PT409',null,'a file whose bytes were never uploaded is refused');

-- The owner registers a file; the command decides the path.
select is(public.add_guideline_file('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-00000000a001',
  '  Brand guide.pdf ',pg_temp.sha(1),1200000,12),
  '00000000-0000-4000-8000-000000000101/00000000-0000-4000-8000-00000000a001.pdf','the owner adds a file at its own path');
select is((select name||'/'||bytes||'/'||pages from public.brand_guideline_files),'Brand guide.pdf/1200000/12',
  'its name, size and pages are kept');
select is((select created_by from public.brand_guideline_files),'00000000-0000-4000-8000-000000000001'::uuid,
  'with who added it');

-- The same file twice, a fourth file, and bad values are refused.
select throws_ok($$select public.add_guideline_file('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-00000000a002',
  'Copy.pdf',pg_temp.sha(1),1200000,12)$$,'PT409',null,'the same file twice is refused');
select lives_ok($$select public.add_guideline_file('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-00000000a002',
  'Logo rules.pdf',pg_temp.sha(2),300000,4)$$,'a second file is added');
select lives_ok($$select public.add_guideline_file('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-00000000a003',
  'Voice.pdf',pg_temp.sha(3),300000,20)$$,'a third file is added');
select throws_ok($$select public.add_guideline_file('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-00000000a008',
  'More.pdf',pg_temp.sha(4),300000,2)$$,'PT409',null,'a fourth file is refused');
select throws_ok($$select public.add_guideline_file('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-00000000a005',
  'Long.pdf',pg_temp.sha(5),300000,21)$$,'23514',null,'more than 20 pages is refused');
select throws_ok($$select public.add_guideline_file('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-00000000a005',
  'Big.pdf',pg_temp.sha(5),4194305,2)$$,'23514',null,'more than 4 MB is refused');
select throws_ok($$select public.add_guideline_file('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-00000000a005',
  '   ',pg_temp.sha(5),300,2)$$,'23514',null,'a blank name is refused');
select throws_ok($$select public.add_guideline_file('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-00000000a005',
  'Bad.pdf','not-a-hash',300,2)$$,'23514',null,'a bad hash is refused');
select throws_ok($$select public.add_guideline_file('00000000-0000-4000-8000-000000000102','00000000-0000-4000-8000-00000000a005',
  'Other.pdf',pg_temp.sha(5),300,2)$$,'42501',null,'another workspace is refused');
select is((select count(*) from public.brand_guideline_files),3::bigint,'still three files');
select throws_ok($$select public.add_guideline_file('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-00000000a001',
  'Again.pdf',pg_temp.sha(8),300,2)$$,'PT409',null,'a file id used twice is refused as a conflict');

-- No direct writes, even for the owner.
select throws_ok($$insert into public.brand_guideline_files(id,tenant_id,name,path,sha256,bytes,pages)
  values (gen_random_uuid(),'00000000-0000-4000-8000-000000000101','x.pdf','x',pg_temp.sha(9),1,1)$$,
  '42501',null,'no direct insert');
select throws_ok($$update public.brand_guideline_files set name='x.pdf'$$,'42501',null,'no direct update');
select throws_ok($$delete from public.brand_guideline_files$$,'42501',null,'no direct delete');

-- Staff read the list but cannot add or remove.
select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
select is((select count(*) from public.brand_guideline_files),3::bigint,'staff read the list');
select throws_ok($$select public.remove_guideline_file('00000000-0000-4000-8000-00000000a003')$$,
  '42501',null,'staff cannot remove a file');
select throws_ok($$select public.add_guideline_file('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-00000000a006',
  'Staff.pdf',pg_temp.sha(6),300,2)$$,'42501',null,'staff cannot add a file');

-- The other workspace sees nothing and cannot remove the first one's.
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select is((select count(*) from public.brand_guideline_files),0::bigint,'other workspaces see nothing');
select throws_ok($$select public.remove_guideline_file('00000000-0000-4000-8000-00000000a003')$$,
  '42501',null,'another workspace cannot remove a file');
select is(public.add_guideline_file('00000000-0000-4000-8000-000000000102','00000000-0000-4000-8000-00000000b001',
  'Own.pdf',pg_temp.sha(1),300,2),
  '00000000-0000-4000-8000-000000000102/00000000-0000-4000-8000-00000000b001.pdf',
  'the other owner adds his own (the same file may be in two workspaces)');

-- An admin removes a file and gets its path back; a second remove is refused.
select pg_temp.as_user('00000000-0000-4000-8000-000000000006');
select is(public.remove_guideline_file('00000000-0000-4000-8000-00000000a003'),
  '00000000-0000-4000-8000-000000000101/00000000-0000-4000-8000-00000000a003.pdf','an admin removes a file');
select throws_ok($$select public.remove_guideline_file('00000000-0000-4000-8000-00000000a003')$$,
  '42501',null,'a removed file cannot be removed again');
select is((select count(*) from public.brand_guideline_files),2::bigint,'two files are left');
select lives_ok($$select public.add_guideline_file('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-00000000a007',
  'Voice v2.pdf',pg_temp.sha(7),300,3)$$,'with room again, an admin adds a file');

select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select is((select count(*) from public.brand_guideline_files),3::bigint,'the first owner sees only his own');

-- Anonymous callers and the worker cannot call the commands; the worker reads.
reset role;
select set_config('request.jwt.claims','{}',true);
set local role authenticated;
select throws_ok($$select public.add_guideline_file('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-00000000a008',
  'Nobody.pdf',pg_temp.sha(8),300,2)$$,'42501',null,'a caller who is nobody is refused');
reset role;
select ok(not bool_or(has_function_privilege(r,f,'execute')),'only signed-in people call the commands')
  from unnest(array['anon','service_role']) r,
    unnest(array['public.add_guideline_file(uuid,uuid,text,text,integer,integer)','public.remove_guideline_file(uuid)']) f;
select ok(bool_and((select prosecdef and 'search_path=""' = any(proconfig) from pg_proc where oid = f::regprocedure)),
  'they run as their owner with an empty search path')
  from unnest(array['public.add_guideline_file(uuid,uuid,text,text,integer,integer)','public.remove_guideline_file(uuid)']) f;
select ok(not has_table_privilege('anon','public.brand_guideline_files','select'),'anon cannot read');
select ok(not bool_or(has_table_privilege(r,'public.brand_guideline_files',p)),'nobody writes directly')
  from unnest(array['anon','authenticated','service_role']) r, unnest(array['insert','update','delete','truncate']) p;
select ok(has_table_privilege('service_role','public.brand_guideline_files','select'),'the worker reads the list');
select ok((select relrowsecurity from pg_class where oid = 'public.brand_guideline_files'::regclass),'RLS is on');

select * from finish();
rollback;
