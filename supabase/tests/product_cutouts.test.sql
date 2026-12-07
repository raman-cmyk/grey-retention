begin;
select plan(37);

-- IMG-CUT-001: product cut-outs made by the app's own worker.
-- Workspace 101: owner ...01; another workspace: owner ...04.
create function pg_temp.q(u text default 'https://cdn.shop.example/tray.jpg', k text default 'cdn.shop.example/tray.jpg') returns uuid language sql as $$
  select public.queue_product_cutout('00000000-0000-4000-8000-000000000101', u, k)
$$;
create function pg_temp.claim(c text) returns void language plpgsql as $$
begin
  perform set_config('test.job',(select id::text from public.platform_jobs where kind='image.cutout' and subject_key=c),true);
  perform set_config('test.jl',(select lease_token::text from public.claim_platform_job(array['image.cutout'])),true);
end $$;

-- Grants.
select ok(not bool_or(has_function_privilege(r, f, 'execute')),'browser roles cannot queue, record or fail a cut-out')
  from unnest(array['anon','authenticated']) r,
       unnest(array['public.queue_product_cutout(uuid,text,text,uuid)','public.record_product_cutout(uuid,uuid,integer,integer,integer)',
                    'public.fail_product_cutout(uuid,uuid,text)']) f;
select ok(bool_and(has_function_privilege('service_role', f, 'execute')),'jobs do')
  from unnest(array['public.queue_product_cutout(uuid,text,text,uuid)','public.record_product_cutout(uuid,uuid,integer,integer,integer)',
                    'public.fail_product_cutout(uuid,uuid,text)']) f;
select ok(not bool_or(has_function_privilege(r, 'private.leased_product_cutout(uuid,uuid)', 'execute')),'the lease helper is not callable')
  from unnest(array['anon','authenticated','service_role']) r;
select ok(not bool_or(has_table_privilege(r, 'public.product_cutouts', p)),'nobody writes cut-outs but the commands')
  from unnest(array['anon','authenticated','service_role']) r, unnest(array['insert','update','delete','truncate']) p;
select is((select public::text || ':' || file_size_limit || ':' || array_to_string(allowed_mime_types, ',') from storage.buckets where id='product-cutouts'),
  'false:8388608:image/png','the pictures are private PNGs of at most 8 MiB');

select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;

-- What it takes.
select throws_ok($$select public.queue_product_cutout(gen_random_uuid(),'https://cdn.shop.example/tray.jpg','cdn.shop.example/tray.jpg')$$,
  '22023','Workspace not found','a real workspace');
select throws_ok($$select pg_temp.q('http://cdn.shop.example/tray.jpg')$$,'22023','A cut-out starts from an https photo','an https photo');
select throws_ok($$select pg_temp.q('https://user@cdn.shop.example/tray.jpg')$$,'22023',null,'with no name or password');
select throws_ok($$select pg_temp.q('https://cdn.shop.example/tray.jpg','')$$,'22023','A cut-out needs its photo''s key','and its key');

-- Queued once: one cut-out and one job, the same photo again is the same cut-out.
select set_config('test.c1',pg_temp.q()::text,true);
select is(pg_temp.q('https://cdn.shop.example/tray_800x.jpg')::text,current_setting('test.c1'),'the same photo at another size is the same cut-out');
select is((select state || ':' || tenant_id || ':' || source_url from public.product_cutouts where id=current_setting('test.c1')::uuid),
  'queued:00000000-0000-4000-8000-000000000101:https://cdn.shop.example/tray.jpg','it is queued for the workspace, from its first address');
select is((select count(*)::int from public.platform_jobs where kind='image.cutout' and subject_key=current_setting('test.c1')),1,'with one cut-out job');

-- Done: only with its stored picture, at the size reported.
select pg_temp.claim(current_setting('test.c1'));
select throws_ok($$select public.record_product_cutout(current_setting('test.job')::uuid,current_setting('test.jl')::uuid,400,900,1000)$$,
  '23514','Stored picture missing','a cut-out is recorded only once it is stored');
reset role;
insert into storage.objects(bucket_id, name, metadata) values ('product-cutouts','cut/'||current_setting('test.c1')||'.png',
  '{"size":1000,"mimetype":"image/png","eTag":"\"e1\""}');
set local role service_role;
select throws_ok($$select public.record_product_cutout(current_setting('test.job')::uuid,current_setting('test.jl')::uuid,400,900,999)$$,
  '23514','The stored picture is not the one reported','at the size stored');
select throws_ok($$select public.record_product_cutout(current_setting('test.job')::uuid,current_setting('test.jl')::uuid,4000,900,1000)$$,
  '23514','The cut-out is not a usable size','at most 1,600 px a side');
select throws_ok($$select public.record_product_cutout(current_setting('test.job')::uuid,gen_random_uuid(),400,900,1000)$$,
  'PT409',null,'under the job''s own lease');
select lives_ok($$select public.record_product_cutout(current_setting('test.job')::uuid,current_setting('test.jl')::uuid,400,900,1000)$$,'the cut-out is recorded');
select is((select state || ':' || path || ':' || width || ':' || height || ':' || bytes || ':' || etag from public.product_cutouts where id=current_setting('test.c1')::uuid),
  'done:cut/'||current_setting('test.c1')||'.png:400:900:1000:"e1"','the cut-out is done, with its stored picture''s tag');
select is((select status from public.platform_jobs where id=current_setting('test.job')::uuid),'succeeded','and its job is done');
select throws_ok($$select public.record_product_cutout(current_setting('test.job')::uuid,current_setting('test.jl')::uuid,400,900,1000)$$,
  'PT409',null,'a finished cut-out is recorded once');

-- A photo with no product to cut out fails at once.
select set_config('test.c2',pg_temp.q('https://cdn.shop.example/life.jpg','cdn.shop.example/life.jpg')::text,true);
select pg_temp.claim(current_setting('test.c2'));
select throws_ok($$select public.fail_product_cutout(current_setting('test.job')::uuid,current_setting('test.jl')::uuid,'gone')$$,'23514','Invalid failure','a known failure only');
select lives_ok($$select public.fail_product_cutout(current_setting('test.job')::uuid,current_setting('test.jl')::uuid,'no_subject')$$,'a photo with no product is failed');
select is((select state || ':' || failure from public.product_cutouts where id=current_setting('test.c2')::uuid),'failed:no_subject','at once');
select is((select status || ':' || (result->>'failure') from public.platform_jobs where id=current_setting('test.job')::uuid),'succeeded:no_subject','its job is done, with the reason');

-- A download failure is tried again, and fails with the job's last attempt.
select set_config('test.c3',pg_temp.q('https://cdn.shop.example/cup.jpg','cdn.shop.example/cup.jpg')::text,true);
select pg_temp.claim(current_setting('test.c3'));
select public.fail_product_cutout(current_setting('test.job')::uuid,current_setting('test.jl')::uuid,'fetch_failed');
select is((select c.state || ':' || j.status || ':' || j.last_error_code from public.product_cutouts c, public.platform_jobs j
  where c.id=current_setting('test.c3')::uuid and j.id=current_setting('test.job')::uuid),'queued:retry_wait:cutout_fetch_failed','a download failure is tried again');
reset role;
update public.platform_jobs set attempt = 3, available_at = now() where id=current_setting('test.job')::uuid;
set local role service_role;
select set_config('test.jl',(select lease_token::text from public.claim_platform_job(array['image.cutout'])),true);
select public.fail_product_cutout(current_setting('test.job')::uuid,current_setting('test.jl')::uuid,'failed');
select is((select c.state || ':' || c.failure || ':' || j.status from public.product_cutouts c, public.platform_jobs j
  where c.id=current_setting('test.c3')::uuid and j.id=current_setting('test.job')::uuid),'failed:failed:failed','the last attempt fails the cut-out');

-- A job that fails for good on a lease that ran out fails its cut-out.
select set_config('test.c4',pg_temp.q('https://cdn.shop.example/mug.png','cdn.shop.example/mug.png')::text,true);
select pg_temp.claim(current_setting('test.c4'));
reset role;
update public.platform_jobs set lease_expires_at = now() - interval '1 minute', attempt = 4 where id=current_setting('test.job')::uuid;
set local role service_role;
select throws_ok($$select public.record_product_cutout(current_setting('test.job')::uuid,current_setting('test.jl')::uuid,400,900,1000)$$,
  'PT409',null,'never under a lease that ran out');
select public.claim_platform_job(array['image.cutout']);
select is((select c.state || ':' || c.failure || ':' || j.status from public.product_cutouts c, public.platform_jobs j
  where c.id=current_setting('test.c4')::uuid and j.id=current_setting('test.job')::uuid),'failed:timeout:failed','a job that fails for good fails its cut-out');

-- Another kind's job cuts out nothing (and the older kinds are still jobs).
reset role;
insert into public.platform_jobs(kind, subject_key, idempotency_key) values ('inbox.variant','test-variant','test:inbox.variant:cutouts');
set local role service_role;
select set_config('test.vjob',(select id::text from public.platform_jobs where idempotency_key='test:inbox.variant:cutouts'),true);
select set_config('test.vl',(select lease_token::text from public.claim_platform_job(array['inbox.variant'])),true);
select throws_ok($$select public.record_product_cutout(current_setting('test.vjob')::uuid,current_setting('test.vl')::uuid,400,900,1000)$$,
  '23514','This job cuts out no photo','another kind''s job cuts out no photo');

-- Another workspace's product is never tied to this workspace's cut-out.
reset role;
insert into public.products (id, tenant_id, title, url, stock_observed_at, source)
  select '00000000-0000-4000-8000-00000000c001', t.id, 'Other tray', 'https://other.example/tray', now(), 'manual'
  from public.tenants t where t.id <> '00000000-0000-4000-8000-000000000101' limit 1;
set local role service_role;
select set_config('test.c5',public.queue_product_cutout('00000000-0000-4000-8000-000000000101','https://cdn.shop.example/bowl.jpg','cdn.shop.example/bowl.jpg',
  '00000000-0000-4000-8000-00000000c001')::text,true);
select is((select product_id from public.product_cutouts where id=current_setting('test.c5')::uuid),null,'another workspace''s product is not tied to it');
reset role;

-- Who sees them: the workspace's members, never another workspace.
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
set local role authenticated;
select is((select count(*)::int from public.product_cutouts),5,'the workspace''s members see its cut-outs');
select is((select count(*)::int from storage.objects where bucket_id='product-cutouts' and name='cut/'||current_setting('test.c1')||'.png'),1,'and their pictures');
select throws_ok($$select public.queue_product_cutout('00000000-0000-4000-8000-000000000101','https://cdn.shop.example/x.jpg','cdn.shop.example/x.jpg')$$,
  '42501',null,'a member cannot queue one himself');
reset role;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000004","role":"authenticated"}',true);
set local role authenticated;
select is((select count(*)::int from public.product_cutouts),0,'another workspace sees none');
select is((select count(*)::int from storage.objects where bucket_id='product-cutouts'),0,'nor their pictures');
reset role;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000002","role":"authenticated"}',true);
set local role authenticated;
select is((select count(*)::int from public.product_cutouts),5,'platform admins see every cut-out');
reset role;
set local role anon;
select throws_ok($$select count(*) from public.product_cutouts$$,'42501',null,'nobody signed out reads cut-outs');
reset role;

select * from finish();
rollback;
