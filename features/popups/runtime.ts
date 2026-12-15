/**
 * POP-001: the reviewed popup runtime. The only script that ever runs in
 * a popup's sandboxed frame (no uploaded JavaScript in v1): it plays the
 * reveal game and the questions, moves between the game, ask, signup and success steps, keeps
 * keyboard focus inside the popup, and talks to the page that holds the
 * frame through one narrow message contract:
 *
 * frame → page `{ gros: 'popup', v: 1, type }` with type
 *   `ready` · `step` (`step`) · `close` (`reason`) · `privacy` ·
 *   `submit` (`email`, `phone`, `smsConsent`)
 * page → frame `{ gros: 'popup', v: 1, type: 'result', ok, state, code,
 *   doubleOptIn, message }` or `{ …, type: 'open' }`.
 * Editor previews also accept `preview_ready` (replies with `ready`) and
 * `preview_step`; live popups ignore both editor-only messages. Previews
 * also say `fit` (`step`, `ok`) each time a step is fitted to its box.
 *
 * The frame has no origin of its own (sandbox without same-origin), so it
 * answers only messages from its own parent window, and the page answers
 * only messages from its own frame.
 *
 * Written as plain ES2017 in a string so it ships byte-for-byte as
 * reviewed; its SHA-256 is pinned in the frame's CSP (`runtimeHash`, kept
 * equal by `runtime.test.ts`).
 */
export const popupRuntime = `(function () {
  'use strict';
  var root = document.querySelector('.gros-root');
  if (!root) return;
  var dialog = root.querySelector('.gros-dialog');
  var live = root.querySelector('.gros-live');
  var picks = Number(root.getAttribute('data-picks') || 0);
  var reward = root.getAttribute('data-reward') || '';
  var showCode = root.getAttribute('data-show-code') === 'on';
  var sms = root.getAttribute('data-sms') === 'on';
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var picked = 0;
  var busy = false;
  var step = '';
  var timer = 0;
  var announcementTimer = 0;
  function send(type, extra) {
    var m = { gros: 'popup', v: 1, type: type };
    if (extra) for (var k in extra) m[k] = extra[k];
    try { window.parent.postMessage(m, '*'); } catch (e) {}
  }
  function say(text) { if (live) { clearTimeout(announcementTimer); live.textContent = ''; announcementTimer = setTimeout(function () { live.textContent = text; }, 30); } }
  function visible(el) { return !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length) && getComputedStyle(el).visibility !== 'hidden'; }
  function focusables() {
    return Array.prototype.filter.call(dialog.querySelectorAll('button, input, a[href], [tabindex="0"]'), function (el) {
      return !el.disabled && !el.closest('[hidden]') && visible(el);
    });
  }
  function show(name) {
    if (name !== step) { clearTimeout(timer); clearTimeout(announcementTimer); if (live) live.textContent = ''; }
    step = name;
    root.setAttribute('data-step', name);
    Array.prototype.forEach.call(root.querySelectorAll('[data-gros-section]'), function (s) {
      s.hidden = s.getAttribute('data-gros-section') !== name;
    });
    send('step', { step: name });
  }
  function focusFirst(sel) {
    var el = sel ? root.querySelector(sel) : null;
    (el && visible(el) ? el : dialog).focus();
  }
  // The reveal game: each card is a choice; the n-th pick marks the card's
  // n-th target, which the template's CSS shows as revealed.
  var cards = Array.prototype.slice.call(root.querySelectorAll('[data-gros-card]'));
  var next = root.querySelector('.gros-next');
  cards.forEach(function (card, i) {
    card.setAttribute('role', 'button');
    card.setAttribute('tabindex', '0');
    card.setAttribute('aria-label', 'Card ' + (i + 1) + ' of ' + cards.length + ', face down');
    function pick(ev) {
      if (ev) ev.preventDefault();
      if (picked >= picks) return;
      if (card.classList.contains('gros-picked')) { say('Card ' + (i + 1) + ' is already turned over. Pick another card.'); return; }
      var link = card.querySelector('[data-gros-step="' + picked + '"]');
      var target = link ? document.getElementById(link.getAttribute('data-gros-to')) : null;
      if (!target) return;
      target.classList.add('gros-on');
      card.classList.add('gros-picked');
      card.setAttribute('aria-disabled', 'true');
      card.setAttribute('aria-label', 'Card ' + (i + 1) + ' of ' + cards.length + ', turned over' + (reward ? ': ' + reward : ''));
      picked += 1;
      root.setAttribute('data-picked', String(picked));
      var left = picks - picked;
      if (left > 0) { say('Card ' + (i + 1) + ' turned over' + (reward ? ': ' + reward : '') + '. Pick ' + left + ' more.'); return; }
      root.classList.add('gros-revealed');
      cards.forEach(function (c) { c.setAttribute('tabindex', '-1'); });
      if (next) { next.disabled = false; next.removeAttribute('aria-hidden'); next.hidden = false; }
      say('All ' + picks + ' cards turned over.' + (reward ? ' ' + reward + '.' : ''));
      clearTimeout(timer);
      timer = setTimeout(function () { focusFirst('.gros-next'); }, reduce ? 80 : 1000);
    }
    card.addEventListener('click', pick);
    card.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') pick(ev); });
  });
  // Questions (first-party data): one at a time, one tap each, Back allowed.
  var ask = root.querySelector('[data-gros-section="ask"]');
  var qs = ask ? Array.prototype.slice.call(ask.querySelectorAll('[data-gros-question]')) : [];
  var progress = ask ? ask.querySelector('.gros-progress') : null;
  var bar = ask ? ask.querySelector('.gros-bar-fill') : null;
  var questionBar = ask ? ask.querySelector('.gros-bar') : null;
  var back = ask ? ask.querySelector('.gros-back') : null;
  var answers = [];
  var qi = 0;
  function toSignup() { show('signup'); focusFirst('#gros-email'); }
  function showQuestion(i) {
    qi = i;
    qs.forEach(function (q, j) { q.hidden = j !== i; });
    root.setAttribute('data-question', String(i));
    if (progress) progress.textContent = 'Question ' + (i + 1) + ' of ' + qs.length;
    if (bar) bar.style.width = Math.round(((i + 1) / qs.length) * 100) + '%';
    if (questionBar) { questionBar.setAttribute('aria-valuenow', String(i + 1)); questionBar.setAttribute('aria-valuetext', 'Question ' + (i + 1) + ' of ' + qs.length); }
    if (back) back.hidden = i === 0;
    focusFirst('[data-gros-question="' + i + '"] .gros-option');
  }
  function startAsk() { show('ask'); showQuestion(0); }
  qs.forEach(function (q, i) {
    var text = q.getAttribute('data-gros-text') || '';
    var options = Array.prototype.slice.call(q.querySelectorAll('.gros-option'));
    options.forEach(function (b) {
      b.addEventListener('click', function () {
        options.forEach(function (o) { o.setAttribute('aria-pressed', o === b ? 'true' : 'false'); });
        answers[i] = { question: text, answer: (b.textContent || '').trim() };
        clearTimeout(timer);
        timer = setTimeout(function () { if (i + 1 < qs.length) showQuestion(i + 1); else toSignup(); }, reduce ? 0 : 220);
      });
    });
  });
  if (back) back.addEventListener('click', function () { clearTimeout(timer); if (qi > 0) showQuestion(qi - 1); });
  if (next) next.addEventListener('click', function () { if (picks && picked < picks) return; if (qs.length) startAsk(); else toSignup(); });
  // Signup.
  var email = root.querySelector('#gros-email');
  var phone = root.querySelector('#gros-phone');
  var smsBox = root.querySelector('#gros-sms');
  var submit = root.querySelector('.gros-submit');
  var formError = root.querySelector('.gros-form-error');
  var submitLabel = submit ? submit.textContent : '';
  function fieldError(input, text) {
    var out = root.querySelector('#' + input.id + '-error');
    input.setAttribute('aria-invalid', text ? 'true' : 'false');
    if (out) { out.textContent = text || ''; out.hidden = !text; }
  }
  function setBusy(on) {
    busy = on;
    if (!submit) return;
    submit.disabled = on;
    submit.setAttribute('aria-busy', on ? 'true' : 'false');
    submit.textContent = on ? 'Sending\\u2026' : submitLabel;
  }
  function fail(text) {
    setBusy(false);
    if (formError) { formError.textContent = text; formError.hidden = false; }
    if (submit) submit.textContent = 'Try again';
  }
  function doSubmit() {
    if (busy) return;
    if (formError) formError.hidden = true;
    var e = (email.value || '').trim();
    var ok = e.length <= 254 && /^[^\\s@<>]+@[^\\s@<>]+\\.[^\\s@<>]{2,}$/.test(e);
    fieldError(email, ok ? '' : 'Enter an email address like name@example.com');
    var p = '';
    var smsYes = false;
    if (sms && phone) {
      p = (phone.value || '').replace(/[\\s().-]/g, '');
      smsYes = !!(smsBox && smsBox.checked);
      if (p && !/^\\+[1-9][0-9]{6,14}$/.test(p)) { fieldError(phone, 'Enter the number with its country code, like +1 555 123 4567'); ok = false; }
      else if (p && !smsYes) { fieldError(phone, 'Tick the box to get texts, or leave the number empty'); ok = false; }
      else if (!p && smsYes) { fieldError(phone, 'Enter your number to get texts, or untick the box'); ok = false; }
      else fieldError(phone, '');
    }
    if (!ok) { var bad = root.querySelector('[aria-invalid="true"]'); if (bad) bad.focus(); return; }
    setBusy(true);
    clearTimeout(timer);
    timer = setTimeout(function () { if (busy) fail('This is taking too long. Check your connection and try again.'); }, 20000);
    send('submit', { email: e, phone: p || null, smsConsent: smsYes, answers: answers.filter(Boolean) });
  }
  if (submit) submit.addEventListener('click', doSubmit);
  [email, phone].forEach(function (input) {
    if (input) input.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); doSubmit(); } });
  });
  function result(m) {
    if (!busy) return;
    clearTimeout(timer);
    if (!m.ok) { fail(typeof m.message === 'string' && m.message ? m.message.slice(0, 200) : 'Something went wrong. Please try again.'); return; }
    setBusy(false);
    var confirm = root.querySelector('.gros-confirm');
    if (confirm) confirm.hidden = !m.doubleOptIn;
    var already = root.querySelector('.gros-already');
    if (already) already.hidden = m.state !== 'duplicate';
    var code = root.querySelector('.gros-code');
    var codeText = root.querySelector('.gros-code-text');
    if (code && codeText) { var validCode = showCode && typeof m.code === 'string' && /^[A-Za-z0-9_-]{3,40}$/.test(m.code); codeText.textContent = validCode ? m.code : ''; code.hidden = !validCode; }
    show('success');
    focusFirst('.gros-success-heading');
  }
  // Closing.
  function close(reason) { send('close', { reason: step === 'success' ? 'done' : reason }); }
  Array.prototype.forEach.call(root.querySelectorAll('[data-gros-close]'), function (b) {
    b.addEventListener('click', function (ev) { if (ev.target === b || b.tagName === 'BUTTON') close(b.getAttribute('data-gros-close') || 'dismiss'); });
  });
  var privacy = root.querySelector('[data-gros-privacy]');
  if (privacy) privacy.addEventListener('click', function (ev) { ev.preventDefault(); send('privacy'); });
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape') { ev.preventDefault(); close('escape'); return; }
    if (ev.key !== 'Tab') return;
    var list = focusables();
    if (!list.length) { ev.preventDefault(); dialog.focus(); return; }
    var first = list[0], last = list[list.length - 1];
    if (ev.shiftKey && (document.activeElement === first || document.activeElement === dialog)) { ev.preventDefault(); last.focus(); }
    else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
  });
  // Links never navigate the frame.
  document.addEventListener('click', function (ev) { var a = ev.target && ev.target.closest ? ev.target.closest('a') : null; if (a) ev.preventDefault(); }, true);
  window.addEventListener('message', function (ev) {
    if (ev.source !== window.parent) return;
    var m = ev.data;
    if (!m || m.gros !== 'popup' || m.v !== 1) return;
    if (m.type === 'preview_ready' && root.getAttribute('data-mode') === 'preview') { send('ready'); return; }
    if (m.type === 'preview_step' && root.getAttribute('data-mode') === 'preview') {
      clearTimeout(timer);
      if (m.step === 'ask' && qs.length) startAsk();
      else if (m.step === 'game' && picks > 0) show('game');
      else if (m.step === 'signup') show('signup');
      else if (m.step === 'success') { show('success'); var previewCode = root.querySelector('.gros-code'); var previewText = root.querySelector('.gros-code-text'); if (previewCode && previewText) { var validPreviewCode = showCode && typeof m.code === 'string' && /^[A-Za-z0-9_-]{3,40}$/.test(m.code); previewText.textContent = validPreviewCode ? m.code : ''; previewCode.hidden = !validPreviewCode; } }
      return;
    }
    if (m.type === 'result') result(m);
    else if (m.type === 'open') focusFirst();
  });
  // Fit the popup in its box (POP-FIX-104, POP-FIX-106): never scroll
  // inside it. Longer words go first (clamped, then the side picture on
  // phones and the body line); in a game the cards then shrink. A game's
  // steps share one height (CSS), so it is fitted once; other templates size
  // to the step shown and are fitted again on every step and question.
  var gameLayout = root.querySelector('[data-gros-section="game"] .gros-tpl');
  // Without a game there are no cards to shrink: the last step tightens the
  // spacing and answer buttons (still at least 40 px tall) instead.
  // POP-IMG-101: the picture shrinks (phones) only after the words and spacing are tightened, and goes only last.
  var fitLevels = gameLayout ? ['gros-fit-clamp', 'gros-fit-media', 'gros-fit-text', 'gros-fit-nomedia'] : ['gros-fit-clamp', 'gros-fit-text', 'gros-fit-tight', 'gros-fit-media', 'gros-fit-nomedia'];
  function overflowing() { return dialog.scrollHeight > dialog.clientHeight + 1; }
  function fit() {
    if (!dialog) return;
    fitLevels.forEach(function (c) { root.classList.remove(c); });
    if (gameLayout) gameLayout.style.zoom = '';
    var level = 0;
    var zoom = 1;
    while (overflowing()) {
      if (level < fitLevels.length && (!gameLayout || level < 2 || zoom <= 0.7)) { root.classList.add(fitLevels[level]); level += 1; continue; }
      if (!gameLayout || zoom <= 0.45) break;
      zoom = Math.round((zoom - 0.05) * 100) / 100;
      gameLayout.style.zoom = String(zoom);
    }
    fitReport();
  }
  // Previews hear whether the step shown fits its box (POP-AUTO-101, "Fits
  // desktop and phone"), once the first step is up; a live popup says nothing.
  var started = false;
  function fitReport() {
    if (started && dialog && root.getAttribute('data-mode') === 'preview') send('fit', { step: step, ok: !overflowing() });
  }
  if (gameLayout) root.classList.add('gros-game');
  else {
    var shown = show;
    show = function (name) { shown(name); fit(); };
    var asked = showQuestion;
    showQuestion = function (i) { asked(i); fit(); };
  }
  fit();
  window.addEventListener('resize', fit);
  Array.prototype.forEach.call(root.querySelectorAll('img'), function (img) { if (!img.complete) img.addEventListener('load', fit); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit, function () {});
  if (picks > 0) show('game'); else if (qs.length) startAsk(); else show('signup');
  if (next && picks > 0) { next.disabled = true; next.setAttribute('aria-hidden', 'true'); }
  if (!qs.length || picks > 0) focusFirst();
  started = true;
  fitReport();
  send('ready');
})();`
