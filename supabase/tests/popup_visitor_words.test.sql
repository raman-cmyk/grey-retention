begin;
select no_plan();
-- POP-VISIT-301: other visitors' words in a live popup. Synthetic seed only.
create function pg_temp.with_versions(versions jsonb) returns boolean language sql as $$
  select private.popup_payload_ok('00000000-0000-4000-8000-000000000101', jsonb_build_object('markup','<p>x</p>','styles','p{}',
    'display','{}'::jsonb,'origins',jsonb_build_array('https://example.com'),'claimsDiscount',false,'versions',versions));
$$;
select ok(pg_temp.with_versions(null),'a popup without them, as before');
select ok(pg_temp.with_versions('{}'),'none');
select ok(pg_temp.with_versions('{"returning":{"markup":"<p>y</p>","styles":""},"bought":{"markup":"<p>y</p>","styles":""},"leaving":{"markup":"<p>y</p>","styles":""}}'),'the three visitors');
select ok(not pg_temp.with_versions('[]'),'not a list');
select ok(not pg_temp.with_versions('{"vip":{"markup":"<p>y</p>","styles":""}}'),'an unknown visitor');
select ok(not pg_temp.with_versions('{"returning":{"markup":"<script>x","styles":""}}'),'a script');
select ok(not pg_temp.with_versions('{"returning":{"markup":"<p>y</p>"}}'),'a version without its styles');
select ok(not pg_temp.with_versions('{"returning":{"markup":"<p>y</p>","styles":"","reward":{"code":"BIG50"}}}'),'an offer never hides in one');
select ok(not private.popup_payload_ok('00000000-0000-4000-8000-000000000101','{"markup":"<p>x</p>","styles":"","versions":{}}'),'the earlier checks still run');
select is(has_function_privilege('authenticated','private.popup_payload_ok(uuid,jsonb)','execute'),false,'not callable by a member');
select is(has_function_privilege('service_role','private.popup_payload_ok(uuid,jsonb)','execute'),has_function_privilege('service_role','private.popup_payload_ok_before_versions(uuid,jsonb)','execute'),'the same rights as before');
select * from finish();
rollback;
