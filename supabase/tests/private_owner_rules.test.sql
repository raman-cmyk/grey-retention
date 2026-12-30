begin;
select no_plan();
-- GROS-PRIV-002. Tenant 101 owner = ...001, staff = ...005, admin = ...006; tenant 102 owner = ...004; operator = ...002. Synthetic seed only.
create function pg_temp.be(n text) returns void language sql as $$
  select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000'||n||'","role":"authenticated"}',true) $$;
create function pg_temp.answer(r text, rule text, keep boolean) returns uuid language sql as $$
  select public.save_owner_rule('00000000-0000-4000-8000-000000000101',('00000000-0000-4000-9000-000000000'||r)::uuid,'dont',rule,'{}','the words from his private chat',keep) $$;
-- What the signed-in person reads of the owner's rules, by status.
create function pg_temp.sees() returns text language sql as $$
  select coalesce(string_agg(status||':'||rule||coalesce(nullif('|'||why,'|'),''),', ' order by status,rule),'nothing')
    from public.agent_memory_rules where source='owner_rule' $$;

-- A second owner of the same store, and two lessons, one of them ended.
insert into auth.users(id,email) values('00000000-0000-4000-8000-000000000971','co-owner@grey-retention.test');
insert into public.tenant_memberships(tenant_id,profile_id,role,status,accepted_at)
  values('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000971','owner','active',now());
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
select public.add_memory_rule(jsonb_build_object('tenantId','00000000-0000-4000-8000-000000000101','kind','do','rule',r,'why','Seen in 4 sends',
  'confidence',0.8,'source','results','idempotencyKey','priv:101:'||r)) from unnest(array['Lead with one product','Send on Tuesday']) r;
select public.update_memory_rule(id,1,'retired',0.2) from public.agent_memory_rules where rule='Send on Tuesday';
reset role;

-- The owner says no to one, keeps one, and removes one he kept.
select pg_temp.be('001');
set local role authenticated;
select set_config('test.no',pg_temp.answer('901','Never name our supplier',false)::text,true);
select pg_temp.answer('902','Never say cheap',true);
select public.retire_memory_rule('00000000-0000-4000-8000-000000000101',pg_temp.answer('903','Never use red',true),1);
select is(pg_temp.sees(),'active:Never say cheap, retired:Never name our supplier, retired:Never use red',
  'the owner reads what he turned down or removed, so GROS does not offer it again');
select is(pg_temp.answer('901','Never name our supplier',false)::text,current_setting('test.no'),'the same no again is still one row');

-- Everybody else on the team reads only the rule in use, without his words.
select pg_temp.be('005');
select is(pg_temp.sees(),'active:Never say cheap','staff read only the rule in use');
select is((select count(*) from public.agent_memory_rules where rule like 'Never name%' or id=current_setting('test.no')::uuid or idempotency_key like '%901'),0::bigint,
  'staff cannot find the declined rule with a filter');
select results_eq($$select status,rule,why from public.agent_memory_rules where source='results' and idempotency_key like 'priv:101:%' order by rule$$,
  $$values('active','Lead with one product','Seen in 4 sends'),('retired','Send on Tuesday','Seen in 4 sends')$$,'staff still read what the agents learned, also an ended lesson');
select pg_temp.be('006');
select is(pg_temp.sees(),'active:Never say cheap','a team admin reads only the rule in use');
select pg_temp.be('971');
select is(pg_temp.sees(),'active:Never say cheap','a second owner does not read what the first one turned down');
select pg_temp.be('002');
select is(pg_temp.sees(),'active:Never say cheap','an operator reads only the rule in use');
select pg_temp.be('004');
select is(pg_temp.sees(),'nothing','another store reads nothing');

-- The second owner's own no is his, and not the first owner's.
select pg_temp.be('971');
select pg_temp.answer('904','Never show prices',false);
select is(pg_temp.sees(),'active:Never say cheap, retired:Never show prices','a second owner reads his own no');
select pg_temp.be('001');
select is((select count(*) from public.agent_memory_rules where rule='Never show prices'),0::bigint,'and the first owner does not');

-- The server reads all of them (the chat worker asks per person), and nobody's words are kept.
reset role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
select results_eq($$select rule from public.agent_memory_rules where tenant_id='00000000-0000-4000-8000-000000000101' and source='owner_rule' and status='retired'
    and retired_by='00000000-0000-4000-8000-000000000001' and idempotency_key like '%90_' order by rule$$,
  $$values('Never name our supplier'),('Never use red')$$,'the server reads one person''s declined rules');
select is((select count(*) from public.agent_memory_rules where source='owner_rule' and why<>''),0::bigint,'no words from a chat are kept, for a no or a yes');
reset role;

-- Somebody who left the store reads nothing of it, not even his own no.
update public.tenant_memberships set status='inactive' where profile_id='00000000-0000-4000-8000-000000000971';
select pg_temp.be('971');
set local role authenticated;
select is(pg_temp.sees(),'nothing','a former owner reads nothing');
select * from finish();
rollback;
