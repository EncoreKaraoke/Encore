/* Encore client viewers: the app (../index.html) in an iframe at a real device size.
 * - The frame's own width and height are the device's, so the app's media queries fire as on the device;
 *   when the window is smaller, the frame is scaled down with a CSS transform (never up).
 * - ?size=<w>x<h> picks the size, ?text=130 turns on the app's 130% text (Dev › Text at 130%); other params
 *   (such as ?at=packed) pass through to the app.
 * - The hash is the app's route, kept in sync both ways: client/phone/#discover opens Discover, and moving
 *   around inside the frame (Dev panel, jump list, links) updates the viewer's URL. */
(function () {
  'use strict';
  var V = window.ENC_VIEW, $ = function (s) { return document.querySelector(s); };
  var q = new URLSearchParams(location.search);
  var size = V.sizes.find(function (s) { return s.id === q.get('size'); }) || V.sizes.find(function (s) { return s.id === V.dflt; });
  var big = q.get('text') === '130';
  var dev = $('.vdev'), hold = $('.vhold'), frame = $('iframe'), cap = $('.vcap');

  // The app's own URL: the same params minus the viewer's, plus the route
  function appUrl() {
    var p = new URLSearchParams(location.search); p.delete('size'); p.delete('text');
    var s = p.toString();
    return '../index.html' + (s ? '?' + s : '') + location.hash;
  }
  function selfUrl() {
    var p = new URLSearchParams(location.search);
    p.set('size', size.id); if (big) p.set('text', '130'); else p.delete('text');
    return '?' + p.toString() + location.hash;
  }
  function fit() {
    var st = $('.vstage'), cs = getComputedStyle(st);
    var aw = st.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    var ah = st.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - cap.offsetHeight;
    var k = Math.min(1, aw / size.w, ah / size.h);
    dev.style.width = size.w + 'px'; dev.style.height = size.h + 'px'; // the real device size: the app's media queries read this
    dev.style.transform = k < 1 ? 'scale(' + k + ')' : '';
    hold.style.width = Math.floor(size.w * k) + 'px'; hold.style.height = Math.floor(size.h * k) + 'px';
    cap.textContent = size.w + ' × ' + size.h + (k < 1 ? ' · shown at ' + Math.round(k * 100) + '%' : '') + (big ? ' · text 130%' : '');
  }
  function paint() {
    document.querySelectorAll('[data-size]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.size === size.id)); });
    var t = $('[data-text]'); if (t) t.setAttribute('aria-pressed', String(big));
    var full = $('[data-full]'); if (full) full.href = appUrl();
    var p = new URLSearchParams(location.search); p.delete('size'); var s = p.toString(); // the other view keeps text and data params, not the size
    document.querySelectorAll('[data-other]').forEach(function (a) { a.href = a.dataset.other + (s ? '?' + s : '') + location.hash; });
    fit();
  }
  // 130% text is the app's own switch (Dev › Text at 130%), set from here once the app has loaded
  function syncText() {
    try {
      var c = frame.contentDocument.querySelector('[data-devc=big]');
      if (c && c.checked !== big) c.click();
    } catch (e) { /* not loaded yet */ }
  }
  // Route sync, both ways. replaceState keeps the viewer's history to real navigations.
  var fromFrame = false;
  function onFrameHash() {
    var h = frame.contentWindow.location.hash;
    if (h !== location.hash) { fromFrame = true; history.replaceState(null, '', selfUrl().split('#')[0] + h); fromFrame = false; paint(); }
  }
  frame.addEventListener('load', function () {
    frame.contentWindow.addEventListener('hashchange', onFrameHash);
    syncText(); onFrameHash();
  });
  addEventListener('hashchange', function () {
    if (fromFrame) return;
    var w = frame.contentWindow;
    if (w && w.location.hash !== location.hash) w.location.hash = location.hash;
    paint();
  });
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-size],[data-text]'); if (!b) return;
    if (b.dataset.size) size = V.sizes.find(function (s) { return s.id === b.dataset.size; });
    if (b.hasAttribute('data-text')) { big = !big; syncText(); }
    history.replaceState(null, '', selfUrl()); paint();
  });
  addEventListener('resize', fit);
  dev.classList.add(V.kind);
  frame.src = appUrl();
  history.replaceState(null, '', selfUrl());
  paint();
  window.encoreViewer = { frame: frame, size: function () { return size; } };
})();
