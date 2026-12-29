begin;
select plan(10);

-- ANGLE-009: the words on a sent email's pictures. Owner ...01 is in
-- workspace 101; owner ...04 runs workspace 102.
create function pg_temp.as_user(sub text) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',sub,'role','authenticated')::text,true)
$$;
insert into public.klaviyo_campaigns(tenant_id,message_id,campaign_id,status,name,campaign_name,subject,channel,strategy,archived,ab_test,content_known,send_at,seen_at)
select t::uuid,m,'C'||m,'sent','n','c','s','email','static',false,false,true,now()-interval '1 day',now()
from (values ('00000000-0000-4000-8000-000000000101','PicA'),('00000000-0000-4000-8000-000000000102','PicOther')) x(t,m);

select ok((select picture_words is null and pictures_read_at is null and picture_tries=0 from public.klaviyo_campaigns where message_id='PicA'),'a new email''s pictures wait to be read');
select ok(not bool_or(has_column_privilege(r,'public.klaviyo_campaigns',c,'update')),'only the server writes them')
  from unnest(array['anon','authenticated']) r, unnest(array['picture_words','pictures_read_at','picture_tries']) c;

set local role service_role;
update public.klaviyo_campaigns set picture_words='One pan replaces five pots',pictures_read_at=now() where message_id in ('PicA','PicOther');
select throws_ok($$update public.klaviyo_campaigns set picture_words=repeat('a',4001) where message_id='PicA'$$,'23514',null,'too many words are refused');
select throws_ok($$update public.klaviyo_campaigns set picture_words='  ' where message_id='PicA'$$,'23514',null,'empty words are refused');
select throws_ok($$update public.klaviyo_campaigns set picture_tries=4 where message_id='PicA'$$,'23514',null,'it is tried three times at most');
-- The mirror's pull, as it writes an email it already has.
insert into public.klaviyo_campaigns(tenant_id,message_id,campaign_id,status,name,campaign_name,subject,channel,strategy,archived,ab_test,content_known,send_at,seen_at)
values ('00000000-0000-4000-8000-000000000101','PicA','CPicA','sent','n2','c','s','email','static',false,false,true,now()-interval '1 day',now())
on conflict (tenant_id,message_id) do update set name=excluded.name,seen_at=excluded.seen_at;
select ok((select name='n2' and picture_words='One pan replaces five pots' and pictures_read_at is not null from public.klaviyo_campaigns where message_id='PicA'),'a pull keeps them');
reset role;

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
select is((select count(*)::integer from public.klaviyo_campaigns where message_id='PicA' and picture_words is not null),1,'the owner reads the own workspace');
select is((select count(*)::integer from public.klaviyo_campaigns where message_id='PicOther'),0,'and never another one');
select throws_ok($$update public.klaviyo_campaigns set picture_words='x' where message_id='PicA'$$,'42501',null,'the owner cannot write them');
reset role;
set local role anon;
select throws_ok($$select picture_words from public.klaviyo_campaigns$$,'42501',null,'a visitor reads nothing');
reset role;
select * from finish();
rollback;
