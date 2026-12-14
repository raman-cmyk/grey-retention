/* GROS loader — a loading screen for slow page loads. Styles live in site.css (.gl).
   Use: <script src="loader.js"></script> in <head>, after the site.css link. No defer or async needed.
   - Shows only if the page is still loading after 350ms, so fast loads never see it
   - Fades out on window load, and always goes away 4s after the script ran
   - Never shows under reduced motion
   - Is removed from the page after it hides, so it can never block a click
   Showcase: <script src="loader.js" data-hold></script> keeps it on screen (see loading.html). */
(function () {
  var d = document, s = d.currentScript;
  var hold = !!(s && s.hasAttribute('data-hold'));
  var calm = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  if (!hold && (calm || d.readyState === 'complete')) return;

  var SCOUT = '<svg viewBox="0 28 120 80" fill="none" aria-hidden="true">'
    + '<path d="M47 94v11h-6M73 94v11h6" stroke="#0F1410" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>'
    + '<path d="M23 68l-10 7M97 68l11-12" stroke="#0F1410" stroke-width="4" stroke-linecap="round"/>'
    + '<rect x="22" y="34" width="76" height="60" rx="14" fill="#FFFFFF" stroke="#0F1410" stroke-width="3"/>'
    + '<path d="M25 40c0-3 3-5 6-5h58c3 0 6 2 6 5L64 65a6 6 0 0 1-8 0Z" fill="#B9F26C" stroke="#0F1410" stroke-width="3" stroke-linejoin="round"/>'
    + '<g class="lid"><circle cx="48" cy="77" r="4.5" fill="#0F1410"/><circle cx="72" cy="77" r="4.5" fill="#0F1410"/><circle cx="49.6" cy="75.4" r="1.4" fill="#FFFFFF"/><circle cx="73.6" cy="75.4" r="1.4" fill="#FFFFFF"/></g>'
    + '<ellipse cx="38" cy="84" rx="4" ry="2.5" fill="#FFD3B6"/><ellipse cx="82" cy="84" rx="4" ry="2.5" fill="#FFD3B6"/>'
    + '<path d="M55 83q5 5 10 0" stroke="#0F1410" stroke-width="2.5" stroke-linecap="round"/>'
    + '</svg>';

  var el = null, done = false, showTimer = 0, capTimer = 0;

  function show() {
    if (done || el) return;
    if (!d.body) { showTimer = setTimeout(show, 50); return; }
    el = d.createElement('div');
    el.className = 'gl';
    el.setAttribute('role', 'status');
    el.innerHTML = '<div class="gl-hop">' + SCOUT + '</div><div class="gl-sh"></div>'
      + '<div class="gl-dots" aria-hidden="true"><i></i><i></i><i></i></div><span class="vh">Loading</span>';
    d.body.appendChild(el);
  }

  function hide() {
    if (done) return;
    done = true;
    clearTimeout(showTimer);
    clearTimeout(capTimer);
    if (!el) return;
    var node = el;
    el = null;
    node.classList.add('out');
    setTimeout(function () { if (node.parentNode) node.parentNode.removeChild(node); }, 450);
  }

  if (hold) {
    if (d.body) show(); else d.addEventListener('DOMContentLoaded', show);
    return;
  }

  showTimer = setTimeout(show, 350);
  capTimer = setTimeout(hide, 4000);
  window.addEventListener('load', hide);
  window.addEventListener('pageshow', function (e) { if (e.persisted) hide(); });
})();
