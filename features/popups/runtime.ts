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
 * also say `fit` (`step`, `ok`) each time a step is fitted to its box,
 * `question` (`question`) for the question in view and, in the editor,
 * `edit` (`slot`) when words or a picture are clicked.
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
  var split = root.getAttribute('data-layout') === 'split';
  var play = root.getAttribute('data-play') || '';
  var playMs = Number(root.getAttribute('data-play-ms')) || 1100;
  var taps = Number(root.getAttribute('data-taps')) || 0;
  var order = play === 'order' ? (root.getAttribute('data-order') || '').split(',').filter(Boolean).map(Number) : [];
  var rank = root.getAttribute('data-look') === 'rank';
  var tapped = 0;
  var preview = root.getAttribute('data-mode') === 'preview';
  var cover = null;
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
    // A preview never takes the focus from the page it is edited on.
    if (preview && !document.hasFocus()) return;
    var el = sel ? root.querySelector(sel) : null;
    (el && visible(el) ? el : dialog).focus();
  }
  // The reveal game: each card is a choice; the n-th pick marks the card's
  // n-th target, which the template's CSS shows as revealed.
  var cards = Array.prototype.slice.call(root.querySelectorAll('[data-gros-card]'));
  var next = root.querySelector('.gros-next');
  cards.forEach(function (card, i) {
    // Choices that differ carry their own word: a letter, "Higher", "Rock".
    var said = card.querySelector('.pz-say');
    var choice = (said ? said.textContent.trim() + ', choice ' : 'Choice ') + (i + 1) + ' of ' + cards.length;
    card.setAttribute('role', 'button');
    card.setAttribute('tabindex', '0');
    card.setAttribute('aria-label', split ? (cards.length > 1 ? choice : 'Play') : 'Card ' + (i + 1) + ' of ' + cards.length + ', face down');
    function pick(ev) {
      if (ev) ev.preventDefault();
      if (picked >= picks) return;
      // A finger rubs or holds; the button and the keyboard simply play.
      if (play === 'tap' && ev && ev.type === 'click' && ev.detail > 0) {
        tapped += 1;
        root.style.setProperty('--gros-tapped', String(Math.min(1, tapped / taps)));
        if (tapped < taps) return;
      } else if (play && !order.length && ev && ev.type === 'click' && ev.detail > 0) return;
      if (play === 'tap') root.style.setProperty('--gros-tapped', '1');
      // A puzzle with one right order: a wrong card says so and stays.
      if (order.length && order[picked] !== i + 1 && !card.classList.contains('gros-picked')) {
        say('Not that one. Try another.');
        card.classList.add('gros-wrong');
        setTimeout(function () { card.classList.remove('gros-wrong'); }, 400);
        return;
      }
      if (cover) { cover.style.opacity = '0'; cover = null; }
      if (card.classList.contains('gros-picked')) { say((split ? 'Choice ' : 'Card ') + (i + 1) + (split ? ' is already picked. Pick another.' : ' is already turned over. Pick another card.')); return; }
      var link = card.querySelector('[data-gros-step="' + picked + '"]');
      var target = link ? document.getElementById(link.getAttribute('data-gros-to')) : null;
      if (!target) return;
      target.classList.add('gros-on');
      card.classList.add('gros-picked');
      card.setAttribute('aria-disabled', 'true');
      card.setAttribute('aria-label', (split ? (cards.length > 1 ? choice : 'Played') : 'Card ' + (i + 1) + ' of ' + cards.length + ', turned over') + (reward ? ': ' + reward : ''));
      picked += 1;
      root.setAttribute('data-picked', String(picked));
      var left = picks - picked;
      if (left > 0) { say(split ? 'Pick ' + left + ' more.' : 'Card ' + (i + 1) + ' turned over' + (reward ? ': ' + reward : '') + '. Pick ' + left + ' more.'); return; }
      root.classList.add('gros-revealed');
      cards.forEach(function (c) { c.setAttribute('tabindex', '-1'); });
      if (split) { say((reward || 'Your reward') + '.'); clearTimeout(timer); timer = setTimeout(toWon, reduce ? 300 : playMs); return; }
      if (next) { next.disabled = false; next.removeAttribute('aria-hidden'); next.hidden = false; }
      say('All ' + picks + ' cards turned over.' + (reward ? ' ' + reward + '.' : ''));
      clearTimeout(timer);
      timer = setTimeout(function () { focusFirst('.gros-next'); }, reduce ? 80 : 1000);
    }
    card.addEventListener('click', pick);
    card.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') pick(ev); });
  });
  // Scratch: a canvas over the reward, rubbed off with a finger or a mouse.
  // Hold: a finger kept on it for a moment. Both end in the same pick.
  function scratchable(card) {
    var c = document.createElement('canvas');
    var w = card.clientWidth, h = card.clientHeight, g = c.getContext && c.getContext('2d');
    if (!g || !w || !h) return;
    c.className = 'gros-scratch';
    c.width = w; c.height = h;
    g.fillStyle = getComputedStyle(root).getPropertyValue('--gp-accent').trim() || '#888';
    g.fillRect(0, 0, w, h);
    g.globalAlpha = 0.16; g.strokeStyle = '#fff'; g.lineWidth = 7;
    for (var x = -h; x < w; x += 24) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + h, 0); g.stroke(); }
    g.globalAlpha = 1; g.fillStyle = getComputedStyle(root).getPropertyValue('--gp-surface').trim() || '#fff'; g.font = '800 24px ' + getComputedStyle(root).fontFamily; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('Scratch here', w / 2, h / 2);
    g.globalCompositeOperation = 'destination-out'; g.lineWidth = 42; g.lineCap = 'round';
    var last = null, moves = 0;
    function rub(ev) {
      if (!last || c !== cover) return;
      var b = c.getBoundingClientRect(), k = b.width ? w / b.width : 1, p = [(ev.clientX - b.left) * k, (ev.clientY - b.top) * k];
      g.beginPath(); g.moveTo(last[0], last[1]); g.lineTo(p[0] + 0.1, p[1]); g.stroke();
      last = p; moves += 1;
      if (moves % 6 === 0) check();
    }
    function check() {
      var d = g.getImageData(0, 0, w, h).data, gone = 0, all = 0;
      for (var i = 3; i < d.length; i += 160) { all += 1; if (d[i] < 40) gone += 1; }
      if (gone / all > 0.42) { last = null; card.click(); }
    }
    c.addEventListener('pointerdown', function (ev) { ev.preventDefault(); if (c.setPointerCapture) try { c.setPointerCapture(ev.pointerId); } catch (e) {} last = [0, 0]; var b = c.getBoundingClientRect(), k = b.width ? w / b.width : 1; last = [(ev.clientX - b.left) * k, (ev.clientY - b.top) * k]; rub(ev); });
    c.addEventListener('pointermove', rub);
    ['pointerup', 'pointercancel'].forEach(function (t) { c.addEventListener(t, function () { if (last) { last = null; check(); } }); });
    card.appendChild(c);
    cover = c;
    root.classList.add('gros-scratching');
  }
  function holdable(card) {
    var held = 0;
    function stop() { clearTimeout(held); held = 0; root.classList.remove('gros-holding'); }
    card.addEventListener('pointerdown', function (ev) { ev.preventDefault(); if (picked >= picks || held) return; root.classList.add('gros-holding'); held = setTimeout(function () { held = 0; card.click(); }, 1500); });
    card.addEventListener('contextmenu', function (ev) { ev.preventDefault(); });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (t) { card.addEventListener(t, function () { if (held) stop(); }); });
  }
  function toWon() { show('won'); focusFirst('[data-gros-section="won"] .gros-go'); }
  // Questions (first-party data): one at a time, one tap each, Back allowed.
  var ask = root.querySelector('[data-gros-section="ask"]');
  var qs = ask ? Array.prototype.slice.call(ask.querySelectorAll('[data-gros-question]')) : [];
  var progress = ask ? ask.querySelector('.gros-progress') : null;
  var bar = ask ? ask.querySelector('.gros-bar-fill') : null;
  var questionBar = ask ? ask.querySelector('.gros-bar') : null;
  var back = ask ? ask.querySelector('.gros-back') : null;
  var formParts = {};
  var answers = [];
  var qi = 0;
  function toSignup() { show('signup'); focusFirst('#gros-email'); }
  function listOf(q) { return Array.prototype.map.call(q.querySelectorAll('.gros-option'), function (o) { return (o.textContent || '').trim(); }).sort().join('|'); }
  function showQuestion(i) {
    qi = i;
    qs.forEach(function (q, j) { q.hidden = j !== i; });
    root.setAttribute('data-question', String(i));
    // A ranking: what came first cannot also come second. Only while every
    // question so far has the same answers: the owner may have edited them.
    if (rank) {
      var own = Array.prototype.slice.call(qs[i].querySelectorAll('.gros-option'));
      var same = own.length > i + 1 && qs.slice(0, i).every(function (q) { return listOf(q) === listOf(qs[i]); });
      own.forEach(function (o) {
        o.hidden = same && answers.slice(0, i).some(function (a) { return a && a.answer === (o.textContent || '').trim(); });
      });
    }
    if (preview) send('question', { question: i });
    if (progress) progress.textContent = 'Question ' + (i + 1) + ' of ' + qs.length;
    if (bar) bar.style.width = Math.round(((i + 1) / qs.length) * 100) + '%';
    if (questionBar) { questionBar.setAttribute('aria-valuenow', String(i + 1)); questionBar.setAttribute('aria-valuetext', 'Question ' + (i + 1) + ' of ' + qs.length); }
    if (back) back.hidden = i === 0;
    focusFirst('[data-gros-question="' + i + '"] .gros-option:not([hidden])');
  }
  function startAsk(at) { show('ask'); showQuestion(Math.min(qs.length - 1, Math.max(0, Math.floor(Number(at)) || 0))); }
  qs.forEach(function (q, i) {
    var text = q.getAttribute('data-gros-text') || '';
    var options = Array.prototype.slice.call(q.querySelectorAll('.gros-option'));
    options.forEach(function (b) {
      b.addEventListener('click', function () {
        options.forEach(function (o) { o.setAttribute('aria-pressed', o === b ? 'true' : 'false'); });
        answers[i] = { question: text, answer: (b.textContent || '').trim() };
        if (rank) answers.length = i + 1;
        clearTimeout(timer);
        timer = setTimeout(function () { if (i + 1 < qs.length) showQuestion(i + 1); else toSignup(); }, reduce ? 0 : 220);
      });
    });
  });
  if (back) back.addEventListener('click', function () { clearTimeout(timer); if (qi > 0) showQuestion(qi - 1); });
  Array.prototype.forEach.call(root.querySelectorAll('.gros-go'), function (go) {
    go.addEventListener('click', function () { clearTimeout(timer); if (qs.length) startAsk(); else toSignup(); });
  });
  if (next) next.addEventListener('click', function () {
    // The split layout's button is never a dead end: it turns a card over.
    if (split) { var card = order.length ? cards[order[picked] - 1] : cards.filter(function (c) { return !c.classList.contains('gros-picked'); })[0]; if (picked < picks && card) card.click(); return; }
    if (picks && picked < picks) return; if (qs.length) startAsk(); else toSignup(); });
  // Signup.
  var email = root.querySelector('#gros-email');
  var phone = root.querySelector('#gros-phone');
  var smsBox = root.querySelector('#gros-sms');
  var submit = root.querySelector('.gros-submit');
  var formError = root.querySelector('.gros-form-error');
  var submitLabel = submit ? submit.textContent : '';
  // POP-SPLIT-001: the phone number has a page of its own, opened only once
  // the email is saved; skipping it or closing there loses nothing.
  var phoneStep = root.querySelector('[data-gros-section="phone"]');
  var dial = root.querySelector('#gros-dial');
  var phoneSubmit = root.querySelector('.gros-submit-phone');
  if (phoneSubmit) {
    formParts.phone = { submit: phoneSubmit, error: phoneStep.querySelector('.gros-form-error'), label: phoneSubmit.textContent };
    sms = false;
  }
  formParts.signup = { submit: submit, error: formError, label: submitLabel };
  function parts() { return (step === 'phone' && formParts.phone) || formParts.signup; }
  var saved = null;
  function fieldError(input, text) {
    var out = root.querySelector('#' + input.id + '-error');
    input.setAttribute('aria-invalid', text ? 'true' : 'false');
    if (out) { out.textContent = text || ''; out.hidden = !text; }
  }
  function setBusy(on) {
    busy = on;
    var p = parts();
    if (!p.submit) return;
    p.submit.disabled = on;
    p.submit.setAttribute('aria-busy', on ? 'true' : 'false');
    p.submit.textContent = on ? 'Sending\\u2026' : p.label;
  }
  function fail(text) {
    setBusy(false);
    var p = parts();
    if (p.error) { p.error.textContent = text; p.error.hidden = false; }
    if (p.submit) p.submit.textContent = 'Try again';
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
  function doPhone() {
    if (busy || !phone) return;
    if (formParts.phone.error) formParts.phone.error.hidden = true;
    var typed = (phone.value || '').replace(/[\\s().-]/g, '');
    if (typed.slice(0, 2) === '00') typed = '+' + typed.slice(2);
    var code = dial ? dial.value : '';
    // "0412…" is written without its 0 after a country code; a US number may start with its 1.
    if (typed && typed.charAt(0) !== '+') typed = code + (code === '+1' ? typed.replace(/^1(?=[0-9]{10}$)/, '') : typed.replace(/^0+/, ''));
    var ok = /^\\+[1-9][0-9]{6,14}$/.test(typed) && (code !== '+1' || typed.slice(0, 2) !== '+1' || typed.length === 12);
    fieldError(phone, ok ? '' : 'Enter your full phone number');
    if (!ok) { phone.focus(); return; }
    setBusy(true);
    clearTimeout(timer);
    timer = setTimeout(function () { if (busy) fail('This is taking too long. Check your connection and try again.'); }, 20000);
    send('submit', { email: (email.value || '').trim(), phone: typed, smsConsent: true, answers: answers.filter(Boolean) });
  }
  if (submit) submit.addEventListener('click', doSubmit);
  if (phoneSubmit) phoneSubmit.addEventListener('click', doPhone);
  [email, phone].forEach(function (input) {
    if (input) input.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); if (input === phone && phoneSubmit) doPhone(); else doSubmit(); } });
  });
  var skip = root.querySelector('.gros-skip');
  if (skip) skip.addEventListener('click', function () { clearTimeout(timer); if (busy) setBusy(false); welcome(saved || {}); });
  function result(m) {
    if (!busy) return;
    clearTimeout(timer);
    if (!m.ok) { fail(typeof m.message === 'string' && m.message ? m.message.slice(0, 200) : 'Something went wrong. Please try again.'); return; }
    setBusy(false);
    if (step === 'phone') { welcome(saved || m); return; }
    saved = m;
    if (phoneSubmit && m.state !== 'duplicate') { show('phone'); focusFirst('#gros-phone'); return; }
    welcome(m);
  }
  function welcome(m) {
    var confirm = root.querySelector('.gros-confirm');
    if (confirm) confirm.hidden = !m.doubleOptIn;
    var already = root.querySelector('.gros-already');
    if (already) already.hidden = m.state !== 'duplicate';
    var code = root.querySelector('.gros-code');
    var codeText = root.querySelector('.gros-code-text');
    if (code && codeText) { var validCode = showCode && typeof m.code === 'string' && /^[A-Za-z0-9_-]{3,40}$/.test(m.code); codeText.textContent = validCode ? m.code : ''; code.hidden = !validCode; }
    show('success');
    focusFirst('.gros-success-heading, [data-gros-done]');
  }
  // Closing.
  function close(reason) { send('close', { reason: step === 'success' || saved ? 'done' : reason }); }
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
  // The editor's preview (POP-EDIT-001): a click on words or a picture asks
  // to edit them. Buttons, cards, answers and inputs stay a shopper's.
  if (preview && root.getAttribute('data-edit')) {
    var edits = JSON.parse(root.getAttribute('data-edit'));
    document.addEventListener('click', function (ev) {
      var el = ev.target;
      if (!el || !el.closest || el.closest('button, input, select, [data-gros-card]')) return;
      var hit = edits.filter(function (e) { return el.closest(e[0]); })[0];
      if (hit) { ev.preventDefault(); ev.stopPropagation(); send('edit', { slot: hit[1] }); }
    }, true);
  }
  // Links never navigate the frame.
  document.addEventListener('click', function (ev) { var a = ev.target && ev.target.closest ? ev.target.closest('a') : null; if (a) ev.preventDefault(); }, true);
  window.addEventListener('message', function (ev) {
    if (ev.source !== window.parent) return;
    var m = ev.data;
    if (!m || m.gros !== 'popup' || m.v !== 1) return;
    if (m.type === 'preview_ready' && root.getAttribute('data-mode') === 'preview') { send('ready'); return; }
    if (m.type === 'preview_step' && root.getAttribute('data-mode') === 'preview') {
      clearTimeout(timer);
      if (busy) setBusy(false);
      if (m.step === 'ask' && qs.length) startAsk(m.question);
      else if (m.step === 'game' && picks > 0) show('game');
      else if (m.step === 'signup') show('signup');
      else if ((m.step === 'won' || m.step === 'hook' || m.step === 'phone') && root.querySelector('[data-gros-section="' + m.step + '"]')) show(m.step);
      else if (m.step === 'success') { show('success'); var previewCode = root.querySelector('.gros-code'); var previewText = root.querySelector('.gros-code-text'); if (previewCode && previewText) { var validPreviewCode = showCode && typeof m.code === 'string' && /^[A-Za-z0-9_-]{3,40}$/.test(m.code); previewText.textContent = validPreviewCode ? m.code : ''; previewCode.hidden = !validPreviewCode; } }
      // A game fits all its steps at once, so a step shown says so here.
      if (gameLayout) fitReport();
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
  var gameLayout = split ? null : root.querySelector('[data-gros-section="game"] .gros-tpl');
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
  var hook = root.querySelector('[data-gros-section="hook"]');
  if (picks > 0) { show('game'); if (cards[0] && play === 'scratch') scratchable(cards[0]); if (cards[0] && play === 'hold') holdable(cards[0]); } else if (qs.length) startAsk(); else if (hook) show('hook'); else show('signup');
  if (next && picks > 0 && !split) { next.disabled = true; next.setAttribute('aria-hidden', 'true'); }
  if (!qs.length || picks > 0) focusFirst();
  started = true;
  fitReport();
  send('ready');
})();`
