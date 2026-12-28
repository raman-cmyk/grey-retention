begin;
select no_plan();

-- SEQ-CARDS: every signed-in person reads the cards; only a super admin
-- (...02) changes them, never an owner (...01) or a plain admin (...05).
create function pg_temp.as_user(sub text) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',sub,'role','authenticated')::text,true)
$$;
insert into public.platform_admins(profile_id,role) values ('00000000-0000-4000-8000-000000000005','admin') on conflict (profile_id) do nothing;

select ok(not bool_or(has_table_privilege(r, t, p)),'nobody writes the tables directly')
  from unnest(array['anon','authenticated','service_role']) r, unnest(array['public.sequence_cards','public.sequence_card_order']) t,
       unnest(array['insert','update','delete','truncate']) p;
select ok(not bool_or(has_function_privilege(r, f, 'execute')),'visitors and jobs cannot run the commands')
  from unnest(array['anon','service_role']) r, unnest(array['public.admin_save_sequence_card(text,jsonb,integer)',
    'public.admin_reset_sequence_card(text,integer)','public.admin_set_first_sequence_cards(text[])']) f;
select ok(not has_any_column_privilege('anon',t,'select'),'visitors read nothing')
  from unnest(array['public.sequence_cards','public.sequence_card_order']) t;
select ok(not has_column_privilege('authenticated','public.sequence_cards','updated_by','select'),'stores do not see which admin changed a card');
select is((select public from storage.buckets where id='sequence-card-pictures'),false,'pictures are kept in a private bucket');

insert into storage.objects(bucket_id,name) values ('sequence-card-pictures','a.webp');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select throws_ok($$select public.admin_save_sequence_card('restock','{"name":"Mine"}',0)$$,'42501',null,'an owner cannot change a card');
select throws_ok($$select public.admin_reset_sequence_card('restock',1)$$,'42501',null,'or reset one');
select is((select count(*) from storage.objects where bucket_id='sequence-card-pictures'),0::bigint,'or list the pictures');
select throws_ok($$insert into storage.objects(bucket_id,name) values ('sequence-card-pictures','b.webp')$$,'42501',null,'or add one');
select throws_ok($$select public.admin_set_first_sequence_cards(array['a1','b1','c1','d1'])$$,'42501',null,'or choose the first four');
select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
select throws_ok($$select public.admin_save_sequence_card('restock','{"name":"Mine"}',0)$$,'42501','Super admin required','a plain admin cannot either');
select throws_ok($$select public.admin_reset_sequence_card('restock',1)$$,'42501','Super admin required','nor reset one');
select throws_ok($$select public.admin_set_first_sequence_cards(array['a1','b1','c1','d1'])$$,'42501','Super admin required','nor choose the first four');

select pg_temp.as_user('00000000-0000-4000-8000-000000000002');
select is(public.admin_save_sequence_card('restock','{"name":"Back again","hidden":false}',0),1,'a super admin saves a card');
select throws_ok($$select public.admin_save_sequence_card('restock','{"name":"Late"}',0)$$,'PT409','Sequence card changed','not over a version he has not seen');
select is(public.admin_save_sequence_card('restock','{"name":"Back once more","hidden":true}',1),2,'then changes it');
select throws_ok($$select public.admin_save_sequence_card('restock','{"name":"Late"}',1)$$,'PT409','Sequence card changed','an older version is refused');
select throws_ok($$select public.admin_save_sequence_card('Bad Id','{"name":"x"}',0)$$,'23514',null,'a known kind of id only');
select throws_ok($$select public.admin_save_sequence_card('restock','[]',2)$$,'23514',null,'a card only');
select throws_ok($$select public.admin_set_first_sequence_cards(array['restock','restock','sale-event','win-back'])$$,'23514',null,'four different cards');
select throws_ok($$select public.admin_set_first_sequence_cards(array['restock','sale-event','win-back'])$$,'23514',null,'and exactly four');
select lives_ok($$select public.admin_set_first_sequence_cards(array['bfcm','restock','sale-event','win-back'])$$,'the first four are chosen');
select lives_ok($$select public.admin_set_first_sequence_cards(array['restock','bfcm','sale-event','win-back'])$$,'and changed');

select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
select results_eq($$select card->>'name', revision from public.sequence_cards$$,$$values ('Back once more',2)$$,'every store reads the saved card');
select results_eq($$select first from public.sequence_card_order$$,$$values (array['restock','bfcm','sale-event','win-back'])$$,'and the order');

select pg_temp.as_user('00000000-0000-4000-8000-000000000002');
select throws_ok($$select public.admin_reset_sequence_card('restock',1)$$,'PT409','Sequence card changed','a reset needs the version seen');
select lives_ok($$select public.admin_reset_sequence_card('restock',2)$$,'a card goes back to its original');
select results_eq($$select card, revision from public.sequence_cards$$,$$values (null::jsonb,3)$$,'and its version still counts on');
select throws_ok($$select public.admin_save_sequence_card('restock','{"name":"Late"}',1)$$,'PT409','Sequence card changed','so an old window cannot save over it');
select throws_ok($$select public.admin_reset_sequence_card('restock',3)$$,'PT409','Sequence card changed','an original has nothing to reset');
select is(public.admin_save_sequence_card('restock','{"name":"Again"}',3),4,'and it can be changed again');
reset role;
select is((select count(*) from public.admin_audit_events where action like 'sequence_card%'),6::bigint,'every change is logged');

select * from finish();
rollback;
