-- GROS-BLOCKS-005. Growing presentation categories share the existing geometry
-- engine, source provenance, dedupe and quality gates. No new renderer enum.
create table public.library_categories (
  key text primary key check (length(key) between 1 and 150),
  kind text not null check (kind in ('header','hero','text','image','button','product_grid','columns','offer','social','footer','mixed')),
  name text not null check (length(name) between 1 and 100),
  created_at timestamptz not null default now()
);
alter table public.library_categories enable row level security;
revoke all on public.library_categories from public, anon, authenticated, service_role;
grant select on public.library_categories to authenticated, service_role;
create policy operator_read on public.library_categories for select to authenticated using ((select private.is_operator()));
alter table public.library_blocks add column category_key text references public.library_categories(key),
  add column category_locked boolean not null default false;
create index library_blocks_category on public.library_blocks(category_key) where tenant_id is null;

create function private.categorize_library_block() returns trigger language plpgsql security definer set search_path='' as $$
declare k text; label text;
begin
  if new.tenant_id is not null or new.category_locked then return new; end if;
  k := new.facts->'category'->>'key'; label := new.facts->'category'->>'name';
  if k is null or length(k) not between 1 and 150 or label is null or length(label) not between 1 and 100 then
    k := new.kind || ':' || coalesce(new.family,'general');
    label := initcap(replace(coalesce(new.family,new.kind),'_',' '));
  end if;
  insert into public.library_categories(key,kind,name) values(k,new.kind,label) on conflict(key) do nothing;
  new.category_key := k;
  return new;
end $$;
revoke all on function private.categorize_library_block() from public, anon, authenticated, service_role;
create trigger categorize_library_block before insert or update of facts,family,kind on public.library_blocks
  for each row execute function private.categorize_library_block();
update public.library_blocks set facts=facts where tenant_id is null;

create function public.admin_move_library_block(block uuid, category_name text, shown timestamptz) returns void
language plpgsql security definer set search_path='' as $$
declare b public.library_blocks; k text; label text := btrim(category_name);
begin
  perform private.require_admin(true);
  if label is null or length(label) not between 1 and 100 or label ~ '[[:cntrl:]]' then
    raise exception 'Invalid category' using errcode='23514'; end if;
  select * into b from public.library_blocks where id=block and tenant_id is null for update;
  if b.id is null or b.quality <> 'passed' or shown is distinct from b.updated_at then
    raise exception 'Block changed elsewhere' using errcode='PT409'; end if;
  select c.key into k from public.library_categories c where c.kind=b.kind and lower(c.name)=lower(label) order by c.key limit 1;
  k := coalesce(k,b.kind || ':custom-' || md5(lower(label)));
  insert into public.library_categories(key,kind,name) values(k,b.kind,label) on conflict do nothing;
  update public.library_blocks set category_key=k,category_locked=true,updated_at=clock_timestamp() where id=block;
  perform private.admin_log('block_fixed',null,'Block category',jsonb_build_object('block',block,'category',k));
end $$;
revoke all on function public.admin_move_library_block(uuid,text,timestamptz) from public,anon,service_role;
grant execute on function public.admin_move_library_block(uuid,text,timestamptz) to authenticated;

create table public.library_crawl_runs (
  id uuid primary key default gen_random_uuid(),
  requested_by uuid references public.profiles(id) on delete set null,
  status text not null default 'running' check(status in ('running','paused','completed')),
  worker_token uuid,
  lease_until timestamptz,
  error text check(length(error)<=80),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz
);
create unique index library_crawl_one_active on public.library_crawl_runs((true)) where status in ('running','paused');
create table public.library_crawl_sources (
  run_id uuid not null references public.library_crawl_runs(id) on delete cascade,
  message_id uuid not null references public.inbox_messages(id) on delete cascade,
  excluded boolean not null default false,
  primary key(run_id,message_id)
);
alter table public.library_crawl_runs enable row level security;
alter table public.library_crawl_sources enable row level security;
revoke all on public.library_crawl_runs,public.library_crawl_sources from public,anon,authenticated,service_role;
grant select on public.library_crawl_runs,public.library_crawl_sources to authenticated,service_role;
create policy operator_read on public.library_crawl_runs for select to authenticated using ((select private.is_operator()));
create policy operator_read on public.library_crawl_sources for select to authenticated using ((select private.is_operator()));

create function private.library_crawl_summary(run uuid) returns jsonb language sql stable security definer set search_path='' as $$
  with progress as (
    select s.message_id,
      s.excluded or not exists(select 1 from public.competitor_emails e where e.inbox_message_id=s.message_id and e.removed_at is null) as skipped,
      exists(select 1 from public.platform_jobs j where j.kind='design.blocks' and j.subject_key='inbox:'||s.message_id and j.status='succeeded') as done,
      exists(select 1 from public.inbox_messages m where m.id=s.message_id and m.assets_state='done' and m.marked_html_path is null)
      or exists(select 1 from public.inbox_blueprints p where p.inbox_message_id=s.message_id and p.version=1 and p.state='failed')
      or exists(select 1 from public.platform_jobs j where j.status='failed' and
        ((j.kind in ('inbox.assets','inbox.blueprint') and j.subject_key=s.message_id::text)
         or (j.kind='design.blocks' and j.subject_key='inbox:'||s.message_id))) as failed
    from public.library_crawl_sources s where s.run_id=run
  ) select jsonb_build_object('id',r.id,'status',r.status,'error',r.error,'updatedAt',r.updated_at,
    'total',(select count(*) from progress),'done',(select count(*) from progress where done and not skipped),
    'failed',(select count(*) from progress where failed and not done and not skipped),
    'skipped',(select count(*) from progress where skipped),
    'layouts',(select count(distinct b.id) from public.library_blocks b join public.library_block_sources s on s.block_id=b.id
      join public.library_crawl_sources c on c.message_id=s.inbox_message_id and c.run_id=run
      where b.tenant_id is null and b.quality='passed' and not c.excluded
        and not exists(select 1 from public.library_block_retired x where x.block_id=b.id)),
    'newLayouts',(select count(*) from public.library_blocks b where b.tenant_id is null and b.quality='passed' and b.created_at>=r.created_at))
    from public.library_crawl_runs r where r.id=run
$$;
revoke all on function private.library_crawl_summary(uuid) from public,anon,authenticated,service_role;

create function public.admin_library_crawl(command text default 'read') returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.library_crawl_runs; summary jsonb;
begin
  perform private.require_admin(command<>'read');
  if command not in ('read','start','pause','resume') or command is null then raise exception 'Invalid command' using errcode='23514'; end if;
  perform pg_advisory_xact_lock(hashtextextended('library-crawl',0));
  select * into r from public.library_crawl_runs order by created_at desc,id desc limit 1 for update;
  if command='start' and (r.id is null or r.status='completed') then
    insert into public.library_crawl_runs(requested_by) values(auth.uid()) returning * into r;
    insert into public.library_crawl_sources(run_id,message_id)
      select distinct r.id,m.id from public.inbox_messages m join public.competitor_emails e on e.inbox_message_id=m.id
      where e.removed_at is null and m.html_path is not null and m.raw_path is not null;
    -- A new explicit crawl retries exhausted deterministic work. Automatic
    -- continuation never resets attempts or replays completed extraction.
    delete from public.inbox_blueprints b using public.library_crawl_sources s
      where s.run_id=r.id and s.message_id=b.inbox_message_id and b.version=1 and b.state='failed';
    update public.platform_jobs j set status='queued',attempt=0,available_at=now(),finished_at=null,
      failure_class=null,last_error_code=null,result=null,lease_token=null,lease_expires_at=null,updated_at=now()
      where j.status='failed' and exists(select 1 from public.library_crawl_sources s where s.run_id=r.id and
        ((j.kind in ('inbox.assets','inbox.blueprint') and j.subject_key=s.message_id::text)
          or(j.kind='design.blocks' and j.subject_key='inbox:'||s.message_id)));
    perform private.admin_log('block_fixed',null,'Library crawl',jsonb_build_object('run',r.id));
  elsif command in ('start','resume') and r.status='paused' then
    update public.library_crawl_runs set status='running',error=null,updated_at=now() where id=r.id;
  elsif command='pause' and r.status='running' then
    update public.library_crawl_runs set status='paused',updated_at=now() where id=r.id;
  end if;
  summary := private.library_crawl_summary(r.id);
  return summary;
end $$;
revoke all on function public.admin_library_crawl(text) from public,anon,service_role;
grant execute on function public.admin_library_crawl(text) to authenticated;

-- A coordinator lease prevents parallel Chromium launches from polling tabs,
-- cron and retries. Each actual email stage also keeps its platform-job lease.
create function public.claim_library_crawl() returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.library_crawl_runs;
begin
  perform private.blocks_job_role();
  select * into r from public.library_crawl_runs where status='running' and (lease_until is null or lease_until<now())
    order by created_at for update skip locked limit 1;
  if r.id is null then return null; end if;
  update public.library_crawl_runs set worker_token=gen_random_uuid(),lease_until=now()+interval '4 minutes',error=null,updated_at=now()
    where id=r.id returning * into r;
  return jsonb_build_object('id',r.id,'token',r.worker_token);
end $$;

create function public.library_crawl_step(run uuid, worker uuid, allowed uuid[] default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.library_crawl_runs; summary jsonb; next_job record;
begin
  perform private.blocks_job_role();
  select * into r from public.library_crawl_runs where id=run for update;
  if r.status<>'running' or r.worker_token is distinct from worker or r.lease_until<now() then return null; end if;
  if allowed is not null then
    update public.library_crawl_sources s set excluded=not(s.message_id=any(allowed)) where s.run_id=run;
  end if;
  -- No screenshot dependency: marked, archived HTML and stored assets are
  -- sufficient for the same deterministic measurement used by Copy.
  insert into public.platform_jobs(kind,subject_key,idempotency_key)
    select 'inbox.assets',m.id::text,'inbox.assets:'||m.id from public.library_crawl_sources s join public.inbox_messages m on m.id=s.message_id
    where s.run_id=run and not s.excluded and m.marked_html_path is null
      and exists(select 1 from public.competitor_emails e where e.inbox_message_id=m.id and e.removed_at is null)
    on conflict do nothing;
  insert into public.platform_jobs(kind,subject_key,idempotency_key)
    select 'inbox.blueprint',m.id::text,'inbox.blueprint:'||m.id||':v1' from public.library_crawl_sources s join public.inbox_messages m on m.id=s.message_id
    where s.run_id=run and not s.excluded and m.marked_html_path is not null
      and not exists(select 1 from public.inbox_blueprints b where b.inbox_message_id=m.id and b.version=1)
      and exists(select 1 from public.competitor_emails e where e.inbox_message_id=m.id and e.removed_at is null)
    on conflict do nothing;
  insert into public.platform_jobs(kind,subject_key,idempotency_key)
    select 'design.blocks','inbox:'||s.message_id,'design.blocks:inbox:'||s.message_id||':v1'
    from public.library_crawl_sources s join public.inbox_blueprints b on b.inbox_message_id=s.message_id and b.version=1 and b.state='ready'
    where s.run_id=run and not s.excluded
      and exists(select 1 from public.competitor_emails e where e.inbox_message_id=s.message_id and e.removed_at is null)
    on conflict do nothing;
  summary := private.library_crawl_summary(run);
  if (summary->>'done')::int+(summary->>'failed')::int+(summary->>'skipped')::int >= (summary->>'total')::int then
    update public.library_crawl_runs set status='completed',finished_at=now(),updated_at=now(),worker_token=null,lease_until=null where id=run;
    return null;
  end if;
  select s.message_id,j.kind into next_job from public.library_crawl_sources s join public.platform_jobs j on
    ((j.kind in ('inbox.assets','inbox.blueprint') and j.subject_key=s.message_id::text)
     or(j.kind='design.blocks' and j.subject_key='inbox:'||s.message_id))
    where s.run_id=run and not s.excluded
      and exists(select 1 from public.competitor_emails e where e.inbox_message_id=s.message_id and e.removed_at is null)
      and ((j.status in ('queued','retry_wait') and j.available_at<=now()) or (j.status='leased' and j.lease_expires_at<now()))
    order by case j.kind when 'design.blocks' then 1 when 'inbox.blueprint' then 2 else 3 end,j.available_at,j.id limit 1;
  update public.library_crawl_runs set updated_at=now() where id=run;
  if next_job.message_id is null then return null; end if;
  return jsonb_build_object('message',next_job.message_id,'stage',next_job.kind);
end $$;

create function public.release_library_crawl(run uuid,worker uuid,failure text default null) returns void
language plpgsql security definer set search_path='' as $$
begin
  perform private.blocks_job_role();
  update public.library_crawl_runs set worker_token=null,lease_until=null,error=left(failure,80),updated_at=now()
    where id=run and worker_token=worker;
end $$;
revoke all on function public.claim_library_crawl(),public.library_crawl_step(uuid,uuid,uuid[]),public.release_library_crawl(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.claim_library_crawl(),public.library_crawl_step(uuid,uuid,uuid[]),public.release_library_crawl(uuid,uuid,text) to service_role;

create function public.admin_section_library(kind_filter text default null,state text default 'in_use',page integer default 1,
  category_filter text default null,search_text text default '') returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb; picked jsonb; total bigint; categories jsonb;
begin
  result := public.admin_library_blocks(kind_filter,state,page);
  if length(coalesce(search_text,''))>100 or length(coalesce(category_filter,''))>150 then raise exception 'Invalid filter' using errcode='23514'; end if;
  with shared as (
    select b.*,c.name as category_name,r.reason,r.retired_at,p.email as retired_by_email,
      case when b.quality='failed' then 'failed' when r.block_id is not null then 'retired' else 'in_use' end as st
    from public.library_blocks b left join public.library_categories c on c.key=b.category_key
    left join public.library_block_retired r on r.block_id=b.id left join auth.users p on p.id=r.retired_by where b.tenant_id is null
  ), filtered as (
    select * from shared b where st=state and (kind_filter is null or b.kind=kind_filter)
      and (category_filter is null or b.category_key=category_filter)
      and (coalesce(search_text,'')='' or position(lower(search_text) in lower(concat_ws(' ',b.kind,b.category_name,b.family,array_to_string(b.email_types,' '),array_to_string(b.industries,' '))))>0)
  ) select (select count(*) from filtered),coalesce((select jsonb_agg(jsonb_build_object(
    'id',x.id,'kind',x.kind,'family',x.family,'uses',x.uses,'brands',x.brands,'emailTypes',x.email_types,'industries',x.industries,
    'failure',x.failure,'retiredReason',x.reason,'retiredAt',x.retired_at,'retiredBy',x.retired_by_email,'createdAt',x.created_at,'updatedAt',x.updated_at,
    'categoryKey',x.category_key,'categoryName',x.category_name) order by x.brands desc,x.uses desc,x.id)
    from (select * from filtered order by brands desc,uses desc,id offset(page-1)*18 limit 18)x),'[]'::jsonb),
    coalesce((select jsonb_agg(jsonb_build_object('key',g.category_key,'name',g.category_name,'kind',g.kind,'count',g.n) order by g.kind,g.category_name)
      from (select category_key,category_name,kind,count(*) n from shared where st=state and category_key is not null group by category_key,category_name,kind)g),'[]'::jsonb)
    into total,picked,categories;
  return result || jsonb_build_object('total',total,'blocks',picked,'categories',categories);
end $$;
revoke all on function public.admin_section_library(text,text,integer,text,text) from public,anon,service_role;
grant execute on function public.admin_section_library(text,text,integer,text,text) to authenticated;

create function public.library_crawl_allowed_sources(run uuid,worker uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  perform private.blocks_job_role();
  if not exists(select 1 from public.library_crawl_runs r where r.id=run and r.worker_token=worker and r.lease_until>now() and r.status='running') then
    raise exception 'Stale crawl lease' using errcode='PT409'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('inbox_message_id',e.inbox_message_id,'external_id',e.external_id,'synthetic',e.synthetic))
    from public.competitor_emails e join public.library_crawl_sources s on s.message_id=e.inbox_message_id
    where s.run_id=run and e.removed_at is null),'[]'::jsonb);
end $$;
revoke all on function public.library_crawl_allowed_sources(uuid,uuid) from public,anon,authenticated;
grant execute on function public.library_crawl_allowed_sources(uuid,uuid) to service_role;
