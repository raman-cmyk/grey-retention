begin;
select no_plan();
-- BRAND-RULES-001. Tenant 101 owner = ...001, staff = ...005, admin = ...006; tenant 102 owner = ...004. Synthetic seed only.
create function pg_temp.save(t text, r text, kind text, rule text, words text[], keep boolean) returns uuid language sql as $$
  select public.save_owner_rule(('00000000-0000-4000-8000-000000000'||t)::uuid,('00000000-0000-4000-9000-000000000'||r)::uuid,kind,rule,words,'his words',keep) $$;

-- Nobody without a session, no staff, admin or other owner.
select set_config('request.jwt.claims','{"role":"anon"}',true);
set local role anon;
select throws_ok($$select pg_temp.save('101','001','dont','Never say cheap','{cheap}',true)$$,'42501',null,'no session, no rule');
reset role;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000005","role":"authenticated"}',true);
set local role authenticated;
select throws_ok($$select pg_temp.save('101','001','dont','Never say cheap','{cheap}',true)$$,'42501',null,'staff cannot add');
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000006","role":"authenticated"}',true);
select throws_ok($$select pg_temp.save('101','001','dont','Never say cheap','{cheap}',true)$$,'42501',null,'an admin cannot add');
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000004","role":"authenticated"}',true);
select throws_ok($$select pg_temp.save('101','001','dont','Never say cheap','{cheap}',true)$$,'42501',null,'another owner cannot add here');

-- The owner adds one; a repeated click or the same words are one rule.
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select set_config('test.a',pg_temp.save('101','001','dont',' Never say cheap ','{cheap}',true)::text,true);
select is((select rule||'|'||source||'|'||status||'|'||blocked_words::text from public.agent_memory_rules where id=current_setting('test.a')::uuid),
  'Never say cheap|owner_rule|active|{cheap}','the owner adds a rule');
select is(pg_temp.save('101','001','dont','Something else','{}',true)::text,current_setting('test.a'),'a repeated click is one rule');
select throws_ok($$select pg_temp.save('101','002','dont','never say CHEAP','{}',true)$$,'PT409',null,'the same words are never two rules');
select throws_ok($$select pg_temp.save('101','001','dont','Never say cheap','{cheap}',false)$$,'PT409',null,'a no after a yes is a conflict');

-- "Only this time" is kept as retired: no agent reads it.
select set_config('test.no',pg_temp.save('101','003','dont','Never use red','{}',false)::text,true);
select ok((select status='retired' and retired_by='00000000-0000-4000-8000-000000000001' and retired_at is not null
  from public.agent_memory_rules where id=current_setting('test.no')::uuid),'a turned down rule is never in use');

select throws_ok($$select pg_temp.save('101','003','dont','Never use red','{}',true)$$,'PT409',null,'a yes after a no is never said to be saved');
select lives_ok($$select pg_temp.save('101','003','dont','Never use red','{}',false)$$,'the same no again is fine');

-- Bad input.
select throws_ok($$select pg_temp.save('101','010','maybe','Never say cheap','{}',true)$$,'23514',null,'do or don''t only');
select throws_ok($$select pg_temp.save('101','010','dont','no','{}',true)$$,'23514',null,'too short');
select throws_ok($$select pg_temp.save('101','010','dont',repeat('a',301),'{}',true)$$,'23514',null,'too long');
select throws_ok($$select pg_temp.save('101','010','do','Say thank you','{thanks}',true)$$,'23514',null,'a do bans no words');
select throws_ok($$select pg_temp.save('101','010','dont','Never say it',array[null]::text[],true)$$,'23514',null,'no empty word');
select throws_ok($$select pg_temp.save('101','010','dont','Never say it','{}',null)$$,'23514',null,'yes or no only');

-- Changing one: this owner, the revision read, and only his own rules.
select is(public.edit_owner_rule('00000000-0000-4000-8000-000000000101',current_setting('test.a')::uuid,1,'dont','Never say bargain','{bargain}'),2,'the owner changes it');
select is((select blocked_words::text from public.agent_memory_rules where id=current_setting('test.a')::uuid),'{bargain}','its words change too');
select throws_ok($$select public.edit_owner_rule('00000000-0000-4000-8000-000000000101',current_setting('test.a')::uuid,1,'dont','Never say deal','{}')$$,'PT409',null,'a stale page is a conflict');
select throws_ok($$select public.edit_owner_rule('00000000-0000-4000-8000-000000000101',current_setting('test.no')::uuid,1,'dont','Never use blue','{}')$$,'PT409',null,'a rule not in use cannot change');
select set_config('test.b',pg_temp.save('101','004','dont','Never say deal','{}',true)::text,true);
select throws_ok($$select public.edit_owner_rule('00000000-0000-4000-8000-000000000101',current_setting('test.b')::uuid,1,'dont','never say bargain','{}')$$,'PT409',null,'an edit never makes two of one rule');
select lives_ok($$select public.retire_memory_rule('00000000-0000-4000-8000-000000000101',current_setting('test.b')::uuid,1)$$,'the spare one goes');
select throws_ok($$update public.agent_memory_rules set blocked_words='{}'$$,'42501',null,'no direct change');
reset role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
select set_config('test.l',public.add_memory_rule(jsonb_build_object('tenantId','00000000-0000-4000-8000-000000000101',
  'kind','do','rule','Lead with one product','confidence',0.8,'source','results','idempotencyKey','own:101:l'))::text,true);
reset role;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
set local role authenticated;
select throws_ok($$select public.edit_owner_rule('00000000-0000-4000-8000-000000000101',current_setting('test.l')::uuid,1,'do','Another lesson','{}')$$,'42501',null,'a learned rule is not his to rewrite');
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000004","role":"authenticated"}',true);
select throws_ok($$select public.edit_owner_rule('00000000-0000-4000-8000-000000000102',current_setting('test.a')::uuid,2,'dont','Never say deal','{}')$$,'42501',null,'another owner cannot change it');
select is((select count(*)::int from public.agent_memory_rules where source='owner_rule'),0,'another workspace never reads it');

-- At most 40; removing one makes room, and the removed one can come back.
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select count(pg_temp.save('101',n::text,'do','Rule number '||n,'{}',true)) from generate_series(101,139) n;
select throws_ok($$select pg_temp.save('101','200','do','One too many','{}',true)$$,'PT409',null,'at most 40');
select lives_ok($$select pg_temp.save('101','201','do','One too many','{}',false)$$,'a no always fits');
select lives_ok($$select public.retire_memory_rule('00000000-0000-4000-8000-000000000101',current_setting('test.a')::uuid,2)$$,'the owner removes one');
select lives_ok($$select pg_temp.save('101','202','dont','Never say bargain','{bargain}',true)$$,'and can add it again');
select * from finish();
rollback;
