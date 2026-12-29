-- POP-SPLIT-001: the owner's own popup layout (photo beside a solid block, one
-- thing per page, the phone number on a page of its own).

-- The phone page comes after the email is saved, so its number joins the
-- sign-up this same visit just made: same popup, submission and email
-- address, within an hour, once. A number that was already sent to Klaviyo
-- without the phone goes back to 'received', so the retry job sends it if
-- the server stops here. `sent`: Klaviyo already has the email.
create function public.add_popup_signup_phone(public_id text, submission uuid, email_hash text, phone text,
  sms_consent_text text, origin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p public.brand_popups; s public.popup_signups;
begin
  perform private.require_service();
  select * into p from public.brand_popups b where b.public_id = add_popup_signup_phone.public_id;
  if not found or p.status <> 'published' then raise exception 'This popup is not live' using errcode = 'PT409'; end if;
  if not exists (select 1 from jsonb_array_elements_text(p.published_payload->'origins') o where o = origin) then
    raise exception 'Website not allowed' using errcode = '42501';
  end if;
  if not coalesce((p.published_payload->'sms'->>'enabled')::boolean, false) then
    raise exception 'SMS sign-up is not enabled' using errcode = '23514';
  end if;
  if phone is null or coalesce(btrim(sms_consent_text), '') = '' then
    raise exception 'SMS needs its own consent' using errcode = '23514';
  end if;
  select * into s from public.popup_signups x
  where x.popup_id = p.id and x.submission_id = submission and x.email_hash = add_popup_signup_phone.email_hash
    and x.phone is null and x.created_at > now() - interval '1 hour'
  for update;
  if not found then return jsonb_build_object('added', false, 'sent', false); end if;
  update public.popup_signups x set phone = add_popup_signup_phone.phone, sms_consent = true,
    sms_consent_text = add_popup_signup_phone.sms_consent_text,
    state = case when x.state = 'requested' then 'received' else x.state end, updated_at = now()
  where x.id = s.id;
  return jsonb_build_object('added', true, 'sent', s.state = 'requested');
end $$;
revoke all on function public.add_popup_signup_phone(text, uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.add_popup_signup_phone(text, uuid, text, text, text, text) to service_role;

-- Three styles in that layout, published. `compiled` is the compiler's output
-- for this exact source and mapping (features/popups/seed.test.ts keeps them
-- equal). The library shows the newest first, in this order.
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0101', 'pick-a-card', 'Pick a card',
  'One tap turns a card over and shows the reward. Then the email, the phone number and a welcome, one per page.',
  'Game', array['game', 'cards', 'welcome offer', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0101', 1, $seed$<div class="pk-grid">
  <div class="pk-card">
    <a href="#pk-1"></a>
    <div class="pk-in" id="pk-1">
      <span class="pk-back">?</span>
      <span class="pk-front"><b class="pk-value">10%</b> <span class="pk-off">Off</span></span>
    </div>
  </div>
  <div class="pk-card">
    <a href="#pk-2"></a>
    <div class="pk-in" id="pk-2">
      <span class="pk-back">?</span>
      <span class="pk-front"><b class="pk-value">10%</b> <span class="pk-off">Off</span></span>
    </div>
  </div>
  <div class="pk-card">
    <a href="#pk-3"></a>
    <div class="pk-in" id="pk-3">
      <span class="pk-back">?</span>
      <span class="pk-front"><b class="pk-value">10%</b> <span class="pk-off">Off</span></span>
    </div>
  </div>
  <div class="pk-card">
    <a href="#pk-4"></a>
    <div class="pk-in" id="pk-4">
      <span class="pk-back">?</span>
      <span class="pk-front"><b class="pk-value">10%</b> <span class="pk-off">Off</span></span>
    </div>
  </div>
  <div class="pk-card">
    <a href="#pk-5"></a>
    <div class="pk-in" id="pk-5">
      <span class="pk-back">?</span>
      <span class="pk-front"><b class="pk-value">10%</b> <span class="pk-off">Off</span></span>
    </div>
  </div>
  <div class="pk-card">
    <a href="#pk-6"></a>
    <div class="pk-in" id="pk-6">
      <span class="pk-back">?</span>
      <span class="pk-front"><b class="pk-value">10%</b> <span class="pk-off">Off</span></span>
    </div>
  </div>
</div>$seed$, $seed$.pk-grid { display: grid; grid-template-columns: repeat(3, 78px); gap: 10px; justify-content: center; }
.pk-card { position: relative; height: 92px; perspective: 600px; }
.pk-card a { position: absolute; inset: 0; z-index: 1; }
.pk-in { position: absolute; inset: 0; transform-style: preserve-3d; transition: transform .6s cubic-bezier(.2,.7,.2,1); }
.pk-back, .pk-front { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; border-radius: 9px; border: 1.5px solid #dd1d1d; backface-visibility: hidden; text-align: center; }
.pk-back { font-size: 34px; font-weight: 800; color: #dd1d1d; box-shadow: inset 0 0 20px rgba(221,29,29,.18); }
.pk-front { transform: rotateY(180deg); background: #dd1d1d; color: #ffffff; font-size: 15px; font-weight: 700; line-height: 1.1; padding: 6px; }
.pk-value { font-size: 22px; font-weight: 800; }
.pk-in:target { transform: rotateY(180deg); }$seed$,
  $seed${"colors":[{"literal":"#dd1d1d","slot":"primary"},{"literal":"#ffffff","slot":"onPrimary"}],"texts":[{"className":"pk-value","slot":"offerValue"},{"className":"pk-off","slot":"offerSuffix"}],"nextClass":null,"layout":"split","copy":{"heading":"Try your luck","body":"Flip a card below and see what you get"}}$seed$::jsonb, $seed${"html":"<div class=\"pk-grid\">\n  <div class=\"pk-card\" data-gros-card=\"0\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pk-1\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pk-in\" id=\"t-pk-1\">\n      <span class=\"pk-back\">?</span>\n      <span class=\"pk-front\"><b class=\"pk-value\">{{gros:offerValue}}</b> <span class=\"pk-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pk-card\" data-gros-card=\"1\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pk-2\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pk-in\" id=\"t-pk-2\">\n      <span class=\"pk-back\">?</span>\n      <span class=\"pk-front\"><b class=\"pk-value\">{{gros:offerValue}}</b> <span class=\"pk-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pk-card\" data-gros-card=\"2\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pk-3\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pk-in\" id=\"t-pk-3\">\n      <span class=\"pk-back\">?</span>\n      <span class=\"pk-front\"><b class=\"pk-value\">{{gros:offerValue}}</b> <span class=\"pk-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pk-card\" data-gros-card=\"3\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pk-4\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pk-in\" id=\"t-pk-4\">\n      <span class=\"pk-back\">?</span>\n      <span class=\"pk-front\"><b class=\"pk-value\">{{gros:offerValue}}</b> <span class=\"pk-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pk-card\" data-gros-card=\"4\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pk-5\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pk-in\" id=\"t-pk-5\">\n      <span class=\"pk-back\">?</span>\n      <span class=\"pk-front\"><b class=\"pk-value\">{{gros:offerValue}}</b> <span class=\"pk-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n  <div class=\"pk-card\" data-gros-card=\"5\">\n    <a data-gros-step=\"0\" data-gros-to=\"t-pk-6\" aria-hidden=\"true\" tabindex=\"-1\"></a>\n    <div class=\"pk-in\" id=\"t-pk-6\">\n      <span class=\"pk-back\">?</span>\n      <span class=\"pk-front\"><b class=\"pk-value\">{{gros:offerValue}}</b> <span class=\"pk-off\">{{gros:offerSuffix}}</span></span>\n    </div>\n  </div>\n</div>","css":".gros-root .pk-grid { display: grid; grid-template-columns: repeat(3, 78px); gap: 10px; justify-content: center }\n.gros-root .pk-card { position: relative; height: 92px; perspective: 600px }\n.gros-root .pk-card a { position: absolute; inset: 0; z-index: 1 }\n.gros-root .pk-in { position: absolute; inset: 0; transform-style: preserve-3d; transition: transform .6s cubic-bezier(.2,.7,.2,1) }\n.gros-root .pk-back, .gros-root .pk-front { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; border-radius: 9px; border: 1.5px solid var(--gp-primary, #dd1d1d); backface-visibility: hidden; text-align: center }\n.gros-root .pk-back { font-size: 34px; font-weight: 800; color: var(--gp-primary, #dd1d1d); box-shadow: inset 0 0 20px color-mix(in srgb, var(--gp-primary) 18%, transparent) }\n.gros-root .pk-front { transform: rotateY(180deg); background: var(--gp-primary, #dd1d1d); color: var(--gp-on-primary, #ffffff); font-size: 15px; font-weight: 700; line-height: 1.1; padding: 6px }\n.gros-root .pk-value { font-size: 22px; font-weight: 800 }\n.gros-root .pk-in.gros-on { transform: rotateY(180deg) }","interaction":{"kind":"reveal","picks":1,"cards":6,"nextClass":null},"boundSlots":["offerValue","offerSuffix"],"layout":"split","copy":{"heading":"Try your luck","body":"Flip a card below and see what you get"},"detected":{"colors":[{"literal":"#dd1d1d","count":4},{"literal":"#ffffff","count":1}],"classes":["pk-back","pk-card","pk-front","pk-grid","pk-in","pk-value","pk-off"]}}$seed$::jsonb, 1, $seed$[{"severity":"note","message":"Hash links became the reviewed card runtime: 6 cards, 1 picks. Links no longer change the page address."}]$seed$::jsonb,
  'The owner''s own layout');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published',
  updated_at = now() - interval '0 seconds'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0101';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0102', 'quick-quiz', 'Quick quiz',
  'One question at a time, then the reward. Every answer goes to Klaviyo with the sign-up.',
  'Questions', array['questions', 'quiz', 'first-party data', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0102', 1, $seed$<div class="sp-none" aria-hidden="true"></div>$seed$, $seed$.sp-none { display: none; }$seed$,
  $seed${"colors":[],"texts":[],"nextClass":null,"layout":"split","copy":{"heading":"Quick question","body":"Answer and we send you the right things"}}$seed$::jsonb, $seed${"html":"<div class=\"sp-none\" aria-hidden=\"true\"></div>","css":".gros-root .sp-none { display: none }","interaction":{"kind":"none"},"boundSlots":[],"layout":"split","copy":{"heading":"Quick question","body":"Answer and we send you the right things"},"detected":{"colors":[],"classes":["sp-none"]}}$seed$::jsonb, 1, $seed$[]$seed$::jsonb,
  'The owner''s own layout');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published',
  updated_at = now() - interval '1 seconds'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0102';
insert into public.popup_templates(id, slug, title, description, category, tags, status, latest_version, published_version)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0103', 'welcome-offer', 'Welcome offer',
  'The offer, big and simple, beside your photo. One button to claim it.',
  'Sign-up', array['welcome offer', 'photo'], 'draft', 0, null);
insert into public.popup_template_versions(template_id, version, source_html, source_css, schema, compiled, compiler_version, issues, note)
values ('c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0103', 1, $seed$<div class="sp-none" aria-hidden="true"></div>$seed$, $seed$.sp-none { display: none; }$seed$,
  $seed${"colors":[],"texts":[],"nextClass":null,"layout":"split","copy":{"heading":"Welcome","body":"A thank you for stopping by"}}$seed$::jsonb, $seed${"html":"<div class=\"sp-none\" aria-hidden=\"true\"></div>","css":".gros-root .sp-none { display: none }","interaction":{"kind":"none"},"boundSlots":[],"layout":"split","copy":{"heading":"Welcome","body":"A thank you for stopping by"},"detected":{"colors":[],"classes":["sp-none"]}}$seed$::jsonb, 1, $seed$[]$seed$::jsonb,
  'The owner''s own layout');
update public.popup_templates set latest_version = 1, published_version = 1, status = 'published',
  updated_at = now() - interval '2 seconds'
where id = 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0103';
