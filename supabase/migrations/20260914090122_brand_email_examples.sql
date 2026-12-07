-- BDI-002 (brand data intake, part 2; PROJECT_TODOS 7 Dec 2026): example
-- emails. The owner marks emails his store already sent (read from the
-- stored Klaviyo history, `klaviyo_history.snapshot->'sent'`) as one he
-- likes ("write like this") or one he never wants again, with the reason
-- in his own words. The writers read them (`features/brand-data/examples`):
-- the liked subjects and reasons as examples, the "never" reasons as
-- don'ts. Colors and fonts alone do not stop copy from sounding generic.
--
-- * One row per email per workspace: marking it again changes the verdict
--   and the reason. The subject is copied from the stored history by the
--   command, never taken from the browser. A "never" needs a reason (3+
--   characters); a "like" may have one. At most 60 a workspace.
-- * Members read their own workspace's; the owner and admins mark and
--   remove them through the two commands (tenant first); staff only read.
--   No direct writes.
-- * `source` is 'klaviyo' only for now; GROS's own drafts can join later
--   without a new table.
-- * The number is chosen at merge time (D24).

create table public.brand_email_examples (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  source text not null check (source in ('klaviyo')),
  -- The Klaviyo message id, as the history keeps it.
  ref text not null check (ref ~ '^[A-Za-z0-9]{1,64}$'),
  subject text check (subject is null or char_length(subject) between 1 and 300),
  sent_at timestamptz,
  verdict text not null check (verdict in ('like', 'never')),
  reason text not null default '' check (char_length(reason) <= 500),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, source, ref),
  check (verdict = 'like' or char_length(btrim(reason)) >= 3)
);
create index brand_email_examples_tenant on public.brand_email_examples (tenant_id, verdict, updated_at desc);

alter table public.brand_email_examples enable row level security;
create policy member_read on public.brand_email_examples for select to authenticated
  using (private.is_active_member(tenant_id));
revoke all on public.brand_email_examples from public, anon, authenticated;
grant select on public.brand_email_examples to authenticated;
revoke insert, update, delete, truncate, references, trigger on public.brand_email_examples from service_role;
do $$ begin
  if current_setting('server_version_num')::integer >= 170000 then
    execute 'revoke maintain on public.brand_email_examples from public, anon, authenticated, service_role';
  end if;
end $$;

-- Marks one sent email (owner or admin; the workspace is locked first, as
-- `private.require_offer_editor` does for the owner's other limits). The
-- email must be in the workspace's stored history; its subject and send
-- time come from there. Returns the example's id.
create or replace function public.mark_email_example(t uuid, message_id text, verdict text, reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  e jsonb; rid uuid; why text := btrim(regexp_replace(coalesce(reason, ''), '\s+', ' ', 'g'));
begin
  perform private.require_offer_editor(t);
  if message_id is null or message_id !~ '^[A-Za-z0-9]{1,64}$' then
    raise exception 'Unknown email' using errcode = '23514', hint = 'unknown_email';
  end if;
  if verdict is null or verdict not in ('like', 'never') then
    raise exception 'Invalid verdict' using errcode = '23514', hint = 'invalid_verdict';
  end if;
  if char_length(why) > 500 then
    raise exception 'Reason too long' using errcode = '23514', hint = 'reason_too_long';
  end if;
  if verdict = 'never' and char_length(why) < 3 then
    raise exception 'Say why' using errcode = '23514', hint = 'reason_needed';
  end if;
  select s into e
    from public.klaviyo_history h, jsonb_array_elements(coalesce(h.snapshot->'sent', '[]'::jsonb)) s
    where h.tenant_id = t and jsonb_typeof(s) = 'object' and s->>'id' = message_id
    limit 1;
  if e is null then
    raise exception 'Unknown email' using errcode = '23514', hint = 'unknown_email';
  end if;
  if not exists (select 1 from public.brand_email_examples x where x.tenant_id = t and x.source = 'klaviyo' and x.ref = message_id)
    and (select count(*) from public.brand_email_examples x where x.tenant_id = t) >= 60 then
    raise exception 'Too many examples' using errcode = 'PT409', hint = 'too_many_examples';
  end if;
  insert into public.brand_email_examples as x (tenant_id, source, ref, subject, sent_at, verdict, reason, created_by)
    values (
      t, 'klaviyo', message_id,
      nullif(left(btrim(coalesce(e->>'subject', '')), 300), ''),
      private.safe_time(e->>'sentAt'),
      verdict, why, auth.uid())
    on conflict (tenant_id, source, ref) do update
      set verdict = excluded.verdict, reason = excluded.reason, subject = excluded.subject,
          sent_at = excluded.sent_at, updated_at = now()
    returning x.id into rid;
  return rid;
end $$;

-- Removes one example (an unknown or already removed id is refused).
create or replace function public.remove_email_example(example_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare t uuid;
begin
  select x.tenant_id into t from public.brand_email_examples x where x.id = example_id;
  if t is null then raise exception 'Access denied' using errcode = '42501'; end if;
  perform private.require_offer_editor(t);
  -- Another remove may have won while this one waited for the lock.
  delete from public.brand_email_examples x where x.id = example_id and x.tenant_id = t;
  if not found then raise exception 'Access denied' using errcode = '42501'; end if;
end $$;

revoke all on function public.mark_email_example(uuid, text, text, text), public.remove_email_example(uuid)
  from public, anon, service_role;
grant execute on function public.mark_email_example(uuid, text, text, text), public.remove_email_example(uuid)
  to authenticated;
