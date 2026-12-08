/**
 * POP-001: the storefront embed. A brand adds one tag to its website:
 *
 *   <script async src="https://<gros>/api/popups/v1/embed"
 *     data-gros-popup="gp_…"></script>
 *
 * This loader (plain ES2017, served as is) reads the published popup for
 * that id from GROS, applies the display rules (delay, pages, devices and
 * how long it stays closed after a dismissal or a sign-up), and shows the
 * popup in a sandboxed frame (`allow-scripts`, never same-origin) laid over
 * the page. It passes the visitor's sign-up to GROS's server; it never
 * holds a Klaviyo key. One instance per popup id, and each popup's state is
 * kept under its own id, so several popups can share a page.
 */
export const popupLoader = `(function () {
  'use strict';
  var script = document.currentScript;
  if (!script) return;
  var id = script.getAttribute('data-gros-popup') || '';
  if (!/^gp_[a-f0-9]{32}$/.test(id)) { console.warn('GROS popup: the data-gros-popup id is missing or wrong'); return; }
  var flag = '__grosPopup_' + id;
  if (window[flag]) return;
  window[flag] = true;
  var base = new URL(script.src).origin;
  var api = base + '/api/popups/v1/' + id;
  var key = 'gros-popup:' + id;
  function read(store) { try { return JSON.parse(store.getItem(key) || '{}') || {}; } catch (e) { return {}; } }
  function write(store, value) { try { store.setItem(key, JSON.stringify(value)); } catch (e) {} }
  var day = 86400000;
  var visitor = (function () {
    var v = read(localStorage);
    if (!v.visitor) { v.visitor = rand(); write(localStorage, v); }
    return v.visitor;
  })();
  function rand() {
    var a = new Uint8Array(16); crypto.getRandomValues(a);
    return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
  function uuid() {
    if (crypto.randomUUID) return crypto.randomUUID();
    var h = rand(); return h.slice(0, 8) + '-' + h.slice(8, 12) + '-4' + h.slice(13, 16) + '-a' + h.slice(17, 20) + '-' + h.slice(20, 32);
  }
  function glob(p) { return new RegExp('^' + p.replace(/[.+?^\${}()|[\\]\\\\]/g, '\\\\$&').replace(/\\*/g, '.*') + '$'); }
  function pageAllowed(rules) {
    var path = location.pathname;
    if (rules.exclude && rules.exclude.some(function (p) { return glob(p).test(path); })) return false;
    if (rules.include && rules.include.length) return rules.include.some(function (p) { return glob(p).test(path); });
    return true;
  }
  function deviceAllowed(rules) {
    var mobile = window.matchMedia('(max-width: 767px)').matches;
    return rules.devices === 'all' || (rules.devices === 'mobile') === mobile;
  }
  var teaserClosed = false, autoTimer = 0;
  var cfg = null, frame = null, teaser = null, lastFocus = null, overflow = '', submission = uuid(), viewed = false, readyTimer = 0;
  function post(path, body) {
    return fetch(api + path, { method: 'POST', mode: 'cors', credentials: 'omit', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  }
  function toFrame(m) { m.gros = 'popup'; m.v = 1; if (frame && frame.contentWindow) frame.contentWindow.postMessage(m, '*'); }
  function open() {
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
  function showTeaser(phase) {
    var timing = cfg.display.teaserTiming || 'after';
    if (teaserClosed || (phase === 'before' && timing === 'after') || (phase === 'after' && timing === 'before')) return;
    if (!cfg.display.teaser || !cfg.teaser || !cfg.teaser.label) return;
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
      if (!viewed) { viewed = true; post('/events', { kind: 'view', visitor: visitor }).catch(function () {}); }
    } else if (m.type === 'close') {
      var state = read(localStorage);
      if (m.reason !== 'done') { state.dismissedAt = Date.now(); write(localStorage, state); hide(false); showTeaser('after'); }
      else { hide(true); }
    } else if (m.type === 'privacy') {
      if (cfg.privacyUrl) window.open(new URL(cfg.privacyUrl, location.origin).toString(), '_blank', 'noopener,noreferrer');
    } else if (m.type === 'submit') {
      var answers = Array.isArray(m.answers) ? m.answers.slice(0, 4).map(function (a) { return { question: String((a && a.question) || '').slice(0, 80), answer: String((a && a.answer) || '').slice(0, 40) }; }) : [];
      post('/signup', { submissionId: submission, email: String(m.email || ''), phone: m.phone ? String(m.phone) : null, smsConsent: m.smsConsent === true, answers: answers })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (b) { return { status: r.status, body: b }; }); })
        .then(function (r) {
          if (r.status >= 200 && r.status < 300 && r.body.ok) {
            var state = read(localStorage); state.submittedAt = Date.now(); write(localStorage, state);
            if (teaser) { teaser.remove(); teaser = null; }
            toFrame({ type: 'result', ok: true, state: r.body.state, code: r.body.code || null, doubleOptIn: !!r.body.doubleOptIn });
          } else toFrame({ type: 'result', ok: false, message: r.body.error || 'Something went wrong. Please try again.' });
        })
        .catch(function () { toFrame({ type: 'result', ok: false, message: 'We could not reach the server. Check your connection and try again.' }); });
    }
  });
  fetch(api + '/config', { mode: 'cors', credentials: 'omit' })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (c) {
      if (!c || typeof c.document !== 'string' || !c.display) return;
      cfg = c;
      var rules = c.display;
      if (!pageAllowed(rules) || !deviceAllowed(rules)) return;
      var state = read(localStorage);
      var now = Date.now();
      if (state.submittedAt && now - state.submittedAt < rules.submitDays * day) return;
      if (state.dismissedAt && now - state.dismissedAt < rules.dismissDays * day) { showTeaser('after'); return; }
      var session = read(sessionStorage);
      if (session.shown) { showTeaser('after'); return; }
      if (rules.delaySeconds >= 2) setTimeout(function () { if (!frame && !teaserClosed) showTeaser('before'); }, 2000);
      autoTimer = setTimeout(function () {
        if (teaserClosed) return;
        write(sessionStorage, { shown: true });
        open();
      }, Math.max(0, Math.min(120, rules.delaySeconds)) * 1000);
    })
    .catch(function () {});
})();`
