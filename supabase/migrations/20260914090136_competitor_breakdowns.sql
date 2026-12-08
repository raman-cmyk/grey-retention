-- INS-BRK-001 (owner request, 7 Dec 2026): a breakdown of each followed
-- competitor's email strategy on Inspiration, one section per brand.
--
-- * One row per competitor brand (`competitor_captures`), shared by every
--   workspace that follows it: the brand's emails are the same for all, so
--   the breakdown is written once, not once per workspace.
-- * `breakdown` is the short written dissection (cadence, offers and
--   discount depth, recurring angles, design, what repeats, a take-away),
--   checked by the app before it is saved. `source` says who wrote it:
--   'ai' (the platform's metered AI) or 'facts' (code, from the emails'
--   stored facts, when no live AI is set up or the AI answer failed).
-- * `logo_url` is the brand's logo as found on its own home page (https
--   only), or null; `logo_checked_at` says when it was last looked for.
-- * Members read the rows of brands their workspace follows (the same
--   `capture_access` rule as the brand's emails); operators read all. Only
--   the scheduled run writes, through `save_competitor_breakdown` and
--   `clear_competitor_breakdown`.
-- * The number is chosen at merge time (D24).

create table public.competitor_breakdowns (
  capture_id uuid primary key references public.competitor_captures(id) on delete cascade,
  breakdown jsonb not null check (jsonb_typeof(breakdown) = 'object' and pg_column_size(breakdown) <= 16000),
  source text not null check (source in ('ai', 'facts')),
  emails_read integer not null check (emails_read between 0 and 1000),
  window_days integer not null check (window_days between 1 and 366),
  latest_email_at timestamptz,
  logo_url text check (logo_url is null or (logo_url ~ '^https://' and char_length(logo_url) <= 2000)),
  logo_checked_at timestamptz,
  written_at timestamptz not null default now()
);
create index competitor_breakdowns_written on public.competitor_breakdowns (written_at);

alter table public.competitor_breakdowns enable row level security;
create policy subscriber_read on public.competitor_breakdowns for select to authenticated
  using (private.capture_access(capture_id));
create policy operator_read on public.competitor_breakdowns for select to authenticated
  using (private.is_operator());
revoke all on public.competitor_breakdowns from public, anon, authenticated;
grant select on public.competitor_breakdowns to authenticated;
revoke insert, update, delete, truncate, references, trigger on public.competitor_breakdowns from service_role;
grant select on public.competitor_breakdowns to service_role;
do $$ begin
  if current_setting('server_version_num')::integer >= 170000 then
    execute 'revoke maintain on public.competitor_breakdowns from public, anon, authenticated, service_role';
  end if;
end $$;

-- Saves one brand's breakdown (the scheduled run only). A logo that was
-- not looked for this time (`logo_checked` false) keeps the stored one;
-- an empty `logo_url` is none.
create or replace function public.save_competitor_breakdown(
  capture uuid, breakdown jsonb, source text, emails_read integer, window_days integer,
  latest_email_at timestamptz, logo_url text, logo_checked boolean)
returns void language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
begin
  perform private.require_service();
  if not exists (select 1 from public.competitor_captures c where c.id = capture) then
    raise exception 'Unknown competitor brand' using errcode = '23503';
  end if;
  insert into public.competitor_breakdowns as b
      (capture_id, breakdown, source, emails_read, window_days, latest_email_at, logo_url, logo_checked_at, written_at)
    values (capture, breakdown, source, emails_read, window_days, latest_email_at,
      case when logo_checked then nullif(logo_url, '') end, case when logo_checked then now() end, now())
    on conflict (capture_id) do update set
      breakdown = excluded.breakdown,
      source = excluded.source,
      emails_read = excluded.emails_read,
      window_days = excluded.window_days,
      latest_email_at = excluded.latest_email_at,
      logo_url = case when logo_checked then excluded.logo_url else b.logo_url end,
      logo_checked_at = case when logo_checked then excluded.logo_checked_at else b.logo_checked_at end,
      written_at = now();
end $$;
revoke all on function public.save_competitor_breakdown(uuid, jsonb, text, integer, integer, timestamptz, text, boolean)
  from public, anon, authenticated;
grant execute on function public.save_competitor_breakdown(uuid, jsonb, text, integer, integer, timestamptz, text, boolean)
  to service_role;

-- Takes a brand's breakdown away once none of its emails is left to read
-- (all removed, or none in the window): the page never shows a breakdown
-- of emails it no longer has.
create or replace function public.clear_competitor_breakdown(capture uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_service();
  delete from public.competitor_breakdowns where capture_id = capture;
end $$;
revoke all on function public.clear_competitor_breakdown(uuid) from public, anon, authenticated;
grant execute on function public.clear_competitor_breakdown(uuid) to service_role;
