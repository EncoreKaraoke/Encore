/* Encore shared TV, hi-fi prototype. Every T- screen in docs/screens.md, a scripted "Play the night" demo and a dev panel.
 * Data: ../shared/party.js, the one party script the phone reads too, so at every moment of the night both
 * show the same singer, line order and headcount. ?at=<moment> (doors, arrive, theo, jo, duet, late, finale) opens one.
 * Every string drawn on the stage is plain ASCII (the app's TV guard): ' - ' not a middot, '...' not an ellipsis.
 * One clock drives every timer; it stops when the tab is hidden, so nothing runs off-screen.
 * Only the screen on show is in the DOM, so hidden screens run no animation. */
(function () {
  'use strict';
  var D = window.ENC_PARTY, S = D.songs, P = D.people;
  var html = document.documentElement;
  var Q = new URLSearchParams(location.search);
  var RMQ = matchMedia('(prefers-reduced-motion: reduce)');
  if (Q.get('rm') === '1') html.classList.add('rm');
  if (Q.has('full')) html.classList.add('kiosk');
  function RM() { return RMQ.matches || html.classList.contains('rm'); }
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return [].slice.call((r || document).querySelectorAll(s)); }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function ic(n, cls) { return '<svg class="' + (cls || '') + '" aria-hidden="true"><use href="#i-' + n + '"/></svg>'; }
  function tok(name) { return parseFloat(getComputedStyle(html).getPropertyValue('--enc-motion-duration-' + name)) || 0; }
  function col(id) { return 'var(--enc-color-singer-' + P[id].slot + ')'; }
  // The TV shows first names only (SCALING.md): "Anne-Marie Kowalczyk" reads "Anne-Marie"
  function nm(id) { return P[id].name.split(' ')[0]; }
  function who(e) { return e.with ? nm(e.who) + ' & ' + nm(e.with) : nm(e.who); }
  function mmss(s) { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); }
  function secs(t) { var p = t.split(':'); return +p[0] * 60 + +p[1]; }
  var CODE = D.roomCodeShown, HOST = D.address;

  /* ---------- One clock for every timer (pauses with the tab) ---------- */
  var clock = { t: 0, tasks: [], speed: +(Q.get('speed') || 1) || 1 };
  function at(ms, fn, tag) { clock.tasks.push({ at: clock.t + ms, fn: fn, tag: tag || 'scene' }); }
  function cancel(tag) { clock.tasks = clock.tasks.filter(function (x) { return x.tag !== tag; }); }
  setInterval(function () {
    if (document.hidden) return;
    clock.t += 100 * clock.speed;
    var due = clock.tasks.filter(function (x) { return x.at <= clock.t; });
    if (!due.length) return;
    clock.tasks = clock.tasks.filter(function (x) { return x.at > clock.t; });
    due.sort(function (a, b) { return a.at - b.at; }).forEach(function (x) { x.fn(); });
  }, 100);
  document.addEventListener('visibilitychange', function () { html.classList.toggle('hidden-tab', document.hidden); });

  /* ---------- Party state ---------- */
  var BPM = { 'mr-brightside': 148, 'dancing-queen': 100, 'shallow': 96, 'valerie': 108, 'livin-prayer': 122 };
  var REACT = { clap: ['Clap', 'clap'], love: ['Love', 'heart'], fire: ['On fire', 'flame'], star: ['Star', 'star'], again: ['Again!', 'restart'] };
  var ALL = D.everyone;
  // The party state comes from one moment of the shared timeline (../shared/party.js)
  function fresh(id) {
    var s = { screen: 'T-04', v: null, newcomer: null, cheers: 0, names: [],
      band: null, offline: false, before: null, copy: null, lyric: { i: 2, k: 0 }, pos: 0.38, lineAt: 0, demo: false,
      // Roles model: no host by default (docs/roles-and-admin.md section 2), so anyone can use room controls.
      // notes: room-action notices on show, oldest first. bandBy: who paused or skipped, named on the T-06 band.
      // box: a room-level box problem on show ('maker' | 'storage' | null); boxHidden: the host or admin hid it.
      notes: [], hostId: null, locks: [], lockAll: false, bandBy: 'sam', box: null, boxHidden: false, picking: null };
    return useMoment(id || 'theo', s);
  }
  // Cheers count PEOPLE (../shared/party.js): st.names is who has cheered the song on now, st.cheers how many
  function useMoment(id, s) {
    s = s || st;
    var m = D.at(id);
    s.moment = m.id; s.here = m.here; s.now = m.now; s.queue = m.line; s.last = m.last; s.loud = m.loud; s.sung = m.sung; s.total = m.cheers; s.lastCall = !!m.lastCall; s.pool = m.pool;
    s.names = m.cheering.slice(); s.cheers = s.names.length;
    return s;
  }
  var st = fresh(Q.get('at'));
  // ?at=crowd3|8|13|20: the headcount stress moments (SCALING.md). Their duet: Bartholomew's own turn, with Anne-Marie.
  var CROWD = /^crowd\d+$/.test(st.moment), CROWD_DUET = { who: 'bart', with: 'anne', song: 'anything-love' };
  // Who is host at this moment comes from party.js (moments[id].host / locks), the same as the phone and Admin.
  // ?host=alex forces a host (so the host chip is on screen at any moment); ?host=none forces none.
  (function () { var m = D.at(st.moment); if (m.host) { st.hostId = m.host; st.locks = (m.locks || []).slice(); } })();
  if (P[Q.get('host')]) st.hostId = Q.get('host');
  else if (Q.get('host') === 'none') { st.hostId = null; st.locks = []; }
  // The recap numbers, always from what was really sung (party.js recapOf, the same sums the phone uses)
  function rc() { return D.recapOf(st.sung, st.here); }
  function singers() { return rc().singers; }
  // Someone who is here, for a band or notice that names an actor (R4C-11): the asked-for person if they're here
  function actor(pref) {
    if (st.here.indexOf(pref) >= 0) return pref;
    var busy = (st.now ? [st.now.who, st.now.with] : []).concat(st.queue[0] ? [st.queue[0].who, st.queue[0].with] : []);
    return st.here.filter(function (x) { return busy.indexOf(x) < 0; }).slice(-1)[0] || st.here[0];
  }
  function singing(id) { return !!st.now && (st.now.who === id || st.now.with === id); }

  /* ---------- Parts ---------- */
  function chip(id, o) {
    o = o || {};
    var p = P[id];
    // A duet shows both singers' colours, each with its initial, and both names (Name-with-Colour holds for the second singer too)
    // Each name is its own .nm, capped at the chip's max name width with an ellipsis; the chip itself never shrinks
    var two = o.with ? '<i class="two" style="--c:' + col(o.with) + '">' + esc(nm(o.with)[0]) + '</i>' : '';
    return '<span class="chip' + (o.with ? ' duo' : '') + (o.cls ? ' ' + o.cls : '') + '" style="--c:' + col(id) + '" data-id="' + id + '"><i>' + esc(p.name[0]) + '</i>' + two + '<span class="nm">' + esc(nm(id)) + '</span>' +
      (o.with ? '<span class="amp">&amp;</span><span class="nm">' + esc(nm(o.with)) + '</span>' : '') + (o.host && st.hostId === id ? '<span class="hl">HOST</span>' : '') + '</span>';
  }
  var QR = (function () {
    var s = 29, seed = 42, out = '';
    function rnd() { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; }
    function finder(x, y) { out += '<rect x="' + x + '" y="' + y + '" width="7" height="7"/><rect class="lt" x="' + (x + 1) + '" y="' + (y + 1) + '" width="5" height="5"/><rect x="' + (x + 2) + '" y="' + (y + 2) + '" width="3" height="3"/>'; }
    for (var y = 0; y < s; y++) for (var x = 0; x < s; x++) { var f = (x < 8 && y < 8) || (x > 20 && y < 8) || (x < 8 && y > 20); if (!f && rnd() > 0.52) out += '<rect x="' + x + '" y="' + y + '" width="1" height="1"/>'; }
    finder(0, 0); finder(22, 0); finder(0, 22);
    return '<svg class="qr" viewBox="0 0 29 29" aria-hidden="true">' + out + '</svg>';
  })();
  function corner() { return '<div class="corner"><span>Join<span class="rcode">' + CODE + '</span></span>' + QR + '</div>'; }
  // Only the sign that is true right now shows (R2-22): LAST CALL only once last call is on (R4C-25), UP NEXT only
  // when someone is next, OPEN when the mic is free (R4C-06). The late phase before last call has no sign.
  function signs(empty) {
    var sg = st.lastCall ? '<span class="sg lilac">Last call</span>' : empty || !st.queue.length ? '<span class="sg orange">Open</span>'
      : html.dataset.phase === 'late' ? '' : '<span class="sg cyan">Up next</span>';
    return '<div class="signs" aria-hidden="true">' + sg + '</div>';
  }
  function songCard(id, o) {
    o = o || {};
    var s = S[id];
    return '<div class="tcard' + (o.cls ? ' ' + o.cls : '') + '"' + (o.attr || '') + '><div class="song"><span class="art" style="--ac:' + s.c + '">' + ic(o.icon || 'music') + '</span><span class="tx">' +
      (o.why ? '<span>' + esc(o.why) + '</span>' : '') + '<b>' + esc(s.t) + '</b><span>' + esc(s.a) + '</span>' + (o.under || '') + '</span>' + (o.tag || '') + '</div></div>';
  }
  // A song that can't be made yet while the song maker is off (R4C-03): a quiet On hold tag, never an alarm
  function held(e) { return st.box === 'maker' && D.state(e.song, st.moment) === 'prep'; }
  function qrow(e, n) {
    // Chip and title share one wrapping cell: the title takes the rest of the line, and drops under the chip (one
    // line, then an ellipsis) when a long name or a duet leaves it less than its minimum.
    // A singer whose song failed keeps the row (owner rule): "Picking another song" stands in for the title.
    var pick = st.picking === e.who, t = pick ? 'Picking another song' : S[e.song].t;
    return '<div class="qi" data-who="' + e.who + '"><span class="n">' + n + '</span><span class="qw">' + chip(e.who, { with: e.with }) + '<span class="st' + (pick ? ' pick' : '') + '">' + esc(t) + '</span>' +
      (!pick && held(e) ? '<span class="tag quiet hold">' + ic('clock') + 'On hold</span>' : '') + '</span></div>';
  }
  // The room-level box problem (owner decision 3): one calm line, on the screens where the line is shown. Only the
  // host or the admin can hide it for the room; no guest can.
  function boxLine() {
    if (!st.box || st.boxHidden) return '';
    return '<p class="boxline t-body" role="status">' + ic(st.box === 'maker' ? 'clock' : 'info') + '<span>' + esc(D.box.problems[st.box].tv) + '</span></p>';
  }

  /* ---------- Lyrics: one line at a time, words light on the beat ---------- */
  // Duet parts come from the singers on stage (party.js parts(), R4C-02): A, B, Both. Never fixed ids.
  function lines() { return D.lyrics; }
  function isDuet() { return st.now && st.now.with; }
  function partOf(i) { if (!isDuet()) return null; var pt = D.parts(st.now); return pt[i % pt.length]; }
  function lineHTML(i, cls, words) {
    var L = lines();
    if (i < 0 || i >= L.length) return '<p class="ly ' + cls + '" aria-hidden="true">&nbsp;</p>';
    var part = partOf(i), lab = '', sung = '';
    if (part === 'both') lab = '<span class="chip who"><i>' + ic('duet') + '</i>Both</span>';
    else if (part) { lab = chip(part, { cls: 'who' }); sung = ' style="--sungc:' + col(part) + '"'; }
    var t = L[i];
    if (words) t = t.split(' ').map(function (w, k) { return '<span class="w' + (k < st.lyric.k ? ' on' : '') + '">' + esc(w) + '</span>'; }).join(' ');
    else t = esc(t);
    // A labelled line is label + text in two columns, so a wrapped second line hangs under the text, not the label (R4C-26)
    if (lab) return '<p class="ly lab ' + cls + (part === 'both' ? ' both' : '') + '"' + sung + '>' + lab + '<span class="lt">' + t + '</span></p>';
    return '<p class="ly ' + cls + '"' + sung + '>' + t + '</p>';
  }
  // T-04 shows one line ahead more than the Words-only copy (lyrics-first mid-song, owner decision 2026-12-02)
  function lysHTML(ahead) {
    var i = st.lyric.i, more = ahead ? lineHTML(i + 2, 'next far') : '';
    if (st.v === 'instrumental') return '<p class="ly">' + esc(lines()[i - 1] || '') + '</p><div class="instr">' + ic('music') + '<p class="ly cur">Instrumental <span class="t-sec num">- 0:12</span></p></div>' + lineHTML(i, 'next') + (ahead ? lineHTML(i + 1, 'next far') : '');
    return lineHTML(i - 1, 'prev') + lineHTML(i, 'cur', true) + lineHTML(i + 1, 'next') + more;
  }
  // Lyrics never shrink or truncate (the 3 m rule). When long duet labels make the lines wrap and the stack runs into
  // the top or bottom band, the TV shows fewer lines instead: first the far-ahead line goes, then the line just sung.
  function fitLys(el) {
    var st0 = el.closest('.lyst'); if (!st0) return;
    var top = $('.top', st0), foot = $('.lyfoot', st0); if (!top || !foot) return;
    function fits() { var r = el.getBoundingClientRect(); return r.top >= top.getBoundingClientRect().bottom - 1 && r.bottom <= foot.getBoundingClientRect().top + 1; }
    ['.far', '.prev'].forEach(function (sel) { var x = $(sel, el); if (x && !fits()) x.hidden = true; });
  }
  function left() { return st.now ? secs(S[st.now.song].len) * (1 - st.pos) : Infinity; }
  function refreshLyrics() {
    $$('[data-lys]').forEach(function (el) { el.innerHTML = lysHTML(el.hasAttribute('data-ahead')); fitLys(el); });
    $$('[data-prog]').forEach(function (el) { el.style.setProperty('--p', st.pos.toFixed(3)); });
    var len = st.now ? secs(S[st.now.song].len) : 0;
    $$('[data-time]').forEach(function (el) { el.textContent = mmss(st.pos * len) + ' / ' + mmss(len); });
    refreshNext();
  }
  function beatMs() { return st.now ? 60000 / (BPM[st.now.song] || 120) : 500; }
  // Play lines `from`..`to`; calls done() after the last one. Words light in proportion to their length.
  // span [first, last]: the lines that make up the whole song (default: every line). Progress is set so only the
  // song's last line falls in its final 20 s, which is when the Next up cue lights.
  // shortcut: progress steps once per line, not per second; real lyric timing replaces it in the app.
  function playLines(from, to, done, tag, span) {
    var dur = beatMs() * 8, L = lines(), n = to - from + 1;
    span = span || [0, L.length - 1];
    for (var j = 0; j < n; j++) (function (j) {
      var i = from + j;
      at(j * dur, function () {
        st.lyric = { i: i, k: 0 }; st.pos = Math.min(0.99, (i - span[0] + 0.9) / (span[1] - span[0] + 1)); refreshLyrics();
        var ws = L[i].split(' '), tot = L[i].length, acc = 0;
        ws.forEach(function (w, k) {
          at((acc / tot) * dur * 0.85, function () { st.lyric.k = k + 1; $$('[data-lys] .cur .w').forEach(function (el, x) { el.classList.toggle('on', x <= k); }); }, tag);
          acc += w.length + 1;
        });
      }, tag);
    })(j);
    if (done) at(n * dur, done, tag);
    return n * dur;
  }

  /* ---------- Screens (docs/screens.md, TV rows) ---------- */
  var R = {};
  // T-01 states. Waiting (R4C-04): the box isn't ready, so the QR is covered and nothing says "Scan". Expired (R4C-21,
  // DESIGN.md QR block): the old code struck through under a clock; the TV fetches a new one by itself. Full (R4C-20):
  // the box takes D.box.maxPhones at once; scanning lands on the phone's S-11.
  var T01 = {
    waiting: { hero: 'Almost ready', ovl: ['clock', 'Not yet'], live: 'Starting up. Scan in a moment.', spin: true, mid: 'In a moment, go to' },
    expired: { hero: 'New code coming', ovl: ['clock', 'Code expired'], live: 'Getting a fresh one. Phones already in stay in.', spin: true, old: true, mid: 'Soon: go to' },
    full: { hero: 'The party is full', ovl: ['people', 'Full'], live: D.box.maxPhones + ' phones are in. A spot opens when someone leaves.', mid: 'When a spot opens, go to' }
  };
  R['T-01'] = function (v) {
    var n = st.here.length, ok = v === 'joined' && st.newcomer, x = T01[v];
    var plate = '<div class="qrplate big' + (ok ? ' ok' : x ? ' wait' : '') + '">' + QR + (ok ? '<div class="ovl">' + ic('check') + 'Joined</div>' : x ? '<div class="ovl off">' + ic(x.ovl[0]) + esc(x.ovl[1]) + '</div>' : '') + '</div>';
    var live = x ? '<p class="live">' + (x.spin ? '<span class="spin" aria-hidden="true"></span>' : '') + esc(x.live) + '</p>'
      : '<p class="live"><span class="dot" aria-hidden="true"></span>' + (n <= 1 ? 'Alex is setting up. Be the first in.' : n + ' people are here - ' + (st.now ? who(st.now) + (st.now.with ? ' are' : ' is') + ' singing' : st.queue.length ? who(st.queue[0]) + ' sings first' : 'pick a song on your phone')) + '</p>';
    var hero = x ? '<h1 class="t-hero"><span class="neon" data-t="' + esc(x.hero) + '" style="--glow:var(--enc-color-sign-cyan-dim)">' + esc(x.hero) + '</span></h1>'
      : '<h1 class="t-hero"><span class="neon hum" data-t="Scan to sing" style="--glow:var(--enc-color-sign-cyan-glow)">Scan to sing</span></h1>';
    var code = x && x.old ? '<p class="rcode old"><s>' + esc(D.box.oldCodeShown) + '</s></p>' : x ? '<p class="rcode dim">' + CODE + '</p>' : '<p class="rcode">' + CODE + '</p>';
    return '<div class="at">' + plate + '<div class="copy"><span class="sg orange' + (x ? ' off' : '') + '">' + (v === 'full' ? 'Full' : 'Open') + '</span>' + hero +
      '<p class="mid">' + (x ? x.mid : 'Or go to') + ' <b>' + HOST + '</b> and enter</p>' + code + '<div class="rowwrap">' + live + '<div class="rnrow" data-rnrow></div></div>' +
      (ok ? chip(st.newcomer, { cls: 'new' }) : '') + '</div></div>';
  };

  function ideas() {
    var p = html.dataset.phase;
    if (p === 'warmup') return [['girls-fun', 'Easy opener'], ['dancing-queen', 'From the Warm-up crate'], ['jolene', 'Easy opener']];
    if (p === 'late') return [['someone-like-you', 'Something slow'], ['hallelujah', 'From the Last call crate'], ['dreams', 'Something slow']];
    return [['take-on-me', 'The room loves'], ['africa', 'Sung last time'], ['total-eclipse', 'From the Belters crate']];
  }
  function ideaStack(list) {
    return '<div class="ideas" data-rotate>' + list.map(function (x, k) {
      return songCard(x[0], { why: x[1], attr: k ? ' hidden' : '', cls: 'fade', under: '<span class="onphone">' + ic('plus') + 'Add it on your phone</span>' }); // R2-22: a hint, not a button
    }).join('') + '</div>';
  }
  /* Who's here: three headcount tiers (SCALING.md). Newest first; the host chip keeps the row's last slot.
   *  - up to 12: full chips (colour plus first name). fitRows() measures the row after paint and folds the chips
   *    that don't fit into "+ N more" (up to 6 people that is normally none of them; 7 to 12 it is however many the
   *    names' real widths leave room for). Text never shrinks: fewer names, never smaller ones.
   *  - 13 or more: overlapping bubbles (initial plus singer colour, 8 visible) and "13 here". A newcomer's first name
   *    shows beside their bubble for a moment, then it settles to the bubble. */
  var BUBBLES = 13, BUB_SHOWN = 8;
  function hereRow() {
    var list = st.here.slice().reverse(), n = list.length, tail = '<div class="rnrow" data-rnrow></div><span class="hs-in" data-hostslot></span>';
    if (n >= BUBBLES) {
      var fresh = list.indexOf(st.newcomer) >= 0 ? st.newcomer : null;
      return '<div class="here crowd"><p class="t-body t-sec vh">Who\'s here</p><div class="bubs" role="img" aria-label="' + n + ' people here">' + list.slice(0, BUB_SHOWN).map(function (id) {
        return '<i class="bub' + (id === fresh ? ' new' : '') + '" style="--c:' + col(id) + '">' + esc(nm(id)[0]) + '</i>' + (id === fresh ? '<span class="bubname" data-bubname>' + esc(nm(id)) + '</span>' : '');
      }).join('') + '</div><p class="t-body t-sec num howmany">' + n + ' here</p>' + tail + '</div>';
    }
    return '<div class="here" data-fit="' + n + '"><p class="t-body t-sec">Who\'s here - <span class="num" data-here>' + n + '</span></p><div class="chips-row">' +
      list.map(function (id) { return chip(id, { host: true, cls: id === st.newcomer ? 'new' : '' }); }).join('') + '</div>' +
      '<p class="t-body t-sec more" data-more hidden></p>' + tail + '</div>';
  }
  // Fold the chips that don't fit the row's real width into "+ N more", last (oldest) first. Runs after every paint
  // that can change the row: a new screen, a notice going, the host chip coming or going. The stage is always laid
  // out at 1920 px (tv.js scales it with a transform), so the answer is the same on every TV size.
  function fitRows(root) {
    $$('[data-fit]', root || document).forEach(function (row) {
      var box = $('.chips-row', row), more = $('[data-more]', row), chips = $$('.chip', box), total = +row.dataset.fit, shown = chips.length;
      if (!box || row.classList.contains('noted')) return;
      chips.forEach(function (c) { c.hidden = false; });
      function setMore() { var m = total - shown; more.hidden = m <= 0; more.textContent = '+ ' + m + ' more'; }
      setMore();
      while (shown > 1 && box.scrollWidth > box.clientWidth) { chips[--shown].hidden = true; setMore(); }
    });
    // A line card in a column of fixed height: fold the last rows into "+ N more" until the column fits (never smaller text)
    $$('[data-fitcol]', root || document).forEach(function (col) {
      var rows = $$('.qi', col), more = $('[data-linemore]', col), shown = rows.length;
      if (!more) return;
      rows.forEach(function (r) { r.hidden = false; });
      function setMore() { var m = +more.dataset.total - shown; more.hidden = m <= 0; more.textContent = '+ ' + m + more.dataset.linemore; }
      setMore();
      while (shown > 1 && col.scrollHeight > col.clientHeight + 1) { rows[--shown].hidden = true; setMore(); }
    });
  }
  // "+ N more" under a line card: fitRows() keeps it true when it folds rows that don't fit the column's height
  function lineMore(total, tail) { return '<p class="t-body t-sec" data-linemore="' + tail + '" data-total="' + total + '"' + (total > 3 ? '>+ ' + (total - 3) + tail : ' hidden>') + '</p>'; }
  // Left-column facts that take turns every 6 s (R4C-06: never static between songs): the loudest song so far, the
  // newest person in, the last song. Only true ones: a fact with no data is left out.
  function ticker() {
    var f = [], lo = st.loud, nw = st.here[st.here.length - 1];
    if (lo && lo.cheers) f.push(['hot', ic('clap') + '<p class="t-body"><b class="num">' + lo.cheers + (lo.cheers === 1 ? ' person' : ' people') + '</b> cheered ' + esc(S[lo.song].t) + ', the loudest ' + (st.lastCall ? 'tonight' : 'yet') + '</p>']);
    if (nw && st.here.length > 1) f.push(['', ic('people') + '<div class="tkrow"><p class="t-body t-sec">Newest here</p>' + chip(nw) + '</div>']);
    if (st.last && !st.last.skipped) f.push(['', ic('music') + '<p class="t-body"><span class="t-sec">Last song:</span> ' + esc(S[st.last.song].t) + '</p>']);
    if (!f.length) return '';
    return '<div class="ideas tick" data-rotate>' + f.map(function (x, k) { return '<div class="tcard fade ' + x[0] + '"' + (k ? ' hidden' : '') + '>' + x[1] + '</div>'; }).join('') + '</div>';
  }
  // Up for grabs (empty room): three cards at a time, rotating through this phase's crate, the Duets crate and the
  // songs the room has loved before. Never a song that can't be made tonight, never one sung already tonight.
  function grabs() {
    var p = html.dataset.phase, done = st.sung.map(function (e) { return e.song; });
    function ok(id) { return S[id] && D.state(id, st.moment) !== 'cant' && done.indexOf(id) < 0; }
    var crate = D.crates.find(function (c) { return c.phase === p; }) || D.crates[0], duets = D.crates.find(function (c) { return c.id === 'duets'; });
    var loved = Object.keys(S).filter(ok).sort(function (x, y) { return S[y].sung - S[x].sung; });
    var groups = [[crate.songs.filter(ok), 'From the ' + crate.name + ' crate'], [duets.songs.filter(ok), 'From the Duets crate'], [loved, 'The room loves']];
    return '<div class="ideas" data-rotate>' + groups.filter(function (g) { return g[0].length; }).map(function (g, k) {
      return '<div class="grp fade"' + (k ? ' hidden' : '') + '>' + g[0].slice(0, 3).map(function (id) { return songCard(id, { why: g[1] }); }).join('') + '</div>';
    }).join('') + '</div>';
  }
  R['T-02'] = function (v) {
    var p = html.dataset.phase, nx = st.queue[0];
    if (v === 'empty' || !nx) {
      return signs(true) + corner() + '<div class="lb"><div class="l"><p class="t-sign"><span class="neon hum" data-t="The mic is free" style="--glow:var(--enc-phase-accent)">The mic is free</span></p>' +
        '<p class="t-name t-sec">Pick a song on your phone. Nobody\'s in the line yet.</p>' + ticker() + boxLine() + '</div>' +
        '<div class="r"><h2 class="t-head">Up for grabs</h2>' + grabs() + '</div>' + hereRow() + '</div>';
    }
    // After a skip there's no "Nice one" for the song that was cut short (R4C-11)
    var glow = col(nx.who), L = st.last, thank = L && !L.skipped && v !== 'skipped';
    var left = '<div class="l">' + (thank ? '<p class="t-name t-sec">Nice one, ' + esc(who(L)) + '</p>' : '') +
      '<p class="t-sign"><span class="neon hum" data-t="Next up: ' + esc(who(nx)) + '" style="--glow:' + glow + '">Next up: ' + esc(who(nx)) + '</span></p>' +
      '<p class="t-name">' + (st.picking === nx.who ? 'Picking another song' : esc(S[nx.song].t) + ' <span class="t-sec">- ' + esc(S[nx.song].a) + '</span>') + '</p>';
    var right;
    if (p === 'warmup') {
      left += '<div class="tcard hot">' + ic('people') + '<p class="t-body"><b>Come on in.</b> ' + st.here.length + ' people are here. Pick an easy one to start.</p></div>' + boxLine() + '</div>';
      right = '<div class="r"><div class="tcard"><div class="joinbig"><div class="qrplate mid">' + QR + '</div><div><p class="t-name t-sec">Join at ' + HOST + '</p><p class="rcode">' + CODE + '</p></div></div></div>' + ideaStack(ideas()) + '</div>';
      return signs() + '<div class="lb">' + left + right + hereRow() + '</div>';
    }
    if (p === 'late') {
      // The count and the list always agree: "N left" is exactly the rows below (plus "+ k more")
      var nl = st.queue.length;
      left += '<div class="tcard lilac">' + ic('moon') + '<p class="t-body"><b>One more?</b> ' + (st.lastCall ? 'Last call: no new songs. ' : 'Last call is coming. ') + (nl === 1 ? 'This is the last song of the night.' : '<span class="num">' + nl + '</span> songs left tonight.') + '</p></div>' + boxLine() + '</div>';
      right = '<div class="r" data-fitcol><div class="tcard"><h2>' + (nl === 1 ? 'The last song' : 'Songs left tonight') + '</h2><div class="qlist" data-line>' + st.queue.slice(0, 3).map(function (e, k) { return qrow(e, k + 1); }).join('') + '</div>' + lineMore(nl, ' more') + '</div>' +
        // At last call nobody can add, so no 'Add it on your phone' idea: the night's facts take turns instead
        (st.lastCall ? ticker() : ideaStack(ideas())) + '</div>';
      return signs() + corner() + '<div class="lb">' + left + right + hereRow() + '</div>';
    }
    left += ticker() + boxLine() + '</div>';
    // An open duet names someone who is here and not singing now
    var op = actor('priya');
    var idea = v === 'open'
      ? '<div class="tcard lilac open">' + ic('duet') + '<div><h2>Open: anyone?</h2><p class="t-body"><b>' + esc(nm(op)) + '</b> needs a partner for <b>Islands in the Stream</b>. Say yes on your phone.</p></div></div>'
      : ideaStack(ideas());
    right = '<div class="r" data-fitcol><div class="tcard"><h2>The line</h2><div class="qlist" data-line>' + st.queue.slice(0, 3).map(function (e, k) { return qrow(e, k + 1); }).join('') + '</div>' + lineMore(st.queue.length, ' more in the line') + '</div>' + idea + '</div>';
    return signs() + corner() + '<div class="lb">' + left + right + hereRow() + '</div>';
  };

  R['T-03'] = function (v) {
    var e = v === 'duet' ? (CROWD ? CROWD_DUET : { who: 'priya', with: 'mina', song: 'shallow' }) : v === 'last' ? { who: 'sam', song: 'valerie' } : st.queue[0] || st.now;
    var s = S[(v === 'room' ? 'dancing-queen' : e.song)];
    // Then: never a turn with someone who's about to sing in it (R4C-19)
    var busy = [e.who, e.with].filter(Boolean);
    var then = st.queue.filter(function (x) { return v === 'room' || !(x.who === e.who && x.song === e.song) && busy.indexOf(x.who) < 0 && busy.indexOf(x.with) < 0; }).slice(0, 3);
    var top = v === 'last' ? '<span class="sg lilac lastsong">Last song of the night</span>' : '';
    if (v === 'room') {
      return corner() + '<div class="cen intro"><p class="t-name t-sec">Now singing</p><p class="t-sign"><span class="neon" data-t="Everyone\'s up!" style="--glow:var(--enc-phase-accent)">Everyone\'s up!</span></p>' +
        '<p class="t-name">' + esc(s.t) + ' <span class="t-sec">- ' + esc(s.a) + '</span></p><div class="chips-row">' + st.here.slice(0, 7).map(function (id) { return chip(id); }).join('') + '</div><span class="count" data-count>Starting in 5</span></div>';
    }
    var dots = e.with ? '<div class="dots2"><span class="bigdot" style="--c:' + col(e.who) + '" aria-hidden="true">' + esc(nm(e.who)[0]) + '</span><span class="bigdot" style="--c:' + col(e.with) + '" aria-hidden="true">' + esc(nm(e.with)[0]) + '</span></div>'
      : '<span class="bigdot" style="--c:' + col(e.who) + '" aria-hidden="true">' + esc(nm(e.who)[0]) + '</span>';
    return corner() + top + '<div class="cen intro" style="--glowc:color-mix(in srgb,' + col(e.who) + ' 22%,transparent)">' + dots +
      '<p class="t-name t-sec">' + (e.with ? 'Singing together' : 'Now singing') + '</p>' +
      '<p class="t-sign"><span class="neon" data-t="' + esc(who(e)) + '" style="--glow:' + col(e.who) + '">' + esc(who(e)) + '</span></p>' +
      '<p class="t-name">' + esc(s.t) + ' <span class="t-sec">- ' + esc(s.a) + '</span></p><span class="count" data-count>Starting in 5</span>' +
      (then.length && v !== 'last' ? '<div class="then fit" data-fit="' + then.length + '"><p class="t-body t-sec">Then</p><div class="chips-row">' + then.map(function (x) { return chip(x.who, { with: x.with }); }).join('') + '</div><p class="t-body t-sec more" data-more hidden></p><div class="rnrow" data-rnrow></div><span class="hs-in" data-hostslot></span></div>' : '<div class="then rnonly"><div class="rnrow" data-rnrow></div></div>') + '</div>';
  };

  // Mid-song the TV shows only who's next, on one quiet line (owner decision 2026-12-02: lyrics-first mid-song; next up only).
  // It never names the turn that is singing now; on the last song it says so instead. The full line stays on T-02 and T-13.
  function same(a, b) { return a && b && a.who === b.who && a.song === b.song; }
  // R4C-19: skip any turn where someone singing now is in it. If only those are left, name the first as "again".
  function nextOne() {
    var rest = st.queue.filter(function (e) { return !same(e, st.now) && !(st.now && e.song === st.now.song); });
    var free = rest.filter(function (e) { return !singing(e.who) && !(e.with && singing(e.with)); });
    return free[0] || (rest[0] ? Object.assign({ again: true }, rest[0]) : null);
  }
  function soon() { return left() <= 20; }
  function nextUpHTML() {
    var e = nextOne(), cue = !!e && soon();
    var body = e ? '<span class="nu">' + (cue ? 'Get ready' : e.again ? 'Then again' : 'Next up') /* the chip beside it names who (SCALING.md: no name twice on one line) */ + '</span>' + chip(e.who, { with: e.with }) + '<span class="st">' + esc(st.picking === e.who ? 'Picking another song' : S[e.song].t) + '</span>'
      : '<span class="nu">' + (st.lastCall ? 'Last song of the night' : 'Next up: nobody yet. Pick a song on your phone.') + '</span>';
    return '<div class="nextup' + (cue ? ' soon' : '') + '" data-next data-who="' + (e ? e.who : '') + '"' + (e ? ' style="--c:' + col(e.who) + '"' : '') + '>' + body + '</div>';
  }
  // Swap only when what it says changes, so the 1.2 s brighten (flicker-tv, R4C-09) runs once and the DOM stays still between lines
  function refreshNext() {
    $$('[data-next]').forEach(function (el) {
      var t = document.createElement('div'); t.innerHTML = nextUpHTML(); var nu = t.firstChild;
      if (nu.outerHTML === el.outerHTML) return;
      if (nu.dataset.who === el.dataset.who && nu.classList.contains('soon') !== el.classList.contains('soon')) {
        el.classList.toggle('soon', nu.classList.contains('soon')); el.innerHTML = nu.innerHTML; return;
      }
      el.replaceWith(nu);
    });
  }
  function waveHTML() {
    var n = st.cheers, names = st.names.filter(function (x, i, l) { return l.lastIndexOf(x) === i; }).slice(-2).map(nm);
    // The names are their own span: while a room notice is up mid-song the pill shows the count only, to make room
    // n is people, not taps (party.js): it never passes the number of people here
    var t = n ? n + ' cheered' : 'Cheer on your phone', w = n && names.length ? ' - ' + names.join(', ') + (n > names.length ? ' and ' + (n - names.length) + ' more' : '') : '';
    return '<span class="wave' + (st.waveBig ? ' big' : '') + '" data-wave>' + ic('clap') + '<span class="num">' + esc(t) + (w ? '<span class="wn">' + esc(w) + '</span>' : '') + '</span></span>';
  }
  R['T-04'] = function (v) {
    var n = st.now, s = S[n.song];
    if (v === 'duet' && !n.with) { st.now = n = { who: 'priya', with: 'mina', song: 'shallow' }; s = S[n.song]; }
    // Room-action notices sit in the top band (data-rn), between the song title and the cheer pill: never over the lyrics
    var top = '<div class="top">' + chip(n.who, { with: n.with, cls: 'lit' }) + '<span class="song-t">' + esc(s.t) + ' <span>- ' + esc(s.a) + '</span></span><div class="rnslot" data-rn></div>' + waveHTML() + '</div>';
    var mid = v === 'nolyrics'
      ? '<div class="lys"><p class="ly cur">' + esc(s.t) + '</p><p class="t-name">Sing your heart out</p><p class="t-body t-sec">No lyrics for this one.</p></div>'
      : '<div class="lys" data-lys data-ahead>' + lysHTML(true) + '</div>';
    // Bottom band: progress, then time, the one-line Next up, beat dots and the small join QR
    var foot = '<div class="lyfoot"><div class="prog" data-prog style="--p:' + st.pos + '"><i></i></div><div class="prow"><span class="num" data-time></span>' + nextUpHTML() +
      // Slow network (R4C-22): T-14's quiet Catching up chip takes the beat dots' place; the lyrics keep going
      (v === 'paused' ? '' : v === 'slow' ? '<span class="tag info slow"><span class="spin" aria-hidden="true"></span>Catching up</span>' : '<span class="beat" aria-hidden="true"><i></i><i></i><i></i><i></i></span>') +
      '<span class="hs-in" data-hostslot></span><span class="lyjoin">' + QR + '<span>Join<br><span class="rcode">' + CODE + '</span></span></span></div></div>';
    return '<div class="ns" style="--beat:' + Math.round(beatMs()) + 'ms"><div class="lyst">' + top + mid + foot + '</div></div>';
  };

  // The song being made, and the failed one (R4C-01, R4C-12; owner rule: keep the spot, pick another, the admin is
  // told). It's the failure in party.js when that singer is here, else whoever is first in the line.
  function failE() {
    var f = D.failures[0];
    if (st.here.indexOf(f.who) >= 0) return { who: f.who, song: f.song };
    var q = st.queue.filter(function (e) { return !e.with; })[0] || { who: st.here[0], song: f.song };
    return { who: q.who, song: q.song };
  }
  function failText(id) { return D.failRule.tv.replace(/\{a\}/g, nm(id)); }
  R['T-05'] = function (v) {
    var e = failE(), err = v === 'error';
    if (err) {
      // One outcome, said once: the hero says it, the steps show where it stopped, and no band repeats it
      return corner() + '<div class="cen">' + chip(e.who, { cls: 'lit' }) + '<h1 class="t-hero" style="font-size:var(--enc-font-size-tv-heading)">' + esc(nm(e.who)) + '\'s song couldn\'t play</h1>' +
        '<p class="t-name t-sec">' + esc(S[e.song].t) + ' - ' + esc(S[e.song].a) + '</p><ol class="steps">' +
        '<li class="done">' + ic('check') + '<span>Found the song</span><span class="tag pill">' + ic('check') + 'Done</span></li>' +
        '<li class="err">' + ic('alert') + '<span>Taking out the vocals</span><span class="tag pill errtag">Didn\'t work</span></li></ol>' +
        '<div class="rowwrap"><p class="t-body">' + esc(nm(e.who)) + ' keeps their spot and is picking another. The box\'s admin has been told.</p><div class="rnrow" data-rnrow></div></div></div>';
    }
    var nx = st.queue.filter(function (x) { return x.who !== e.who; })[0];
    var steps = [['done', 'check', 'Found the song', '<span class="tag pill">' + ic('check') + 'Done</span>'],
      ['work', 'music', 'Taking out the vocals', '<span class="tag info pill"><span class="spin" aria-hidden="true"></span>Working</span>'],
      ['wait', 'clock', 'Timing the lyrics', '<span class="pill t-body">Next</span>']];
    return corner() + '<div class="cen">' + chip(e.who, { cls: 'lit' }) + '<h1 class="t-hero" style="font-size:var(--enc-font-size-tv-heading)">Getting ' + esc(nm(e.who)) + '\'s song ready</h1>' +
      '<p class="t-name t-sec">' + esc(S[e.song].t) + ' - ' + esc(S[e.song].a) + '</p><ol class="steps">' + steps.map(function (x) {
        return '<li class="' + x[0] + '">' + ic(x[1]) + '<span>' + x[2] + '</span>' + x[3] + '</li>';
      }).join('') + '</ol><div class="rowwrap"><p class="t-body t-sec">Usually about 2 minutes.' + (nx ? ' ' + esc(who(nx)) + ' sings first if it takes longer.' : '') + '</p><div class="rnrow" data-rnrow></div></div></div>';
  };

  R['T-07'] = function () {
    return '<div class="cen state">' + ic('sound', 'icon') + '<h1 class="t-hero">Tap for sound</h1><p class="t-body t-sec">This TV\'s browser needs one tap before Encore can play songs. Tap anywhere on the screen.</p>' +
      '<div class="btns"><button type="button" class="btn btn-primary" data-tvact="sound">' + ic('sound') + 'Turn on sound</button></div></div>';
  };
  R['T-08'] = function () {
    return corner() + '<div class="test"><div class="tone"><span class="ring">' + ic('sound') + '</span><h1 class="t-head">Playing a test tone</h1><p class="t-body t-sec">Did you hear it? Answer on the host phone.</p></div>' +
      '<div class="sizes"><p class="t-name t-sec">Size check: can you read these from the sofa?</p><p class="ly cur">' + esc(lines()[0]) + '</p><p class="ly">' + esc(lines()[1]) + '</p><p class="t-body">The smallest words on this TV look like this.</p></div></div>';
  };
  // R4C-10: only a true sign (OPEN while the room fills; LAST CALL only once last call is on), and a line for the room,
  // not the design system's words
  var PH = {
    warmup: { t: 'Come on in', sign: 'Open', c: 'orange', glow: 'var(--enc-color-sign-orange-glow)', b: 'Easy ones first' },
    peak: { t: 'Encore!', sign: '', c: 'pink', glow: 'var(--enc-color-sign-orange-glow)', b: 'Turn it up' },
    late: { t: 'One more?', sign: '', c: 'lilac', glow: 'var(--enc-color-sign-lilac-glow)', b: 'Something slow' }
  };
  R['T-09'] = function (v) {
    var p = PH[v || html.dataset.phase], nx = st.queue[0], sg = (v || html.dataset.phase) === 'late' && st.lastCall ? 'Last call' : p.sign;
    return corner() + '<div class="cen ph">' + (sg ? '<div class="signrow"><span class="sg ' + p.c + ' catch">' + sg + '</span></div>' : '') +
      '<p class="t-sign"><span class="neon" data-t="' + esc(p.t) + '" style="--glow:' + p.glow + '">' + esc(p.t) + '</span></p><p class="t-name t-sec">' + esc(p.b) + '</p>' +
      (nx ? '<div class="then"><p class="t-body t-sec">Up next</p>' + chip(nx.who, { with: nx.with }) + '<p class="t-body">' + esc(S[nx.song].t) + '</p>' + '<div class="rnrow" data-rnrow></div>' + '</div>' : '<div class="then rnonly"><div class="rnrow" data-rnrow></div></div>') + '</div>';
  };
  R['T-10'] = function () {
    var c = D.crates.find(function (x) { return x.id === 'belters'; });
    return '<div class="cr"><div class="l"><p class="t-name t-sec">Tonight\'s crate, picked by ' + esc(nm('alex')) + '</p><p class="t-sign"><span class="neon hum" data-t="' + esc(c.name) + '" style="--glow:var(--enc-color-sign-orange-glow)">' + esc(c.name) + '</span></p>' +
      '<div class="songs">' + c.songs.slice(0, 3).map(function (id) { return songCard(id, { tag: '<span class="tag">' + ic('check') + 'Ready</span>', icon: 'flame' }); }).join('') + '</div>' +
      '<div class="rowwrap"><p class="t-body t-sec">Grab one on your phone: it is first on Discover.</p><div class="rnrow" data-rnrow></div></div></div><div class="qcol"><div class="qrplate mid">' + QR + '</div><p class="t-name t-sec">Join at ' + HOST + '</p><p class="rcode">' + CODE + '</p></div></div>';
  };
  // T-11 and T-12 read the recap from what was really sung (party.js recapOf, R4C-14): the same numbers as the phone
  function cheeredBy(n) { return n + (n === 1 ? ' person' : ' people') + ' cheered'; }
  R['T-11'] = function () {
    var r = rc(), lo = r.loud, nx = st.queue[0];
    var loud = lo && lo.cheers ? '<p class="t2">' + esc(S[lo.song].t) + '</p><div class="chips-row">' + chip(lo.who, { with: lo.with }) + '<p class="t-body t-sec num">' + cheeredBy(lo.cheers) + '</p></div>' : '<p class="t-body t-sec">No cheers yet</p>';
    return corner() + '<div class="sf"><p class="t-sign"><span class="neon hum" data-t="The night so far" style="--glow:var(--enc-phase-accent)">The night so far</span></p><div class="sfrow">' +
      '<div class="tcard"><h2>Songs sung</h2><p class="stat">' + r.songs + '</p><p class="t-body t-sec">' + (r.songs ? 'by ' + r.singers + (r.singers === 1 ? ' singer' : ' singers') : 'The first is still to come') + '</p></div>' +
      '<div class="tcard hot" style="flex-direction:column;align-items:stretch"><h2>Loudest so far</h2>' + loud + '</div>' +
      '<div class="tcard"><h2>Cheers tonight</h2><p class="stat">' + r.cheers + '</p><p class="t-body t-sec">and counting</p></div></div>' +
      (nx ? '<div class="sfnext"><p class="t-body t-sec">Up next</p>' + chip(nx.who, { with: nx.with }) + '<p class="t-body">' + esc(S[nx.song].t) + '</p>' + '<div class="rnrow" data-rnrow></div>' + '</div>' : '') + '</div>';
  };
  // The highlight reel: only cards with something true to say (no duet card without a duet)
  function reelCards() {
    var r = rc(), out = [];
    out.push(function () { return '<div class="tcard pink"><h2>Songs sung</h2><p class="stat">' + r.songs + '</p><p class="t-body t-sec">by ' + r.singers + ' singers, ' + r.people + ' people here</p></div>'; });
    if (r.loud && r.loud.cheers) out.push(function () { return '<div class="tcard hot" style="flex-direction:column"><h2>Loudest moment</h2><p class="t2">' + esc(S[r.loud.song].t) + '</p><div class="chips-row">' + chip(r.loud.who, { with: r.loud.with }) + '<p class="t-body t-sec num">' + cheeredBy(r.loud.cheers) + '</p></div></div>'; });
    var duet = r.duets.slice().sort(function (a, b) { return b.cheers - a.cheers; })[0];
    if (duet) out.push(function () { return '<div class="tcard lilac"><h2>Best duet</h2><p class="t2">' + esc(S[duet.song].t) + '</p><div class="chips-row">' + chip(duet.who) + chip(duet.with) + '</div></div>'; });
    if (r.firsts.length) out.push(function () { return '<div class="tcard"><h2>First time on the mic</h2><div class="chips-row">' + r.firsts.map(function (x) { return chip(x); }).join('') + '</div><p class="t-body t-sec">Welcome to the club.</p></div>'; });
    out.push(function () { return '<div class="tcard"><h2>Cheers tonight</h2><p class="stat">' + r.cheers + '</p><p class="t-body t-sec">Every cheer is one person, once a song.</p></div>'; });
    out.push(function () { return '<div class="tcard pink"><p class="t-hero"><span class="neon" data-t="Thanks for singing" style="--glow:var(--enc-color-accent-primary)">Thanks for singing</span></p><p class="t-name">Your night is on your phone.</p><p class="t-body t-sec">Guests who chose to stay private aren\'t named here.</p></div>'; });
    return out;
  }
  R['T-12'] = function (v) {
    var REEL = reelCards(), k = v === 'end' ? REEL.length - 1 : Math.min(st.reel || 0, REEL.length - 1);
    return '<div class="fin"><p class="t-sign"><span class="neon" data-t="What a night" style="--glow:var(--enc-phase-accent)">What a night</span></p><div class="reel" data-reel>' + REEL[k]() + '</div>' +
      '<div class="rowwrap"><div class="pips" role="img" aria-label="Card ' + (k + 1) + ' of ' + REEL.length + '">' + REEL.map(function (_, x) { return '<i class="' + (x === k ? 'on' : '') + '"></i>'; }).join('') + '<span class="t-body t-sec num">' + (k + 1) + ' of ' + REEL.length + '</span></div><div class="rnrow" data-rnrow></div></div></div>';
  };
  R['T-13'] = function () {
    var n = st.now, s = n && S[n.song];
    return '<span class="copychip tag quiet">' + ic('screen') + 'Kitchen tablet - Up next board</span><div class="bd"><div class="l">' +
      (n ? '<div class="tcard nowcard" style="--c:' + col(n.who) + '"><h2>Now singing</h2>' + chip(n.who, { with: n.with, cls: 'lit' }) + '<p class="t2">' + esc(s.t) + '</p><p class="t-body t-sec">' + esc(s.a) + '</p><div class="prog" data-prog style="--p:' + st.pos + '"><i></i></div></div>' : '<div class="tcard"><h2>The mic is free</h2><p class="t-body t-sec">Pick a song on your phone.</p></div>') +
      '<div class="joinrow"><div class="qrplate mid">' + QR + '</div><div><p class="t-name t-sec">Join at ' + HOST + '</p><p class="rcode">' + CODE + '</p></div></div></div>' +
      '<div class="tcard"><h2>Up next</h2><div class="qlist">' + (st.queue.length ? st.queue.slice(0, 5).map(function (e, k) { return qrow(e, k + 1); }).join('') : '<p class="t-body t-sec">Nobody yet.</p>') + '</div>' + boxLine() + '</div></div>';
  };
  R['T-14'] = function (v) {
    return '<span class="copychip tag quiet">' + ic('screen') + 'Words only</span>' + (v === 'drift' ? '<span class="syncchip tag info"><span class="spin" aria-hidden="true"></span>Catching up with the song...</span>' : '') +
      '<div class="wo"><div class="lys" data-lys>' + lysHTML() + '</div></div>';
  };
  // T-15 and T-16 are hands-off (R4C-18): a sofa screen has no pointer, so the fix is on a phone (Room > Screens).
  // T-15 names who did it (R4C-15), never "the host" unless one exists.
  R['T-15'] = function (v) {
    var many = v === 'toomany', by = actor(st.hostId || 'sam');
    return '<div class="cen state" style="--ic:' + (many ? 'var(--enc-color-status-warn-fg)' : 'var(--enc-color-text-secondary)') + '">' + ic('screen', 'icon') +
      '<h1 class="t-hero">' + (many ? 'Too many screens are open' : 'This screen was taken out') + '</h1><p class="t-body t-sec">' +
      (many ? 'This party already shows on 3 screens. Close one from a phone: Room > Screens. This one opens by itself when there\'s room.'
        : esc(nm(by)) + ' took this screen out of the party. To let it back in, use a phone: Room > Screens.') +
      '</p></div>';
  };
  R['T-16'] = function (v) {
    return '<div class="lost"><div class="l state" style="--ic:var(--enc-color-status-info-fg)">' + ic('wifi', 'icon') + '<h1 class="t-hero">Can\'t reach the box</h1>' +
      '<p class="t-body t-sec">The TV lost its connection to the box. It\'s trying again by itself, and phones already in the party stay in.</p>' +
      '<p class="retry" data-retry aria-live="polite"><span class="spin" aria-hidden="true"></span><span class="num">' + (v === 'now' ? 'Trying again now...' : 'Trying again in 5 s') + '</span></p>' +
      '<p class="t-body t-sec">Still stuck? Reload the TV from a phone: Room > Screens.</p></div>' +
      '<div class="qcol"><div class="qrplate mid">' + QR + '</div><p class="t-name t-sec">Join at ' + HOST + '</p><p class="rcode">' + CODE + '</p></div></div>';
  };

  /* T-06 is a band over whatever is showing */
  var BANDS = {
    // Roles model: anyone can skip or pause when there's no host, so the band names who did it (the phone's wording)
    // R4C-11: the band says who skipped, with their chip only; the hero already says who's next
    skipped: { k: 'info', i: 'skip', h: function () { return chip(actor(st.bandBy), { cls: 'inl' }) + ' skipped the song'; } },
    // R4C-13: no promise of when it comes back
    paused: { k: 'warn', i: 'pause', h: function () { return 'Paused by ' + chip(actor(st.bandBy), { cls: 'inl' }); }, sticky: true },
    // R4C-01: the owner's one sentence; the singer stays in the line
    failed: { k: 'err', i: 'alert', t: function () { return failText(failE().who); } },
    back: { k: 'info', i: 'check', t: function () { return 'Connected again.'; }, ms: 2000 },
    last: { k: 'lilac', i: 'moon', t: function () { return 'Last call: the next song is the last of the night.'; } }
  };
  function bandHTML() {
    if (!st.band) return '';
    var b = BANDS[st.band], w = b.who && b.who();
    return '<div class="band ' + b.k + '" role="status">' + ic(b.i) + '<span>' + (b.h ? b.h() : esc(b.t())) + '</span>' + (w ? chip(w) : '') + '</div>';
  }

  /* ---------- Room-action notices (roles model: docs/roles-and-admin.md sections 2 and 6) ----------
   * With no host, any guest can use the room controls. Each action gets Undo on that person's phone, and the TV
   * names who did it, so the room knows. Wording is the phone's "On the TV:" line (prototypes/app/client/app.js):
   * {a} is drawn as the actor's singer chip (colour plus name), {b} is the person it was done to, {w} the thing.
   * [text, undo on that phone?, second line]. The undo flag no longer draws anything on the TV (R2-23): the Undo is on
   * that person's phone. Pause is not here: it's the sticky T-06 band, which names who paused. */
  var NOTE = {
    skip: ['{a} skipped the song', 1], play: ['{a} pressed play', 1], restart: ['{a} restarted the song', 1],
    up: ['{a} moved {b}\'s song up', 1], out: ['{a} took {b}\'s song out', 1],
    order: ['{a} changed the order', 1], remove: ['{a} removed {b}', 1], feature: ['{a} featured {w}', 1],
    crate: ['{a} deleted the {w} crate', 1], phase: ['{a} switched to {w}', 1],
    host: ['{a} is the host', 1], hostnow: ['{a} is the host now', 0], lock: ['{a} locked {w}', 1], lockall: ['{a} locked everything', 1],
    release: ['Room controls are open to everyone', 1, '{a} stopped being host'],
    quiet: ['Room controls are open again', 0, '{a}\'s phone went quiet'],
    endnight: ['{a} ended the night', 0],
    // Sam saves their song for the last of the night (party.js notices), so Kai's turn comes first
    later: ['{a} saved their song for last', 1],
    // Owner decision 3: only the host or the box's admin can hide a box notice for the room
    hidebox: ['{a} hid the box notice for the room', 0]
  };
  var NOTE_W = { feature: 'Belters', crate: 'Duets', phase: 'Late night', lock: 'Skip' };
  var NOTE_MS = 4000; // about 4 s on screen (shorter than the phone's 5 s toast: the TV only reports)
  var noteN = 0, freshNote = 0;
  function fill(t, n) {
    return t.split(/(\{[abw]\})/).map(function (x) {
      if (x === '{a}') return chip(n.by, { cls: 'inl' });
      if (x === '{b}') return esc(nm(n.b));
      if (x === '{w}') return esc(n.w);
      return esc(x);
    }).join('');
  }
  function noteHTML(n) {
    var d = NOTE[n.type], lead = /^\{a\}/.test(d[0]) ? '' : ic('host', 'lead');
    return '<div class="note' + (n.id === freshNote ? ' in' : '') + '" style="--c:' + col(n.by) + '">' + lead +
      '<span class="tx">' + fill(d[0], n) + '</span>' + (d[2] ? '<span class="sub">' + fill(d[2], n) + '</span>' : '') +
      // R2-23: no "Undo on <name>'s phone" on the room screen: it's for one person, and their phone already has the Undo
      '</div>';
  }
  // mode 'mid' (T-04 top band) or 'row' (between songs: it takes over the screen's own bottom row while it's up, so
  // it never covers anything: Who's here on T-02, Then / Up next on T-03, T-09, T-11, the live line on T-01, the last
  // line on T-05 and T-10, the card count on T-12). One line: the newest notice; the others stack up behind it as "+N more".
  // Setup, error and second screens (T-07, T-08, T-13 to T-16) show none; a notice still live shows on the next screen.
  function notesHTML(mode) {
    var all = st.notes; if (!all.length) return '';
    var shown = all.slice(-1), more = all.length - shown.length;
    return '<div class="rn ' + mode + '" role="status">' + shown.map(noteHTML).join('') + (more > 0 && mode !== 'mid' ? '<span class="more num">+' + more + ' more</span>' : '') + '</div>'; // R2-23: mid-song, the newest notice only
  }
  function paintNotes() {
    var root = surfaces.main, top = root.querySelector('[data-rn]'), row = root.querySelector('[data-rnrow]');
    if (top) top.innerHTML = notesHTML('mid');
    if (row) { row.innerHTML = notesHTML('row'); row.parentNode.classList.toggle('noted', !!st.notes.length); }
    freshNote = 0;
    fitRows(root);
  }
  // The host chip: hidden when there's no host (that's the default, so it says nothing), "Alex is host" when there is,
  // with a lock when anything is locked. Inline on T-04 (bottom band) and T-02 (Who's here row); else bottom right.
  var NOHOST = { 'T-07': 1, 'T-08': 1, 'T-12': 1, 'T-15': 1, 'T-16': 1 }; // setup, errors, and the finale
  function hostHTML() {
    if (!st.hostId) return '';
    var lk = st.lockAll || st.locks.length;
    // R4C-24: between songs (T-02) the lock is said in words beside the padlock; mid-song the padlock is enough
    var said = st.lockAll ? 'Everything is locked' : st.locks.join(', ') + ' locked', words = lk && st.screen === 'T-02';
    return '<span class="hostchip" style="--c:' + col(st.hostId) + '">' + ic('host') + '<i>' + esc(nm(st.hostId)[0]) + '</i><span><b>' + esc(nm(st.hostId)) + '</b> is host</span>' +
      (lk ? ic('lock', 'lk') + '<span class="' + (words ? 'lkw' : 'vh') + '">' + esc(said) + '</span>' : '') + '</span>';
  }
  function paintHost() {
    var root = surfaces.main, inl = root.querySelector('[data-hostslot]'), slot = root.querySelector('.hostslot'), h = hostHTML();
    if (inl) inl.innerHTML = h;
    if (slot) slot.innerHTML = inl || NOHOST[st.screen] ? '' : h;
    // R4C-26: in T-04's bottom band the host chip gives way (it's in Who's here too) when Next up's title would get under 8 em
    var nt = root.querySelector('.lyfoot .nextup .st');
    if (inl && h && nt && root.querySelector('.lyfoot')) { var em = parseFloat(getComputedStyle(nt).fontSize); if (nt.clientWidth < em * 8 && nt.scrollWidth > nt.clientWidth) inl.innerHTML = ''; }
    fitRows(root);
  }
  function dropNote(id) { st.notes = st.notes.filter(function (n) { return n.id !== id; }); paintNotes(); }
  // A room action: change who's host when it's a host action, then show its notice (or the named pause band)
  function act(type, o) {
    o = o || {};
    var by = o.by || st.hostId || 'sam', nx = st.queue.filter(function (e) { return e.who !== by; })[0];
    if (type === 'pause') { st.bandBy = by; setBand('paused'); return; }
    if (type === 'host' || type === 'hostnow') { st.hostId = by; if (type === 'host') { st.locks = []; st.lockAll = false; } }
    if (type === 'lock') { st.hostId = st.hostId || by; if (st.locks.indexOf(o.w || 'Skip') < 0) st.locks.push(o.w || 'Skip'); }
    if (type === 'lockall') { st.hostId = st.hostId || by; st.lockAll = true; }
    if (type === 'release' || type === 'quiet') { st.hostId = null; st.locks = []; st.lockAll = false; }
    var n = { id: ++noteN, type: type, by: by, b: o.b || (nx ? nx.who : 'jo'), w: o.w || NOTE_W[type] || '', sticky: !!o.sticky };
    st.notes.push(n); freshNote = n.id;
    paintNotes(); paintHost();
    if (st.screen === 'T-02') rerenderHere();
    if (!n.sticky) at(NOTE_MS, function () { dropNote(n.id); }, 'note');
  }
  // The HOST label on Who's here follows the host, so redraw that row when the host changes
  function rerenderHere() {
    var row = surfaces.main.querySelector('.lb .here'); if (!row) return;
    var t = document.createElement('div'); t.innerHTML = hereRow(); row.replaceWith(t.firstChild); paintNotes(); paintHost();
  }
  // #T-04/notice and #T-02/notice: three actions in a row, held on screen so the stack can be looked at
  function seedNotes() {
    cancel('note'); st.notes = []; st.hostId = null; st.locks = []; st.lockAll = false;
    act('skip', { by: 'sam', sticky: true }); act('host', { by: 'alex', sticky: true }); act('lock', { by: 'alex', w: 'Skip', sticky: true });
    freshNote = 0;
  }
  function setBand(kind) {
    st.band = kind; cancel('band');
    $$('.bandslot').forEach(function (el) { el.innerHTML = bandHTML(); });
    $$('.tvs .scene').forEach(function (el) { el.classList.toggle('banded', !!kind); });
    if (kind && !BANDS[kind].sticky) at(BANDS[kind].ms || tok('toast'), function () { setBand(null); }, 'band');
  }

  /* ---------- Screen list (docs/screens.md order, grouped by area) ---------- */
  var SCREENS = [
    ['Setting up', [
      ['T-07', 'Tap for sound', 'P0', [['', 'Tap for sound']]],
      ['T-08', 'Test screen', 'P1', [['', 'Tone and size check']]],
      ['T-01', 'Attract', 'P0', [['', 'Scan to sing'], ['joined', 'Someone joins'], ['waiting', 'Waiting for the box'], ['expired', 'Code expired'], ['full', 'Room full']]]]],
    ['Between songs', [
      ['T-02', 'Lobby / between songs', 'P0', [['', 'Next up'], ['empty', 'Up for grabs'], ['open', 'Open duet'], ['notice', 'Room notices'], ['join', 'Someone joins'], ['held', 'Songs on hold'], ['nospace', 'Box nearly full']]],
      ['T-10', 'Featured crate', 'P1', [['', 'Belters']]],
      ['T-11', 'So far', 'P1', [['', 'The night so far']]],
      ['T-09', 'Phase change', 'P1', [['warmup', 'Warm-up'], ['peak', 'Peak'], ['late', 'Late night']]]]],
    ['Singing', [
      ['T-05', 'Song being made', 'P1', [['', 'Getting ready'], ['error', 'It failed']]],
      ['T-03', 'Singer intro', 'P0', [['', 'One singer'], ['duet', 'Duet'], ['room', 'Everyone\'s up'], ['last', 'Last song']]],
      ['T-04', 'Mid-song lyric stage', 'P0', [['', 'Singing'], ['soon', 'Last 20 s: get ready'], ['duet', 'Duet'], ['wave', 'Cheer wave'], ['paused', 'Paused'], ['instrumental', 'Instrumental'], ['nolyrics', 'No lyrics'], ['notice', 'Room notice'], ['slow', 'Slow network']]],
      ['T-06', 'Notice band', 'P0', [['skipped', 'Skipped'], ['paused', 'Paused'], ['failed', 'Couldn\'t play']]]]],
    ['Second screens', [
      ['T-13', 'Copy: Up next board', 'P1', [['', 'Kitchen board']]],
      ['T-14', 'Copy: Words only', 'P1', [['', 'Words only'], ['drift', 'Out of sync']]],
      ['T-15', 'Copy: shut out', 'P1', [['removed', 'Removed'], ['toomany', 'Too many']]]]],
    ['When things break', [
      ['T-16', 'TV can\'t reach the box', 'P0', [['', 'Retrying'], ['now', 'Trying now']]]]],
    ['End of the night', [
      ['T-12', 'Finale', 'P1', [['', 'Highlight reel'], ['end', 'Thanks for singing']]]]]
  ];
  var META = {};
  SCREENS.forEach(function (g) { g[1].forEach(function (s) { META[s[0]] = { id: s[0], name: s[1], pri: s[2], vars: s[3], area: g[0] }; }); });

  /* ---------- Painting a surface ---------- */
  var surfaces = { main: $('#scrMain'), copy: $('#scrCopy') };
  var paintId = { main: 0, copy: 0 };
  function sceneFor(id, v) {
    // R4C-13: one paused render (T-04/paused: no beat dots). A skip shows T-02 without "Nice one".
    if (id === 'T-06') {
      var base = v === 'paused' ? 'T-04' : 'T-02';
      return { html: R[base](v === 'failed' ? '' : v), base: base };
    }
    return { html: R[id](v), base: id };
  }
  function paint(key, id, v, animate) {
    var root = surfaces[key], my = ++paintId[key];
    var sc = sceneFor(id, v);
    function make() {
      if (my !== paintId[key]) return;
      root.innerHTML = '<div class="scene' + (animate && !RM() ? ' in' : '') + (st.band ? ' banded' : '') + '" data-screen="' + id + '">' + sc.html + '</div><div class="bandslot">' + bandHTML() + '</div><div class="fx" aria-hidden="true"></div>' +
        (key === 'main' ? '<div class="hostslot"></div>' : '');
      refreshLyrics();
      if (key === 'main') { paintNotes(); paintHost(); }
      fitRows(root);
    }
    var old = root.querySelector('.scene');
    if (old && animate && !RM()) { old.classList.add('out'); setTimeout(make, tok('power-down')); } else make();
  }
  function copyScreen() {
    var m = st.copy;
    if (!m) return null;
    if (st.offline) return ['T-16', ''];
    return { board: ['T-13', ''], words: ['T-14', ''], drift: ['T-14', 'drift'], removed: ['T-15', 'removed'], toomany: ['T-15', 'toomany'] }[m];
  }
  function paintCopy(animate) {
    var c = copyScreen();
    $('#copyFrame').hidden = !c;
    if (c) paint('copy', c[0], c[1], animate);
    else surfaces.copy.innerHTML = '';
  }

  /* ---------- Going to a screen ---------- */
  function show(id, v, o) {
    o = o || {};
    v = v || '';
    var prev = st.screen;
    cancel('scene');
    if (!o.keepFail) cancel('fail');
    // R4C-12: T-05/error says it in the hero, so no band repeats it there
    var band = id === 'T-06' ? (v || 'skipped') : id === 'T-04' && v === 'paused' ? 'paused' : o.keepBand ? st.band : null;
    if (id === 'T-06' && v === 'failed' && !st.demo) st.picking = failE().who;
    // Box problem states (R4C-03): the route turns it on; leaving to another T-02 state turns a route-set one off
    if (id === 'T-02' && (v === 'held' || v === 'nospace')) { st.box = v === 'held' ? 'maker' : 'storage'; st.boxHidden = false; st.boxRoute = true; }
    else if (st.boxRoute && !o.keepBox) { st.box = null; st.boxRoute = false; }
    if (band !== st.band) setBand(band);
    if (id === 'T-09' && v) setPhase(v);
    // The notice states hold three notices on screen; leaving them clears the held ones
    if (v === 'notice') seedNotes(); else if (st.notes.some(function (n) { return n.sticky; })) st.notes = st.notes.filter(function (n) { return !n.sticky; });
    // A forced duet or solo takes its whole moment from the shared script, so Next up names who the phone names then
    if (id === 'T-04' && v === 'duet' && !(st.now && st.now.with)) { if (CROWD) st.now = CROWD_DUET; else useMoment('duet'); }
    // A song stage with nobody singing (e.g. #T-06/paused at ?at=late) borrows Theo's song, as T-04 always has
    if ((id === 'T-04' || id === 'T-14' || id === 'T-06' && v === 'paused') && !st.now) st.now = { who: 'theo', song: 'mr-brightside' };
    if (id === 'T-04' && v !== 'duet' && v !== 'wave' && v !== 'soon' && st.now.with && !o.keepSong && st.moment !== Q.get('at')) useMoment(CROWD ? st.moment : 'theo');
    // Someone joins (T-02): the newest arrival is the newcomer; at 13 or more their name shows beside their bubble
    if (id === 'T-02' && v === 'join' || id === 'T-01' && v === 'joined' && !st.newcomer) st.newcomer = st.here[st.here.length - 1];
    st.screen = id; st.v = v;
    paint('main', id, v, o.animate !== false && prev !== id);
    paintCopy(false);
    enter(id, v, o);
    syncChrome(); syncHostSeg();
  }
  function rerender() { paint('main', st.screen, st.v, false); paintCopy(false); enter(st.screen, st.v, { again: true }); }

  // Per-screen life: what keeps each screen moving while it's up (never static between songs)
  function enter(id, v, o) {
    if (id === 'T-01' && v === 'joined' && st.newcomer && !st.demo) at(2000, function () { show('T-01', '', { animate: false }); });
    // An expired code: the TV gets a new one by itself (DESIGN.md QR block), so the sofa never has to act
    if (id === 'T-01' && v === 'expired' && !st.demo) at(4000, function () { show('T-01', '', { animate: false }); });
    if (id === 'T-02' || id === 'T-06' && v !== 'paused') rotateIdeas();
    if (id === 'T-02' && v === 'join') at(2000, settleJoin);
    if (id === 'T-03') countdown(5);
    if ((id === 'T-04' || id === 'T-06' && v === 'paused') && !o.noSong) {
      if (v === 'paused' || id === 'T-06') return;
      if (v === 'instrumental' || v === 'nolyrics') { tickProgress(); return; }
      if (v === 'wave') at(300, function () { cheerWave(12); });
      if (v === 'soon') { if (!st.demo) holdEnd(); return; }
      if (!st.demo) loopSong();
    }
    if (id === 'T-14' && !st.demo) loopSong();
    if (id === 'T-12' && v !== 'end') reel(st.demo ? 0 : st.reel || 0, !st.demo);
    if (id === 'T-16') retry(5);
    if (id === 'T-05' && v !== 'error' && !st.demo) at(6000, function () { show('T-05', 'error', { animate: false }); });
  }
  // After the join moment the row settles: the newcomer's name fades from beside their bubble (or their chip stops glowing)
  function settleJoin() {
    $$('[data-bubname]').forEach(function (el) { el.classList.add('out'); setTimeout(function () { el.remove(); }, RM() ? 0 : tok('ui')); });
    $$('.here .new').forEach(function (el) { el.classList.remove('new'); });
    st.newcomer = null;
  }
  function rotateIdeas() {
    at(6000, function () {
      $$('[data-rotate]').forEach(function (box) {
        var kids = [].slice.call(box.children), on = kids.findIndex(function (k) { return !k.hidden; });
        kids.forEach(function (k, x) { k.hidden = x !== (on + 1) % kids.length; });
      });
      rotateIdeas();
    });
  }
  function countdown(n) {
    $$('[data-count]').forEach(function (el) { el.textContent = n > 0 ? 'Starting in ' + n : 'Here we go'; });
    if (n > 0) at(1000, function () { countdown(n - 1); });
    else if (!st.demo) at(2000, function () { countdown(5); });
  }
  // Manual jumps loop the song from the line on show, so the TV is never frozen
  function loopSong(from) { from = from == null ? Math.max(0, st.lyric.i) : from; playLines(from, lines().length - 1, function () { if (!st.demo) loopSong(0); }); }
  // The 'Last 20 s' state holds on the song's last line, so the Get ready cue stays up to look at
  function holdEnd() { var e = lines().length - 1; playLines(e, e, holdEnd); }
  function tickProgress() { at(1000, function () { st.pos = Math.min(0.98, st.pos + 0.004); refreshLyrics(); tickProgress(); }); }
  function reel(k, loop) {
    var REEL = reelCards();
    k = Math.min(k, REEL.length - 1); st.reel = k;
    $$('[data-reel]').forEach(function (el) { el.innerHTML = REEL[k](); el.firstChild.classList.add('fade'); });
    $$('.fin .pips').forEach(function (el) {
      el.setAttribute('aria-label', 'Card ' + (k + 1) + ' of ' + REEL.length);
      $$('i', el).forEach(function (d, x) { d.className = x === k ? 'on' : ''; });
      $('span', el).textContent = (k + 1) + ' of ' + REEL.length;
    });
    if (k < REEL.length - 1) at(5000, function () { reel(k + 1, loop); });
    else if (loop) at(8000, function () { reel(0, loop); });
  }
  function retry(n) {
    $$('[data-retry] .num').forEach(function (el) { el.textContent = n > 0 ? 'Trying again in ' + n + ' s' : 'Trying again now...'; });
    at(1000, function () { retry(n > 0 ? n - 1 : 5); });
  }

  /* ---------- Cheers ---------- */
  var recent = [];
  // A cheer from someone here who isn't singing. The count is people (party.js): a second cheer from the same person
  // still floats up, but adds nobody to the count, so it never passes the people in the room.
  function cheer(id, rx) {
    var pool = st.here.filter(function (x) { return !singing(x); });
    if (!pool.length) return;
    if (!id || pool.indexOf(id) < 0) id = pool[Math.floor(Math.random() * pool.length)];
    rx = rx || ['clap', 'fire', 'love', 'star', 'again'][Math.floor(Math.random() * 5)];
    if (st.names.indexOf(id) < 0) { st.cheers++; st.total++; }
    st.names = st.names.filter(function (x) { return x !== id; }).concat([id]);
    $$('[data-wave]').forEach(function (el) { el.outerHTML = waveHTML(); });
    $$('[data-wave]').forEach(function (el) { if (!RM()) el.classList.add('bump'); });
    var p = html.dataset.phase;
    if (RM() || p === 'late') return; // late night: count only; reduced motion: the counter steps up instead
    var fx = $('#scrMain .fx');
    if (!fx) return;
    // Floating named cheers pop in the top band, between the song title and the cheer pill, and drift up off the
    // stage: never over the lyrics (the full-width lyric stage has no side booth any more)
    // Floating cheers use 3 lanes, one cheer per lane at a time, so two never cover each other; when all 3 are busy
    // the count and the sparks still go up, but no extra name floats
    var lane = [0, 1, 2].filter(function (l) { return !fx.querySelector('.fl[data-lane="' + l + '"]'); })[0];
    var x = 30 + (lane == null ? 1 : lane) * 17;
    if (lane != null) {
    var f = document.createElement('span');
    f.dataset.lane = lane;
    f.className = 'fl top'; f.style.left = x + '%'; f.style.setProperty('--c', col(id));
    f.innerHTML = '<i>' + esc(nm(id)[0]) + '</i>' + esc(nm(id)) + ' - ' + REACT[rx][0] + ic(REACT[rx][1]);
    f.addEventListener('animationend', function () { f.remove(); });
    fx.appendChild(f);
    }
    var nsp = p === 'warmup' ? 6 : 10;
    for (var k = 0; k < nsp; k++) {
      // Sparks burst upward only (a half circle), so they stay in the top band
      var sp = document.createElement('span'), a = Math.PI + (k / (nsp - 1)) * Math.PI, r = 40 + Math.random() * 40;
      sp.className = 'sp'; sp.style.left = 'calc(' + x + '% + var(--enc-space-3xl))'; sp.style.top = 'calc(var(--padY) + var(--enc-space-3xl) * .6)';
      sp.style.setProperty('--c', col(ALL[k % ALL.length]));
      sp.style.setProperty('--dx', 'calc(var(--enc-space-base) * ' + (Math.cos(a) * r / 16).toFixed(2) + ')');
      sp.style.setProperty('--dy', 'calc(var(--enc-space-base) * ' + (Math.sin(a) * r / 16).toFixed(2) + ')');
      sp.addEventListener('animationend', function () { this.remove(); });
      fx.appendChild(sp);
    }
    var now = Date.now(); recent = recent.filter(function (t) { return now - t < 3000; }); recent.push(now);
  }
  function cheerWave(n) {
    var gap = Math.min(150, Math.floor(1000 / Math.max(1, n))); // R2-24, TV motion budget (DESIGN.md): a burst spreads over at most 1 s
    for (var k = 0; k < n; k++) (function (k) { at(k * gap, function () { cheer(); }); })(k);
    if (html.dataset.phase !== 'peak') return; // the wave is a peak-only move (DESIGN.md night phases)
    // The wave lives in the top band: the cheer pill grows for 1.5 s. It never covers the lyrics.
    at(n * gap + 100, function () {
      st.waveBig = true; $$('[data-wave]').forEach(function (el) { el.outerHTML = waveHTML(); });
      at(1500, function () { st.waveBig = false; $$('[data-wave]').forEach(function (el) { el.outerHTML = waveHTML(); }); });
    });
  }

  /* ---------- Phase ---------- */
  function setPhase(p, snap) {
    if (snap) { html.classList.add('snap'); requestAnimationFrame(function () { requestAnimationFrame(function () { html.classList.remove('snap'); }); }); }
    html.dataset.phase = p;
    $$('#phase button').forEach(function (b) { b.setAttribute('aria-checked', String(b.dataset.phase === p)); });
  }

  /* ---------- Dev panel and jump list ---------- */
  var jump = $('#jump'), list = $('#jumplist');
  jump.innerHTML = SCREENS.map(function (g) {
    return '<optgroup label="' + esc(g[0]) + '">' + g[1].map(function (s) { return '<option value="' + s[0] + '">' + s[0] + ' - ' + esc(s[1]) + '</option>'; }).join('') + '</optgroup>';
  }).join('');
  list.innerHTML = SCREENS.map(function (g) {
    return '<div class="grp"><h3>' + esc(g[0]) + '</h3><ul>' + g[1].map(function (s) {
      return '<li><a href="#' + s[0] + '" data-id="' + s[0] + '"><code>' + s[0] + '</code><span>' + esc(s[1]) + '</span><span class="pri ' + s[2].toLowerCase() + '">' + s[2] + '</span></a></li>';
    }).join('') + '</ul></div>';
  }).join('');
  function syncChrome() {
    var m = META[st.screen];
    jump.value = st.screen;
    $$('#jumplist a').forEach(function (a) { a.setAttribute('aria-current', String(a.dataset.id === st.screen)); });
    var vb = $('#varBox');
    vb.hidden = m.vars.length < 2;
    $('#varLab').textContent = 'States of ' + m.id;
    $('#vars').innerHTML = m.vars.map(function (x) { return '<button type="button" data-v="' + x[0] + '" aria-pressed="' + String((st.v || (m.id === 'T-09' ? html.dataset.phase : m.vars[0][0])) === x[0]) + '">' + esc(x[1]) + '</button>'; }).join('');
    if (!st.demo) $('#nowline').textContent = m.id + ' - ' + m.name + (st.v ? ' - ' + (m.vars.find(function (x) { return x[0] === st.v; }) || [0, st.v])[1] : '');
    var h = '#' + st.screen + (st.v ? '/' + st.v : '');
    if (!st.demo && location.hash !== h) history.replaceState(null, '', h + '');
  }
  function fromHash() {
    var h = location.hash.slice(1).split('/');
    if (META[h[0]]) { stopDemo(); show(h[0], h[1] || ''); return true; }
    return false;
  }
  window.addEventListener('hashchange', fromHash);
  jump.addEventListener('change', function () { stopDemo(); show(jump.value, ''); });
  $('#vars').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) { stopDemo(); show(st.screen, b.dataset.v, { animate: false }); } });
  $('#phase').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    setPhase(b.dataset.phase); if (st.screen === 'T-09') st.v = b.dataset.phase; rerender(); syncChrome();
  });
  $('#speed').value = String(clock.speed);
  $('#speed').addEventListener('change', function () { clock.speed = +this.value; });
  $('.side').addEventListener('click', function (e) {
    var b = e.target.closest('[data-act]'); if (!b) return;
    var a = b.dataset.act;
    if (a === 'cheer' || a === 'wave') {
      if (st.screen !== 'T-04') { stopDemo(); show('T-04', ''); at(tok('power-down') + 300, function () { a === 'wave' ? cheerWave(12) : cheer(); }); }
      else if (a === 'wave') cheerWave(12); else cheer();
    }
    if (a === 'fail') { stopDemo(); failSong(); }
    if (a === 'offline') toggleOffline();
    // Box problems (owner decision 3): shown to the room; the host (or, with no host, Ruth the admin) can hide one
    if (a === 'maker' || a === 'storage') { var k = a === 'maker' ? 'maker' : 'storage'; st.box = st.box === k ? null : k; st.boxHidden = false; st.boxRoute = false; syncBoxBtns(); rerender(); }
    if (a === 'hidebox' && st.box && !st.boxHidden) { st.boxHidden = true; rerender(); act('hidebox', { by: st.hostId || D.admin }); }
    if (a === 'copy') { st.copy = st.copy ? null : 'board'; b.setAttribute('aria-pressed', String(!!st.copy)); $('span', b).textContent = st.copy ? 'Remove the second screen' : 'Add a second screen'; $('#copyCtl').hidden = !st.copy; setCopyMode('board'); }
  });
  // Dev: fire any room action. The actor is the host when there is one, else Sam (the phone's guest).
  var ACTS = [['skip', 'Skip'], ['pause', 'Pause'], ['play', 'Play'], ['restart', 'Restart'], ['up', 'Move up'],
    ['out', 'Take a song out'], ['order', 'Change order'], ['remove', 'Remove someone'], ['feature', 'Feature a crate'], ['crate', 'Delete a crate'],
    ['phase', 'Switch phase'], ['host', 'Take host'], ['hostnow', 'Hand over host'], ['lock', 'Lock Skip'], ['lockall', 'Lock everything'],
    ['release', 'Release host'], ['quiet', 'Host goes quiet'], ['endnight', 'End the night'], ['burst', '3 at once']];
  $('#rnBtns').innerHTML = ACTS.map(function (x) { return '<button type="button" data-ra="' + x[0] + '">' + esc(x[1]) + '</button>'; }).join('');
  $('#rnBtns').addEventListener('click', function (e) {
    var b = e.target.closest('[data-ra]'); if (!b) return;
    var k = b.dataset.ra;
    if (k === 'burst') { act('skip', { by: 'sam' }); act('up', { by: 'priya', b: 'jo' }); act('host', { by: 'alex' }); }
    else if (k === 'host') act('host', { by: 'alex' });
    else if (k === 'hostnow') act('hostnow', { by: 'priya' });
    else if (k === 'release' || k === 'quiet') act(k, { by: st.hostId || 'alex' });
    else if (k === 'lock' || k === 'lockall') act(k, { by: st.hostId || 'alex' });
    else if (k === 'pause') { if (st.band === 'paused') { setBand(null); act('play'); } else act('pause'); }
    else act(k);
    syncHostSeg();
  });
  // Headcount stress: each is its own moment of the shared data, loaded by URL (its extra guests only exist there)
  $('#crowd').innerHTML = [['', 'Normal'], ['crowd3', '3 here'], ['crowd8', '8 here'], ['crowd13', '13 here'], ['crowd20', '20 here']].map(function (x) {
    var q = new URLSearchParams(location.search); if (x[0]) q.set('at', x[0]); else q.delete('at');
    return '<button type="button" aria-pressed="' + String((Q.get('at') || '') === x[0]) + '" data-href="?' + q + location.hash + '">' + x[1] + '</button>';
  }).join('');
  $('#crowd').addEventListener('click', function (e) { var b = e.target.closest('[data-href]'); if (b) location.href = b.dataset.href; });
  function syncHostSeg() {
    var v = !st.hostId ? 'none' : st.lockAll || st.locks.length ? 'lock' : 'host';
    $$('#hostSeg button').forEach(function (x) { x.setAttribute('aria-checked', String(x.dataset.host === v)); });
  }
  $('#hostSeg').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    var v = b.dataset.host;
    st.hostId = v === 'none' ? null : 'alex'; st.locks = v === 'lock' ? ['Skip'] : []; st.lockAll = false;
    paintHost(); if (st.screen === 'T-02') rerenderHere(); syncHostSeg();
  });
  function setCopyMode(m) {
    if (st.copy) st.copy = m;
    $$('#copyMode button').forEach(function (x) { x.setAttribute('aria-checked', String(x.dataset.mode === m)); });
    paintCopy(true);
    if (st.copy === 'words' || st.copy === 'drift') { if (st.screen !== 'T-04' && st.screen !== 'T-14' && !st.demo) { show('T-04', ''); } }
  }
  $('#copyMode').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) setCopyMode(b.dataset.mode); });
  function syncBoxBtns() { $$('[data-act=maker],[data-act=storage]').forEach(function (b) { b.setAttribute('aria-pressed', String(st.box === b.dataset.act)); }); }
  function toggleOffline() {
    var b = $('[data-act=offline]');
    st.offline = !st.offline;
    b.setAttribute('aria-pressed', String(st.offline)); $('span', b).textContent = st.offline ? 'Come back online' : 'Go offline';
    if (st.offline) { stopDemo(); st.before = [st.screen, st.v]; show('T-16', ''); }
    else { var bf = st.before || ['T-02', '']; show(bf[0], bf[1]); setBand('back'); }
  }
  // A song fails (owner rule, party.js failRule): the singer keeps their spot and picks another; the admin is told.
  // Nobody leaves the line: their row says "Picking another song" until they pick (then: pickSwap).
  function failSong() {
    var tag = st.demo ? 'demo' : 'fail', e = failE();
    show('T-05', '');
    at(3000, function () { show('T-05', 'error', { animate: false, keepFail: true }); }, tag);
    // The band comes in once T-05's own "couldn't play" has faded, so the room never reads it twice at once
    // (real time, like the scene swap itself, so it holds at any demo speed)
    at(6500, function () { st.picking = e.who; show('T-02', '', { keepFail: true }); setTimeout(function () { if (st.screen === 'T-02') setBand('failed'); }, (RM() ? 0 : tok('power-down')) + 50); }, tag);
  }
  function pickSwap() {
    var f = D.failures[0], e = failE();
    st.queue.forEach(function (x) { if (x.who === e.who && !x.with) x.song = f.swap; });
    st.picking = null;
  }
  // Taps on the TV itself
  $('#page').addEventListener('click', function (e) {
    var b = e.target.closest('[data-tvact]');
    var onTv = e.target.closest('#scrMain');
    if (!b && !(onTv && st.screen === 'T-07')) return;
    var a = b ? b.dataset.tvact : 'sound';
    if (a === 'sound') { stopDemo(); show('T-01', ''); }
    if (a === 'reopen') { if (st.copy) setCopyMode('board'); else show('T-13', ''); }
    if (a === 'reload') { show('T-16', 'now', { animate: false }); }
  });

  /* ---------- Scale each 1920 x 1080 stage to its frame ---------- */
  var ro = new ResizeObserver(function (es) {
    es.forEach(function (en) { var tvs = en.target.firstElementChild; tvs.style.setProperty('--k', (en.target.clientWidth / 1920).toFixed(5)); });
  });
  ro.observe($('#tvMain')); ro.observe($('#tvCopy'));

  /* ---------- Play the night: a scripted party, start to recap ---------- */
  var playBtn = $('#play');
  function say(t) { $('#nowline').textContent = t; }
  function stopDemo() {
    if (!st.demo) return;
    st.demo = false; cancel('demo');
    playBtn.classList.remove('running'); $('span', playBtn).textContent = 'Play the night'; $('use', playBtn).setAttribute('href', '#i-play');
  }
  function join(id) { if (st.here.indexOf(id) < 0) st.here.push(id); st.newcomer = id; }
  function add(e) { st.queue.push(e); }
  function songDur(song, n) { return 60000 / (BPM[song] || 120) * 8 * n; }
  // A song starts at a moment of the shared timeline, so the TV's line matches the phone's at that moment
  // span: the song's whole run of lines in the demo (Jo's song is paused part-way, so it runs past `to`)
  function sing(id, from, to, span) {
    if (typeof id === 'string') useMoment(id); else st.now = id; // a moment of party.js, or a turn between moments
    st.cheers = 0; st.names = [];
    st.lyric = { i: from, k: 0 }; st.pos = 0;
    show('T-04', st.now.with ? 'duet' : '', { keepSong: true });
    return playLines(from, to, null, 'demo', span || [from, to]);
  }
  // A song ends with the people who cheered it. party.js already knows that number for the night's songs (late's
  // sung list), so the TV and the phone agree; a song it doesn't know keeps the live count.
  function endSong(skippedBy) {
    var e = st.now, known = D.at('late').sung.concat([D.at('finale').now]).filter(function (x) { return same(x, e); })[0];
    var cheers = known ? known.cheers : Math.min(st.cheers, st.here.length - (e.with ? 2 : 1));
    var done = { who: e.who, song: e.song, cheers: cheers }; if (e.with) done.with = e.with; if (skippedBy) done.skipped = skippedBy;
    st.last = JSON.parse(JSON.stringify(done)); st.sung.push(done); st.total = rc().cheers;
    if (!st.loud || cheers > st.loud.cheers) st.loud = JSON.parse(JSON.stringify(done));
    st.queue = st.queue.filter(function (x) { return !same(x, e); });
    st.now = null;
  }
  // The whole night is one timeline (../shared/party.js: doors, arrive, theo, jo, duet, late, finale).
  // Song lengths come from each song's beat, so every step's time is known up front.
  function playNight() {
    if (st.demo) { stopDemo(); say('Stopped. Pick a screen, or play the night again.'); return; }
    var keepCopy = st.copy;
    if (st.offline) toggleOffline();
    cancel('scene'); cancel('band'); cancel('fail'); cancel('note');
    st = fresh('doors'); st.copy = keepCopy; st.demo = true; window.__nightDone = false;
    playBtn.classList.add('running'); $('span', playBtn).textContent = 'Stop the night'; $('use', playBtn).setAttribute('href', '#i-pause');
    setPhase('warmup', true);
    var T = 0, d, arrive = D.at('arrive');
    function step(ms, fn) { T += ms; at(T, fn, 'demo'); }
    step(0, function () { say('7 pm. Alex switches on the TV. The browser needs one tap.'); show('T-07'); });
    step(2500, function () { say('Alex runs setup: a test tone and a size check.'); show('T-08'); });
    step(3000, function () { say('Doors open. The TV invites the first phone in.'); show('T-01'); });
    step(2500, function () { say('Theo scans the QR and joins.'); join('theo'); show('T-01', 'joined', { animate: false }); });
    step(2200, function () { join('jo'); join('priya'); st.newcomer = null; show('T-01', '', { animate: false }); });
    step(1200, function () { join('mina'); join('kai'); join('ruth'); st.newcomer = null; show('T-01', '', { animate: false }); });
    step(1500, function () { say('Nobody has picked a song yet, so the TV offers ideas.'); show('T-02', 'empty'); });
    step(3000, function () { say('Warm-up songs go by. By 10 pm the room is full and loud: the night moves to Peak.'); st.sung = arrive.sung; st.last = arrive.last; st.loud = arrive.loud; st.total = arrive.cheers; show('T-09', 'peak'); });
    step(4500, function () { say('Between songs: thanks to Ruth, and Theo is next.'); st.queue = [arrive.now].concat(arrive.line); show('T-02'); });
    step(4500, function () { say('The host\'s featured crate for the peak: Belters.'); show('T-10'); });
    step(4500, function () { say('Theo is up.'); show('T-03'); });
    d = songDur('mr-brightside', 6);
    (function (d) {
      step(5500, function () {
        say('Theo sings Mr Brightside. Sam joins from the QR in the bottom band. Same moment as the phone: arrive.');
        sing('arrive', 0, 5);
        at(d * 0.2, function () { add({ who: 'sam', song: 'valerie' }); refreshNext(); say('Sam adds Valerie: 3rd in line, as Sam\'s phone says.'); }, 'demo');
        at(d * 0.32, function () { add({ who: 'kai', song: 'livin-prayer' }); refreshNext(); say('Kai adds Livin\' on a Prayer after Sam. Same moment as the phone: theo.'); }, 'demo');
        [0.15, 0.25, 0.4, 0.5].forEach(function (f, k) { at(d * f, function () { cheer(['jo', 'priya', 'sam', 'mina'][k], ['fire', 'clap', 'love', 'clap'][k]); }, 'demo'); });
        at(d * 0.62, function () { say('A dozen cheers at once build one wave, up in the top band.'); cheerWave(12); }, 'demo');
      });
    })(d);
    step(d, function () { endSong(); say('Between songs: thank Theo, light the next name, show the line.'); show('T-02'); });
    step(5500, function () { say('Jo is up.'); show('T-03'); });
    d = songDur('dancing-queen', 2);
    step(5500, function () { say('Jo sings Dancing Queen. Same moment as the phone: jo.'); sing('jo', 0, 1, [0, 2]); at(d * 0.4, function () { cheer('sam', 'star'); }, 'demo'); });
    // Room actions come from ../shared/party.js (notices): there's no host yet, so Sam can pause and skip
    var RA = D.notices;
    function ra(k) { act(RA[k].type, { by: RA[k].by, w: RA[k].what }); }
    step(d, function () { say('Nobody is host, so any guest can pause. Sam pauses: the band names Sam, and the lyrics stay put.'); ra(0); });
    step(3000, function () { setBand(null); ra(1); say('Sam presses play. A small notice in the top band names Sam; Undo is on Sam\'s phone.'); playLines(2, 2, null, 'demo', [0, 2]); });
    step(songDur('dancing-queen', 1) * 0.6, function () { ra(2); endSong('sam'); show('T-02'); say('Sam skips the rest of Jo\'s song. No "Nice one" for a song cut short; the notice sits bigger, bottom left.'); });
    step(4500, function () { ra(3); say('Alex takes host. Taking host locks nothing, so the room just hears who it is.'); });
    step(1500, function () { ra(4); say('Then Alex locks Skip. Two notices stack; the host chip shows a lock.'); });
    step(4500, function () { show('T-03', 'duet'); say('Priya and Mina sing together: both names, both colours.'); });
    d = songDur('shallow', 4);
    (function (d) {
      step(5500, function () {
        say('Duet: every line is labelled with its singer (Priya, Mina or Both), from the turn on stage. Same moment as the phone: duet.');
        sing('duet', 0, 3);
        at(d * 0.5, function () { cheer('theo', 'love'); cheer('kai', 'clap'); }, 'demo');
      });
    })(d);
    step(d, function () { endSong(); show('T-11'); say('A short look at the night so far: every number comes from the songs sung.'); });
    step(5000, function () {
      // party.js notices: Sam saves Valerie for the last song, so Kai's turn comes first
      var me = st.queue.filter(function (x) { return x.who === 'sam'; });
      st.queue = st.queue.filter(function (x) { return x.who !== 'sam'; }).concat(me);
      show('T-02'); ra(5); say('Sam saves Valerie for the last song of the night. Kai is next.');
    });
    step(4500, function () { say('Kai\'s song is still being made, and it fails. Kai keeps the spot and picks another; the box\'s admin is told.'); failSong(); });
    step(7500, function () { pickSwap(); show('T-02', '', { keepBand: false }); say('Kai picks Wonderwall, which is ready. Kai is still next: nobody jumped ahead.'); });
    step(4000, function () { say('Kai is up.'); show('T-03'); });
    d = songDur('wonderwall', 2);
    step(5500, function () { sing({ who: 'kai', song: 'wonderwall' }, 0, 1, [0, 1]); say('Kai sings Wonderwall.'); at(d * 0.5, function () { cheer('mina', 'clap'); cheer('jo', 'love'); }, 'demo'); });
    step(d, function () { endSong(); useMoment('late'); say('It\'s past 1 am: Late night and last call. Same moment as the phone: late.'); show('T-09', 'late'); });
    step(4500, function () { say('Last call: one song left in the line.'); show('T-02'); });
    step(4500, function () { say('Last song of the night: Sam.'); show('T-03', 'last'); setBand('last'); });
    d = songDur('valerie', 4);
    (function (d) {
      step(5500, function () {
        sing('finale', 4, 7); say('Late night: cheers still count, but no sparks. Nobody is after Sam.'); at(d * 0.5, function () { cheer('jo', 'again'); }, 'demo');
        at(d * 0.25, function () { ra(6); say('Alex stops being host: room controls are open to everyone, and the host chip goes.'); }, 'demo');
      });
    })(d);
    step(d, function () { endSong(); st.reel = 0; show('T-12'); say('The recap: one big card at a time. Each phone gets its own.'); });
    step(5000 * 5 + 4000, function () { /* the reel's 6 cards at the finale */ say('That was the night. The TV goes back to attract for next time.'); useMoment('doors'); st.newcomer = null; show('T-01'); });
    step(2500, function () { stopDemo(); say('The night is over. Play it again any time.'); window.__nightDone = true; });
  }
  playBtn.addEventListener('click', playNight);

  /* ---------- Start ---------- */
  setPhase(Q.get('phase') || D.at(Q.get('at') || 'theo').phase, true);
  if (!fromHash()) show('T-04', '', { animate: false });
  if (Q.has('play')) playNight();
  window.EncoreTV = { show: show, cheer: cheer, setPhase: setPhase, band: setBand, state: function () { return st; }, play: playNight, screens: META,
    act: act, moment: function (id) { stopDemo(); useMoment(id); setPhase(D.at(id).phase, true); rerender(); syncChrome(); } };
})();
