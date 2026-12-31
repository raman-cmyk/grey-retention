/**
 * POP-001: the storefront embed. A store adds one tag to its website:
 *
 *   <script async src="https://<gros>/api/popups/v1/embed"
 *     data-gros-store="gs_…"></script>
 *
 * POP-AUTO-102: one line per store (`data-gros-store`): the store's live
 * popup is read for that store, so going live with another popup needs no
 * change on the website. A tag naming one popup (`data-gros-popup="gp_…"`)
 * keeps working.
 *
 * This loader (plain ES2017, served as is) reads the published popup from
 * GROS, applies the display rules (delay, pages, devices and how long it
 * stays closed after a dismissal or a sign-up), and shows the popup in a
 * sandboxed frame (`allow-scripts`, never same-origin) laid over the page.
 * It passes the visitor's sign-up to GROS's server; it never holds a
 * Klaviyo key. Built-in rules (POP-AUTO-102): never on cart, checkout or
 * account pages; never for a visitor who signed up (GROS's own first-party
 * cookie) or whom Klaviyo already knows from an email (Klaviyo's own
 * first-party cookie or its email-click link); in automatic display, a
 * desktop visitor sees it when leaving the page or after a short delay, a
 * phone visitor after a gentle delay. One instance per store or popup.
 * POP-AUTO-103: while GROS tests one change, each visitor stays in one arm
 * and their view and sign-up are counted in it.
 * POP-OFFER-TEST-001: a test of two offers (`fresh`) takes only visitors who
 * have not seen this popup's offer before.
 * POP-OFFER-202: some shoppers can get another offer than a new visitor:
 * signed in to their customer account, a big cart, or (on a computer)
 * closing the page with an empty cart. The embed looks at Shopify's own
 * page data and cart, asks GROS for that group's popup, and keeps it: once
 * a shopper saw an offer, closing the popup never earns another one.
 * POP-VISIT-301: a visitor who came back after an earlier visit, a customer
 * and someone leaving can be greeted in their own words (`words`), with the
 * same offer. That never changes when the popup opens. "Came back" is one
 * date GROS keeps in the store's own browser storage.
 * POP-VISIT-302: the owner can leave some visitors out (`hideFrom`).
 */
export const popupLoader = `(function () {
  'use strict';
  var script = document.currentScript;
  if (!script) return;
  var store = script.getAttribute('data-gros-store') || '';
  var id = script.getAttribute('data-gros-popup') || '';
  if (store) {
    if (!/^gs_[a-f0-9]{32}$/.test(store)) { console.warn('GROS popup: the data-gros-store id is wrong'); return; }
  } else if (!/^gp_[a-f0-9]{32}$/.test(id)) { console.warn('GROS popup: the data-gros-popup id is missing or wrong'); return; }
  var flag = '__grosPopup_' + (store || id);
  if (window[flag]) return;
  window[flag] = true;
  var base = new URL(script.src).origin;
  var configUrl = store ? base + '/api/popups/v1/store/' + store + '/config' : base + '/api/popups/v1/' + id + '/config';
  var api = '', key = '';
  function use(popupId) { id = popupId; api = base + '/api/popups/v1/' + popupId; key = 'gros-popup:' + popupId; }
  if (!store) use(id);
  function read(s) { try { return JSON.parse(s.getItem(key) || '{}') || {}; } catch (e) { return {}; } }
  function write(s, value) { try { s.setItem(key, JSON.stringify(value)); } catch (e) {} }
  var day = 86400000;
  var visitor = '';
  function visitorId() {
    if (visitor) return visitor;
    var v = read(localStorage);
    if (!v.visitor) { v.visitor = rand(); write(localStorage, v); }
    visitor = v.visitor;
    return visitor;
  }
  function rand() {
    var a = new Uint8Array(16); crypto.getRandomValues(a);
    return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
  function uuid() {
    if (crypto.randomUUID) return crypto.randomUUID();
    var h = rand(); return h.slice(0, 8) + '-' + h.slice(8, 12) + '-4' + h.slice(13, 16) + '-a' + h.slice(17, 20) + '-' + h.slice(20, 32);
  }
  function cookie(name) {
    var parts = ('; ' + document.cookie).split('; ' + name + '=');
    return parts.length > 1 ? parts.pop().split(';')[0] : '';
  }
  // A visitor who signed up here (GROS's own cookie), or whom Klaviyo knows
  // from an email (its first-party cookie, or its email-click link).
  function knownSubscriber() {
    if (cookie('gros_subscribed') === '1') return true;
    try { if (new URLSearchParams(location.search).get('_kx')) return true; } catch (e) {}
    var kla = cookie('__kla_id');
    if (!kla) return false;
    try {
      var who = JSON.parse(atob(decodeURIComponent(kla)));
      return !!(who && (who.$exchange_id || who.$email));
    } catch (e) { return false; }
  }
  function glob(p) { return new RegExp('^' + p.replace(/[.+?^\${}()|[\\]\\\\]/g, '\\\\$&').replace(/\\*/g, '.*') + '$'); }
  // Never on the cart, checkout or account pages, whatever the rules say.
  function neverHere(path) { return /^\\/(cart|checkout|checkouts|account|orders)(\\/|$)/i.test(path) || /\\/checkouts?\\//i.test(path); }
  function pageAllowed(rules) {
    var path = location.pathname;
    if (neverHere(path)) return false;
    if (rules.exclude && rules.exclude.some(function (p) { return glob(p).test(path); })) return false;
    if (rules.include && rules.include.length) return rules.include.some(function (p) { return glob(p).test(path); });
    return true;
  }
  var mobile = window.matchMedia('(max-width: 767px)').matches;
  function deviceAllowed(rules) {
    return rules.devices === 'all' || (rules.devices === 'mobile') === mobile;
  }
  var teaserClosed = false, autoTimer = 0;
  var cfg = null, frame = null, teaser = null, lastFocus = null, overflow = '', submission = uuid(), viewed = false, readyTimer = 0;
  // POP-AUTO-103: a running test. Each visitor stays in one arm (a: the live
  // popup, b: the one change GROS is trying), kept with the popup's state.
  var test = '', arm = '';
  function joinTest(c) {
    var t = c.test;
    if (!t || typeof t.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(t.id) || !t.b || typeof t.b.document !== 'string') return;
    var state = read(localStorage);
    var kept = state.test && state.test.id === t.id ? state.test.arm : '';
    // Two offers against each other: only for who has not seen this popup's
    // offer yet, so closing it never brings another one.
    if (t.fresh && !kept && (state.seenAt || state.dismissedAt || state.submittedAt || read(sessionStorage).shown)) return;
    arm = kept === 'a' || kept === 'b' ? kept : (crypto.getRandomValues(new Uint8Array(1))[0] < 128 ? 'a' : 'b');
    state.test = { id: t.id, arm: arm, exposed: !!(kept && state.test.exposed) }; write(localStorage, state);
    test = t.id;
    if (arm === 'b') { c.document = t.b.document; if (t.b.display) c.display = t.b.display; if (t.b.teaser) c.teaser = t.b.teaser; }
  }
  function withTest(body) { if (test) { body.test = test; body.arm = arm; body.visitor = visitorId(); } return body; }
  // The visitor counts in the arm once they may see the popup on this page,
  // whatever timing or teaser then decide (once per visitor and test).
  function exposed() {
    if (!test) return;
    var who = visitorId();
    var state = read(localStorage);
    if (state.test && state.test.exposed) return;
    post('/events', { kind: 'exposure', visitor: who, test: test, arm: arm }).catch(function () {});
    if (state.test) { state.test.exposed = true; write(localStorage, state); }
  }
  // Came back: an earlier visit, not another page of this one.
  var cameBack = false;
  function visits() {
    var k = 'gros-visit';
    try {
      var last = Number(localStorage.getItem(k)) || 0, now = Date.now(), here = sessionStorage.getItem(k);
      // Kept fresh, so a new tab in the same visit is not coming back.
      localStorage.setItem(k, String(now));
      cameBack = here ? here === 'back' : last > 0 && now - last > 1800000;
      sessionStorage.setItem(k, cameBack ? 'back' : 'new');
    } catch (e) {}
  }
  // POP-OFFER-202: which offer this shopper gets. '' is a new visitor.
  var group = '', base0 = null;
  function customer() {
    try {
      if (window.__st && window.__st.cid) return true;
      var a = window.ShopifyAnalytics;
      return !!(a && a.meta && a.meta.page && a.meta.page.customerId);
    } catch (e) { return false; }
  }
  // Who this is now; someone the owner left out sees no popup and no teaser.
  function sees() {
    var who = customer() ? 'bought' : cameBack ? 'returning' : 'new';
    return (cfg.display.hideFrom || []).indexOf(who) < 0;
  }
  function within(ms, work) {
    return Promise.race([work, new Promise(function (r) { setTimeout(function () { r(null); }, ms); })]).catch(function () { return null; });
  }
  // The cart in the store's own currency; null when the store has none to read.
  function cartNow() {
    return within(1000, fetch('/cart.js', { credentials: 'same-origin', headers: { accept: 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (c) {
        if (!c || typeof c.total_price !== 'number' || typeof c.item_count !== 'number') return null;
        var rate = Number(window.Shopify && window.Shopify.currency && window.Shopify.currency.rate) || 1;
        return { total: c.total_price / 100 / rate, items: c.item_count };
      }));
  }
  // A group with an offer of its own; one that only differs in words has none.
  function offers(name) { var g = cfg.groups[name]; return !!g && !g.words; }
  function fits(leaving) {
    var g = cfg.groups, seen = read(localStorage), kept = seen.group;
    // Words fit the moment, and never stand before an offer.
    var known = customer();
    var words = known ? (g.bought && g.bought.words ? 'bought' : '') : leaving && g.leaving && g.leaving.words ? 'leaving' : g.returning && cameBack ? 'returning' : '';
    // Kept until the popup may show again; then a shopper can fit another group.
    if (typeof kept === 'string' && Date.now() - (seen.groupAt || 0) < Math.max(1, cfg.display.dismissDays || 1) * day) return Promise.resolve(offers(kept) ? kept : words);
    if (offers('bought') && known) return Promise.resolve('bought');
    if (!g.big_cart && !(leaving && offers('leaving'))) return Promise.resolve(words);
    return cartNow().then(function (cart) {
      if (g.big_cart && cart && cart.items > 0 && cart.total >= Number(g.big_cart.over)) return 'big_cart';
      return leaving && offers('leaving') && !(cart && cart.items > 0) ? 'leaving' : words;
    });
  }
  function wear(name, c) {
    group = name; cfg.document = c.document; cfg.teaser = c.teaser;
    if (teaser) { var on = teaser.style.display !== 'none'; teaser.remove(); teaser = null; if (on) showTeaser(phaseNow); }
  }
  // Puts this shopper's offer in the popup, then goes on. Whatever cannot be
  // read or loaded in time leaves the new visitor's popup.
  function dressed(leaving, then) {
    if (!cfg.groups || frame) return then();
    if (!base0) base0 = { document: cfg.document, teaser: cfg.teaser };
    fits(leaving).then(function (name) {
      if (name === group) return;
      if (!name) return wear('', base0);
      return within(2500, fetch(api + '/config?group=' + name + (arm === 'b' ? '&arm=b' : ''), { mode: 'cors', credentials: 'omit' })
        .then(function (r) { return r.ok ? r.json() : null; }))
        .then(function (c) { if (c && typeof c.document === 'string') wear(name, c); });
    }).catch(function () {}).then(then);
  }
  function post(path, body) {
    return fetch(api + path, { method: 'POST', mode: 'cors', credentials: 'omit', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  }
  function toFrame(m) { m.gros = 'popup'; m.v = 1; if (frame && frame.contentWindow) frame.contentWindow.postMessage(m, '*'); }
  function sawOffer() { var seen = read(localStorage); seen.seenAt = Date.now(); write(localStorage, seen); }
  function open() {
    if (cfg.groups && !frame) { var s = read(localStorage), offered = offers(group) ? group : ''; if (s.group !== offered || !s.groupAt || Date.now() - s.groupAt >= Math.max(1, cfg.display.dismissDays || 1) * day) { s.group = offered; s.groupAt = Date.now(); write(localStorage, s); } }
    sawOffer();
    if (teaser) teaser.style.display = 'none';
    lastFocus = document.activeElement;
    overflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    if (frame) { frame.style.display = 'block'; frame.focus(); toFrame({ type: 'open' }); return; }
    frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.setAttribute('title', 'Sign-up popup');
    frame.setAttribute('referrerpolicy', 'no-referrer');
    frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;margin:0;padding:0;z-index:2147483646;background:transparent;color-scheme:normal;display:block';
    frame.srcdoc = cfg.document;
    document.body.appendChild(frame);
    readyTimer = setTimeout(function () {
      console.warn('GROS popup: it did not start. If this site has a Content-Security-Policy, allow the GROS popup frame.');
      hide(true);
    }, 5000);
  }
  function hide(remove) {
    document.documentElement.style.overflow = overflow;
    if (frame) { if (remove) { frame.remove(); frame = null; } else frame.style.display = 'none'; }
    if (lastFocus && lastFocus.focus) try { lastFocus.focus(); } catch (e) {}
  }
  var phaseNow = 'after';
  function showTeaser(phase) {
    phaseNow = phase;
    var timing = cfg.display.teaserTiming || 'after';
    if (teaserClosed || (phase === 'before' && timing === 'after') || (phase === 'after' && timing === 'before')) return;
    if (!cfg.display.teaser || !cfg.teaser || !cfg.teaser.label) return;
    sawOffer();
    if (!teaser) {
      var host = document.createElement('div');
      host.style.cssText = 'position:fixed;bottom:16px;z-index:2147483645;display:flex;gap:4px;' + (cfg.display.teaserPosition === 'bottom_right' ? 'right:16px' : 'left:16px');
      var shadow = host.attachShadow ? host.attachShadow({ mode: 'closed' }) : host;
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = cfg.teaser.label;
      b.style.cssText = 'font:600 15px/1.2 system-ui,sans-serif;padding:12px 18px;min-height:44px;border:0;border-radius:' + (cfg.display.teaserShape === 'rectangle' ? '4px' : '999px') + ';cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.2);background:' + cfg.teaser.primary + ';color:' + cfg.teaser.onPrimary;
      b.addEventListener('click', open);
      shadow.appendChild(b);
      if (cfg.display.teaserClose) {
        var close = document.createElement('button');
        close.type = 'button'; close.textContent = '×'; close.setAttribute('aria-label', 'Dismiss teaser');
        close.style.cssText = 'border:0;background:white;color:#222;border-radius:999px;min-width:32px;min-height:32px;cursor:pointer;font-size:20px';
        close.addEventListener('click', function () { teaserClosed = true; clearTimeout(autoTimer); var state = read(localStorage); state.dismissedAt = Date.now(); write(localStorage, state); host.remove(); teaser = null; });
        shadow.appendChild(close);
      }
      document.body.appendChild(host);
      teaser = host;
    }
    teaser.style.display = 'block';
  }
  window.addEventListener('message', function (ev) {
    if (!frame || ev.source !== frame.contentWindow) return;
    var m = ev.data;
    if (!m || m.gros !== 'popup' || m.v !== 1) return;
    if (m.type === 'ready') {
      clearTimeout(readyTimer);
      frame.focus();
      if (!viewed) { viewed = true; post('/events', { kind: 'view', visitor: visitorId() }).catch(function () {}); }
    } else if (m.type === 'close') {
      var state = read(localStorage);
      if (m.reason !== 'done') { state.dismissedAt = Date.now(); write(localStorage, state); hide(false); showTeaser('after'); }
      else { hide(true); }
    } else if (m.type === 'privacy') {
      if (cfg.privacyUrl) window.open(new URL(cfg.privacyUrl, location.origin).toString(), '_blank', 'noopener,noreferrer');
    } else if (m.type === 'submit') {
      var answers = Array.isArray(m.answers) ? m.answers.slice(0, 4).map(function (a) { return { question: String((a && a.question) || '').slice(0, 80), answer: String((a && a.answer) || '').slice(0, 40) }; }) : [];
      post('/signup', withTest({ group: group || undefined, submissionId: submission, email: String(m.email || ''), phone: m.phone ? String(m.phone) : null, smsConsent: m.smsConsent === true, answers: answers }))
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (b) { return { status: r.status, body: b }; }); })
        .then(function (r) {
          if (r.status >= 200 && r.status < 300 && r.body.ok) {
            var state = read(localStorage); state.submittedAt = Date.now(); write(localStorage, state);
            try { document.cookie = 'gros_subscribed=1; path=/; max-age=' + Math.max(1, cfg.display.submitDays || 365) * 86400 + '; samesite=lax'; } catch (e) {}
            if (teaser) { teaser.remove(); teaser = null; }
            toFrame({ type: 'result', ok: true, state: r.body.state, code: r.body.code || null, doubleOptIn: !!r.body.doubleOptIn });
          } else toFrame({ type: 'result', ok: false, message: r.body.error || 'Something went wrong. Please try again.' });
        })
        .catch(function () { toFrame({ type: 'result', ok: false, message: 'We could not reach the server. Check your connection and try again.' }); });
    }
  });
  fetch(configUrl, { mode: 'cors', credentials: 'omit' })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (c) {
      if (!c || typeof c.document !== 'string' || !c.display) return;
      if (store) { if (typeof c.popup !== 'string' || !/^gp_[a-f0-9]{32}$/.test(c.popup)) return; use(c.popup); }
      joinTest(c);
      cfg = c;
      visits();
      var rules = c.display;
      if (!pageAllowed(rules) || !deviceAllowed(rules) || knownSubscriber()) return;
      var state = read(localStorage);
      var now = Date.now();
      if (state.submittedAt && now - state.submittedAt < rules.submitDays * day) return;
      if (sees()) exposed();
      function teaserOnly() { if (sees()) dressed(false, function () { showTeaser('after'); }); }
      if (state.dismissedAt && now - state.dismissedAt < rules.dismissDays * day) { teaserOnly(); return; }
      var session = read(sessionStorage);
      if (session.shown) { teaserOnly(); return; }
      var delay = Math.max(0, Math.min(120, rules.delaySeconds));
      // Automatic display: never in a visitor's face. A desktop visitor sees
      // it when leaving the page or after at least 10 seconds; a phone
      // visitor after at least 8. Manual display keeps the owner's delay.
      var automatic = rules.mode !== 'manual';
      if (automatic) delay = Math.max(delay, mobile ? 8 : 10);
      var starting = false;
      function show(leavingNow) {
        if (teaserClosed || frame || starting || !sees()) return;
        starting = true;
        clearTimeout(autoTimer);
        document.removeEventListener('mouseout', leaving);
        dressed(leavingNow === true, function () {
          if (teaserClosed || frame) return;
          write(sessionStorage, { shown: true });
          open();
        });
      }
      function leaving(e) { if (!e.relatedTarget && e.clientY <= 0) show(true); }
      // The offer for shoppers about to leave needs the moment they leave,
      // also when the owner set his own delay. He can turn that moment off.
      var atLeaving = (rules.hideFrom || []).indexOf('leaving') < 0;
      if (atLeaving && (automatic || (c.groups && c.groups.leaving && !c.groups.leaving.words)) && !mobile) document.addEventListener('mouseout', leaving);
      if (delay >= 2) setTimeout(function () { if (!frame && !teaserClosed && !starting && sees()) dressed(false, function () { if (!frame && !teaserClosed && !starting) showTeaser('before'); }); }, 2000);
      autoTimer = setTimeout(function () { show(false); }, delay * 1000);
    })
    .catch(function () {});
})();`
