begin;
select plan(16);

select ok(not has_function_privilege('authenticated',
  'public.trash_admin_email_catalog(uuid,uuid,timestamptz)', 'execute'), 'deletion is service only');
select ok((select relrowsecurity from pg_class where oid='public.admin_email_catalog'::regclass), 'catalog RLS remains enabled');
set local request.jwt.claim.role = 'service_role';
insert into public.admin_email_catalog(id,source_key,kind,title,source_data,source_path,created_by,labels)
values('00000000-0000-4000-8000-000000009901','test-trash-entry','upload','Catalog trash fixture','{}','originals/trash-fixture',
  '00000000-0000-4000-8000-000000009902','{"brand":"Example","summary":"trash fixture","designQuality":4}');
create temp table trash_receipt as select public.trash_admin_email_catalog(
  '00000000-0000-4000-8000-000000009901','00000000-0000-4000-8000-000000009902') as receipt;
select ok((select receipt->>'deletedAt' is not null from trash_receipt), 'delete returns its Undo version');
select is((select source_path from public.admin_email_catalog where source_key='test-trash-entry'),
  'originals/trash-fixture', 'original is retained');
select is((select deleted_by::text from public.admin_email_catalog where source_key='test-trash-entry'),
  '00000000-0000-4000-8000-000000009902', 'deleting actor is recorded');
select is((select count(*) from public.search_admin_email_catalog('trash') where id='00000000-0000-4000-8000-000000009901'),
  0::bigint, 'ranked search excludes deleted entries');
select is(public.trash_admin_email_catalog('00000000-0000-4000-8000-000000009901','00000000-0000-4000-8000-000000009902','2000-01-01'),
  null::jsonb, 'stale Undo is refused');
select is(public.trash_admin_email_catalog('00000000-0000-4000-8000-000000009901','00000000-0000-4000-8000-000000009902',
  (select (receipt->>'deletedAt')::timestamptz from trash_receipt))->'deletedAt', 'null'::jsonb, 'matching Undo restores the entry');
select is((select count(*) from public.search_admin_email_catalog('trash') where id='00000000-0000-4000-8000-000000009901'),
  1::bigint, 'restored entry returns to ranked search');
select is((select deleted_by from public.admin_email_catalog where source_key='test-trash-entry'), null::uuid, 'restore clears the deleting actor');
create temp table second_trash_receipt as select public.trash_admin_email_catalog(
  '00000000-0000-4000-8000-000000009901','00000000-0000-4000-8000-000000009902') as receipt;
select is(public.trash_admin_email_catalog('00000000-0000-4000-8000-000000009901','00000000-0000-4000-8000-000000009902',
  (select (receipt->>'deletedAt')::timestamptz from trash_receipt)),null::jsonb,'old Undo cannot restore a later deletion');
select is(public.trash_admin_email_catalog('00000000-0000-4000-8000-000000009901','00000000-0000-4000-8000-000000009902',
  (select (receipt->>'deletedAt')::timestamptz from second_trash_receipt))->'deletedAt','null'::jsonb,'the current Undo still works');
insert into public.admin_email_catalog(id,source_key,kind,title,source_data,created_by)
values('00000000-0000-4000-8000-000000009904','test-trash-batch','figma_file','Fixture batch','{}','00000000-0000-4000-8000-000000009902');
select is(public.trash_admin_email_catalog('00000000-0000-4000-8000-000000009904','00000000-0000-4000-8000-000000009902'),
  null::jsonb,'email deletion cannot remove an import batch');
select is(public.trash_admin_email_catalog('00000000-0000-4000-8000-000000009903','00000000-0000-4000-8000-000000009902'),
  null::jsonb, 'missing email is not reported as deleted');
select throws_ok($$select public.trash_admin_email_catalog('00000000-0000-4000-8000-000000009901',null)$$,
  '23514',null,'missing actor is rejected');
reset request.jwt.claim.role;
select throws_ok($$select public.trash_admin_email_catalog('00000000-0000-4000-8000-000000009901','00000000-0000-4000-8000-000000009902')$$,
  '42501',null,'non-service callers are refused');
select * from finish();
rollback;
