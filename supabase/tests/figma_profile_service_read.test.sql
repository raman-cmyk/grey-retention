begin;
select plan(2);
select ok(has_table_privilege('service_role','public.brand_profile_sections','SELECT'),'the trusted background worker can read collected brand guidelines');
select ok(not has_table_privilege('anon','public.brand_profile_sections','SELECT'),'anonymous clients cannot read collected brand guidelines');
select * from finish();
rollback;
