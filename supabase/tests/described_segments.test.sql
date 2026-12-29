begin;
select plan(12);

-- SEG-DESCRIBE-001. Owner ...01 is in workspace 101; owner ...04 runs 102.
select ok(not bool_or(has_table_privilege(r,'public.described_segments',p)),'no role writes segments directly')
  from unnest(array['anon','authenticated','service_role']) r, unnest(array['insert','update','delete','truncate']) p;
select ok(not has_table_privilege('anon','public.described_segments','select'),'anonymous visitors cannot read segments');
select ok(not bool_or(has_function_privilege(r,'public.save_described_segment(uuid,uuid,text,text,text,text,jsonb)','execute')),'only the server saves a segment')
  from unnest(array['anon','authenticated']) r;

set local role service_role;
select throws_ok($$select public.save_described_segment('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001','Seg1','Repeat buyers','email','words','{}')$$,'42501',null,'a call without the server role claim is refused');
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select lives_ok($$select public.save_described_segment('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001','Seg1','Repeat buyers','email','people who bought twice','{"include":[]}')$$,'a segment is saved');
select lives_ok($$select public.save_described_segment('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001','Seg1','Other name','email','again','{"include":[]}')$$,'the same segment again is no error');
select throws_ok($$select public.save_described_segment('00000000-0000-4000-8000-0000000009ff','00000000-0000-4000-8000-000000000001','Seg2','Repeat buyers','email','words','{}')$$,'42501',null,'an unknown workspace is refused');
select throws_ok($$select public.save_described_segment('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001','not an id','Repeat buyers','email','words','{}')$$,'23514',null,'only a Klaviyo id is saved');

select throws_ok($$select public.save_described_segment('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000004','Seg3','Repeat buyers','email','words','{}')$$,'42501',null,'the owner of another workspace is refused');
select throws_ok($$select public.save_described_segment('00000000-0000-4000-8000-000000000101',null,'Seg3','Repeat buyers','email','words','{}')$$,'42501',null,'nobody is refused');

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select is((select string_agg(name,',') from public.described_segments),'Other name','the owner sees one segment, as saved last');
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000004","role":"authenticated"}',true);
select is((select count(*)::integer from public.described_segments),0,'another owner sees none of them');
select * from finish();
rollback;
