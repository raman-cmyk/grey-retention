-- POP-001 (first-party data): a popup can ask up to four one-tap questions
-- before the sign-up. The answers are kept with the sign-up (and sent to
-- Klaviyo as profile properties by the server), and the owner sees counts
-- per answer. Also seeds the "Ask first" style, a plain layout meant for
-- question popups (it starts with GROS's suggested questions).

alter table public.popup_signups add column answers jsonb not null default '[]'::jsonb
  check (jsonb_typeof(answers) = 'array' and jsonb_array_length(answers) <= 4);

-- The storefront command gains the answers (the server keeps only answers
-- to the popup's own questions, each with one of that question's options).
drop function public.record_popup_signup(text, uuid, text, text, text, boolean, text, text, text, text);
create function public.record_popup_signup(public_id text, submission uuid, email text, email_hash text, phone text,
  sms_consent boolean, consent_text text, sms_consent_text text, origin text, ip_hash text, answers jsonb default '[]'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare p public.brand_popups; s public.popup_signups; recent integer; kept jsonb;
begin
  perform private.require_service();
  select * into p from public.brand_popups b where b.public_id = record_popup_signup.public_id;
  if not found or p.status <> 'published' then raise exception 'This popup is not live' using errcode = 'PT409'; end if;
  if not exists (select 1 from jsonb_array_elements_text(p.published_payload->'origins') o where o = origin) then
    raise exception 'Website not allowed' using errcode = '42501';
  end if;
  select * into s from public.popup_signups x where x.popup_id = p.id and x.submission_id = submission;
  if found then return jsonb_build_object('id', s.id, 'new', false, 'state', s.state, 'listId', s.list_id); end if;
  select * into s from public.popup_signups x where x.popup_id = p.id and x.email_hash = record_popup_signup.email_hash;
  if found then return jsonb_build_object('id', s.id, 'new', false, 'state', s.state, 'listId', s.list_id); end if;
  select count(*) into recent from public.popup_signups x
  where x.popup_id = p.id and x.ip_hash = record_popup_signup.ip_hash and x.created_at > now() - interval '10 minutes';
  if recent >= 5 then raise exception 'Too many sign-ups from this connection; try again later' using errcode = 'PT429'; end if;
  if phone is not null and not coalesce(sms_consent, false) then raise exception 'SMS needs its own consent' using errcode = '23514'; end if;
  if phone is not null and not coalesce((p.published_payload->'sms'->>'enabled')::boolean, false) then
    raise exception 'SMS sign-up is not enabled' using errcode = '23514';
  end if;
  -- Only answers to the questions this popup publishes, with one of their options, once each.
  select coalesce(jsonb_agg(jsonb_build_object('question', q->>'text', 'answer', a->>'answer')), '[]'::jsonb) into kept
  from jsonb_array_elements(coalesce(p.published_payload->'questions', '[]'::jsonb)) q
  join lateral (
    select x as a from jsonb_array_elements(case when jsonb_typeof(record_popup_signup.answers) = 'array' then record_popup_signup.answers else '[]'::jsonb end) x
    where x->>'question' = q->>'text' and (q->'options') ? (x->>'answer') limit 1
  ) chosen on true;
  insert into public.popup_signups(tenant_id, popup_id, submission_id, email, email_hash, phone, email_consent, sms_consent,
    consent_text, sms_consent_text, origin, ip_hash, revision, list_id, answers)
  values (p.tenant_id, p.id, submission, lower(btrim(email)), record_popup_signup.email_hash, phone, true,
    coalesce(record_popup_signup.sms_consent, false) and phone is not null, consent_text,
    case when phone is null then null else sms_consent_text end, origin, record_popup_signup.ip_hash,
    p.published_revision, p.published_payload->'list'->>'id', kept)
  returning * into s;
  insert into public.popup_events(tenant_id, popup_id, kind, dedupe_key, origin, revision)
  values (p.tenant_id, p.id, 'submit', 'signup:' || s.id::text, origin, p.published_revision) on conflict do nothing;
  return jsonb_build_object('id', s.id, 'new', true, 'state', s.state, 'listId', s.list_id, 'answers', kept);
end $$;
revoke all on function public.record_popup_signup(text, uuid, text, text, text, boolean, text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.record_popup_signup(text, uuid, text, text, text, boolean, text, text, text, text, jsonb) to service_role;

-- What visitors answered, per question and answer, for one popup of the member's workspace.
create function public.brand_popup_answers(t uuid, popup uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_active_member(t) then raise exception 'Access denied' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('question', q.question, 'answers', q.answers) order by q.pos, q.question)
    from (
      select c.question, min(c.pos) as pos,
        jsonb_agg(jsonb_build_object('answer', c.answer, 'count', c.n) order by c.n desc, c.answer) as answers
      from (
        -- Answers are stored in the popup's question order, so the first
        -- position an answer was seen at orders the questions.
        select a.value->>'question' as question, a.value->>'answer' as answer, count(*) as n, min(a.pos) as pos
        from public.popup_signups s, jsonb_array_elements(s.answers) with ordinality a(value, pos)
        where s.tenant_id = t and s.popup_id = brand_popup_answers.popup
        group by 1, 2
      ) c
      group by c.question
    ) q
  ), '[]'::jsonb);
end $$;
revoke all on function public.brand_popup_answers(uuid, uuid) from public, anon;
grant execute on function public.brand_popup_answers(uuid, uuid) to authenticated;

-- The "Ask first" style: published, so brand owners can pick it at once.
-- `compiled` is the compiler's output for this exact source and mapping
-- (features/popups/seed.test.ts keeps them equal).
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('3f6d1a2b-7c8e-4d05-9b1a-2e4f6a8c0d13', 'ask-first', 'Ask first',
  'Two to four one-tap questions before the sign-up. Each answer is saved with the sign-up and sent to Klaviyo as a profile property, so segments and flows can use it the same day.',
  'Questions', array['questions', 'first-party data', 'welcome offer'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('3f6d1a2b-7c8e-4d05-9b1a-2e4f6a8c0d13', 1, $seed$<div class="af-band" aria-hidden="true">
  <span class="af-dot"></span><span class="af-dot"></span><span class="af-dot"></span>
</div>$seed$, $seed$.af-band { display: flex; justify-content: center; gap: 8px; margin: 4px 0 14px; }
.af-dot { width: 10px; height: 10px; border-radius: 50%; background: #0b7a3b; opacity: .35; }
.af-dot:nth-child(2) { opacity: .65; }
.af-dot:nth-child(3) { opacity: 1; }$seed$,
  $seed${"colors":[{"literal":"#0b7a3b","slot":"primary"}],"texts":[],"nextClass":null}$seed$::jsonb, $seed${"html":"<div class=\"af-band\" aria-hidden=\"true\">\n  <span class=\"af-dot\"></span><span class=\"af-dot\"></span><span class=\"af-dot\"></span>\n</div>","css":".gros-root .af-band { display: flex; justify-content: center; gap: 8px; margin: 4px 0 14px }\n.gros-root .af-dot { width: 10px; height: 10px; border-radius: 50%; background: var(--gp-primary, #0b7a3b); opacity: .35 }\n.gros-root .af-dot:nth-child(2) { opacity: .65 }\n.gros-root .af-dot:nth-child(3) { opacity: 1 }","interaction":{"kind":"none"},"boundSlots":[],"detected":{"colors":[{"literal":"#0b7a3b","count":1}],"classes":["af-band","af-dot"]}}$seed$::jsonb, 1, $seed$[]$seed$::jsonb,
  'GROS''s first-party data style');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published'
where id = '3f6d1a2b-7c8e-4d05-9b1a-2e4f6a8c0d13';
