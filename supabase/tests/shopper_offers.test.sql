begin;
select no_plan();
-- POP-OFFER-202. Tenant 101: owner ...001, admin ...006, staff ...005. Tenant 102 owner ...004. Synthetic seed only.
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
set local role authenticated;

select set_config('test.gift',public.add_shopper_offer('00000000-0000-4000-8000-000000000101','gift','Free sample','SAMPLE1',3)::text,true);
select ok(current_setting('test.gift') <> '','the owner adds a gift');
select set_config('test.dear',public.add_shopper_offer('00000000-0000-4000-8000-000000000101','amount','$20 off','TWENTY',20)::text,true);
select set_config('test.early',public.add_shopper_offer('00000000-0000-4000-8000-000000000101','access','Early access',null,0)::text,true);
select set_config('test.code',public.add_discount_code('00000000-0000-4000-8000-000000000101','WELCOME10',10,null)::text,true);
select set_config('test.big',public.add_discount_code('00000000-0000-4000-8000-000000000101','BIG30',30,null)::text,true);
select throws_ok($$select public.add_shopper_offer('00000000-0000-4000-8000-000000000101','gift','free SAMPLE',null,1)$$,'PT409',null,'the same words twice');
select throws_ok($$select public.add_shopper_offer('00000000-0000-4000-8000-000000000101','gift','Free pouch','welcome10',1)$$,'PT409',null,'a code a percent already uses');
select throws_ok($$select public.add_shopper_offer('00000000-0000-4000-8000-000000000101','amount','50% off',null,1)$$,'23514',null,'a percent never goes around the biggest discount');
select throws_ok($$select public.add_shopper_offer('00000000-0000-4000-8000-000000000101','gift','Free pouch',null,null)$$,'23514',null,'what it costs is needed');
select throws_ok($$select public.add_shopper_offer('00000000-0000-4000-8000-000000000101','other','Free pouch',null,1)$$,'23514',null,'an unknown kind');

-- The plan: limits and the new visitor's offer, together or not at all.
select throws_ok(format($$select public.save_offer_plan('00000000-0000-4000-8000-000000000101',15,0,8,'{}','offer',%L,0)$$,current_setting('test.dear')),'23514',null,'an offer above the cost limit');
select is((select count(*) from public.brand_offers),0::bigint,'and the biggest discount was not saved either');
select throws_ok(format($$select public.save_offer_plan('00000000-0000-4000-8000-000000000101',15,0,8,'{}','code',%L,0)$$,current_setting('test.big')),'23514',null,'a code above the biggest discount');
select throws_ok($$select public.save_offer_plan('00000000-0000-4000-8000-000000000101',15,0,8,'{}',null,null,0)$$,'23514',null,'a new visitor choice is needed');
select throws_ok($$select public.save_offer_plan('00000000-0000-4000-8000-000000000101',15,0,8,'{shoes}','none',null,0)$$,'23514',null,'an unknown never-discount group');
select is(public.save_offer_plan('00000000-0000-4000-8000-000000000101',15,0,8,'{gift_cards}','offer',current_setting('test.gift')::uuid,0),1,'the first plan');
select is((select max_discount_percent from public.brand_offers),15,'the biggest discount is saved with it');
select throws_ok($$select public.save_offer_plan('00000000-0000-4000-8000-000000000101',15,1,8,'{}','none',null,0)$$,'PT409',null,'a stale plan is a conflict');
select throws_ok($$select public.save_offer_plan('00000000-0000-4000-8000-000000000101',12,0,8,'{}','none',null,1)$$,'PT409',null,'a stale biggest discount is a conflict');
select is(public.save_offer_plan('00000000-0000-4000-8000-000000000101',15,1,8,'{}','code',current_setting('test.code')::uuid,1),2,'changed to a percent code');
select is(public.save_offer_plan('00000000-0000-4000-8000-000000000101',15,1,null,'{}','offer',current_setting('test.early')::uuid,2),3,'an offer that costs nothing needs no cost limit');
select is(public.save_offer_plan('00000000-0000-4000-8000-000000000101',15,1,8,'{gift_cards,sale_items}','offer',current_setting('test.gift')::uuid,3),4,'and back to the gift');

-- Offers for other shoppers.
select throws_ok(format($$select public.save_offer_plan('00000000-0000-4000-8000-000000000101',15,1,8,'{gift_cards}','offer',%L,4,jsonb_build_array(jsonb_build_object('group','leaving','kind','offer','id',%L)))$$,current_setting('test.gift'),current_setting('test.dear')),'23514',null,'a group offer above the cost limit');
select throws_ok(format($$select public.save_offer_plan('00000000-0000-4000-8000-000000000101',15,1,8,'{gift_cards}','offer',%L,4,jsonb_build_array(jsonb_build_object('group','big_cart','kind','offer','id',%L)))$$,current_setting('test.gift'),current_setting('test.early')),'23514',null,'a big cart needs an amount');
select throws_ok(format($$select public.save_offer_plan('00000000-0000-4000-8000-000000000101',15,1,8,'{gift_cards}','offer',%L,4,jsonb_build_array(jsonb_build_object('group','vip','kind','offer','id',%L)))$$,current_setting('test.gift'),current_setting('test.early')),'23514',null,'an unknown group');
select throws_ok(format($$select public.save_offer_plan('00000000-0000-4000-8000-000000000101',15,1,8,'{gift_cards}','offer',%L,4,jsonb_build_array(jsonb_build_object('group','bought','id',%L)))$$,current_setting('test.gift'),current_setting('test.early')),'23514',null,'a group offer without its kind');
select is(public.save_offer_plan('00000000-0000-4000-8000-000000000101',15,1,8,'{gift_cards}','offer',current_setting('test.gift')::uuid,4,
  jsonb_build_array(jsonb_build_object('group','leaving','kind','code','id',current_setting('test.code')),
    jsonb_build_object('group','big_cart','kind','offer','id',current_setting('test.early'),'over',80))),5,'two groups get something else');
select is((select string_agg(shopper_group,',' order by shopper_group) from public.offer_groups),'big_cart,leaving','both are kept');
select is(public.save_offer_plan('00000000-0000-4000-8000-000000000101',15,1,8,'{gift_cards}','offer',current_setting('test.gift')::uuid,5),6,'and taken off again');
select is((select count(*) from public.offer_groups),0::bigint,'none is left');

-- No direct writes.
select throws_ok($$delete from public.offer_groups$$,'42501',null,'no direct change of the groups');
select throws_ok($$update public.offer_plans set max_cost=999$$,'42501',null,'no direct update of the plan');
select throws_ok($$insert into public.shopper_offers(tenant_id,kind,label,cost) values('00000000-0000-4000-8000-000000000101','gift','Direct',0)$$,'42501',null,'no direct insert');

-- Staff read, never change. Another workspace sees and changes nothing.
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000005","role":"authenticated"}',true);
select is((select new_visitor from public.offer_plans),'offer','staff read the plan');
select throws_ok($$select public.save_offer_plan('00000000-0000-4000-8000-000000000101',15,1,8,'{}','none',null,6)$$,'42501',null,'staff cannot change it');
select throws_ok($$select public.add_shopper_offer('00000000-0000-4000-8000-000000000101','gift','Staff gift',null,1)$$,'42501',null,'staff cannot add an offer');
select throws_ok(format($$select public.retire_shopper_offer(%L)$$,current_setting('test.gift')),'42501',null,'staff cannot remove one');
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000004","role":"authenticated"}',true);
select is((select count(*) from public.shopper_offers)+(select count(*) from public.offer_plans),0::bigint,'another workspace reads none');
select throws_ok(format($$select public.retire_shopper_offer(%L)$$,current_setting('test.gift')),'42501',null,'nor removes one');
select throws_ok(format($$select public.save_offer_plan('00000000-0000-4000-8000-000000000102',15,0,8,'{}','offer',%L,0)$$,current_setting('test.gift')),'23514',null,'nor uses one of theirs');

-- What a popup may claim.
reset role;
create function pg_temp.claims(reward jsonb) returns boolean language sql as $$
  select private.popup_payload_ok('00000000-0000-4000-8000-000000000101', jsonb_build_object('markup','<p>x</p>','styles','p{}',
    'display','{}'::jsonb,'origins',jsonb_build_array('https://example.com'),'claimsDiscount',true,'reward',reward));
$$;
select ok(pg_temp.claims(jsonb_build_object('offerId',current_setting('test.gift'),'label','Free sample','code','SAMPLE1','percent',null)),'the saved gift');
select ok(pg_temp.claims(jsonb_build_object('offerId',current_setting('test.early'),'label','Early access','code',null,'percent',null)),'an offer with no code');
select ok(not pg_temp.claims(jsonb_build_object('offerId',current_setting('test.gift'),'label','Free car','code','SAMPLE1')),'other words');
select ok(not pg_temp.claims(jsonb_build_object('offerId',current_setting('test.gift'),'label','Free sample','code','OTHER')),'another code');
select ok(not pg_temp.claims(jsonb_build_object('offerId',current_setting('test.gift'),'label','Free sample','code','SAMPLE1','percent',90)),'a percent slipped in');
select ok(not pg_temp.claims(jsonb_build_object('offerId',current_setting('test.dear'),'label','$20 off','code','TWENTY')),'above the cost limit');
select ok(pg_temp.claims(jsonb_build_object('codeId',current_setting('test.code'),'label','10% off','code','WELCOME10','percent',10)),'a percent code, as before');

create function pg_temp.with_groups(groups jsonb) returns boolean language sql as $$
  select private.popup_payload_ok('00000000-0000-4000-8000-000000000101', jsonb_build_object('markup','<p>x</p>','styles','p{}',
    'display','{}'::jsonb,'origins',jsonb_build_array('https://example.com'),'claimsDiscount',false,'groups',groups));
$$;
create function pg_temp.variant(label text) returns jsonb language sql as $$
  select jsonb_build_object('markup','<p>y</p>','styles','p{}','reward',jsonb_build_object('offerId',current_setting('test.gift'),'label',label,'code','SAMPLE1'));
$$;
select ok(pg_temp.with_groups('{}'),'no groups');
select ok(pg_temp.with_groups(jsonb_build_object('leaving',pg_temp.variant('Free sample'))),'a group with a real offer');
select ok(not pg_temp.with_groups(jsonb_build_object('leaving',pg_temp.variant('Free car'))),'a group with other words');
select ok(not pg_temp.with_groups(jsonb_build_object('vip',pg_temp.variant('Free sample'))),'an unknown group in a popup');
select ok(not pg_temp.with_groups(jsonb_build_object('big_cart',pg_temp.variant('Free sample'))),'a big cart without its amount');
select ok(pg_temp.with_groups(jsonb_build_object('big_cart',pg_temp.variant('Free sample')||'{"over":80}')),'a big cart with it');
select ok(not pg_temp.with_groups(jsonb_build_object('leaving',pg_temp.variant('Free sample')||'{"markup":"<script>x"}')),'a script in a group');
select ok(private.popup_same_terms('{}',jsonb_build_object('groups','{}'::jsonb)),'no groups are the same terms');
select ok(not private.popup_same_terms('{}',jsonb_build_object('groups',jsonb_build_object('leaving',pg_temp.variant('Free sample')))),'a test never adds a group offer');

select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000006","role":"authenticated"}',true);
set local role authenticated;
select lives_ok(format($$select public.retire_shopper_offer(%L)$$,current_setting('test.gift')),'an admin removes the gift');
select lives_ok(format($$select public.retire_shopper_offer(%L)$$,current_setting('test.gift')),'twice is fine');
reset role;
select ok(not pg_temp.claims(jsonb_build_object('offerId',current_setting('test.gift'),'label','Free sample','code','SAMPLE1')),'a removed offer cannot go live');
select * from finish();
rollback;
