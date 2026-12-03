/* Server admin prototype. Hash routes (#home, #workers, #worker/stage-gpu, #metrics …), all mock data from
 * ../shared/admin-data.js and ../shared/party.js. No network, no storage beyond sessionStorage for "signed in".
 * The night's facts (who's host, who's the admin, what's being made, storage) come from party.js via A.night. */
(function () {
  'use strict';
  var A = window.ENC_ADMIN, P = window.ENC_PARTY;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var NOW = A.NOW, MIN = A.MIN, HOUR = A.HOUR, DAY = A.DAY;

  // ---------- state ----------
  var q = new URLSearchParams(location.search);
  var clone = function (o) { return JSON.parse(JSON.stringify(o)); };
  var N = A.night, ME = N.owner; // ME: the admin using this browser, the box's owner from party.js (Ruth), never the host
  var S = {
    // R4B-03: a fresh browser is signed out. Only this tab's own sign-in (sessionStorage "in") opens Admin.
    signedIn: !q.has('out') && sessionStorage.getItem('enc-admin') === 'in',
    // ?guest (the phone's "Open the admin area") always meets A-04's guest panel first, signed in or not
    guest: q.has('guest'), guestQ: q.has('guest'),
    dev: { first: false, offline: false, missing: false, testfail: false, storagelow: false, plainhttp: false, hidden: false, asked: false, unreachable: false, expired: false, build: false },
    hidden: [], expiredNote: false,
    workers: clone(A.workers), profile: clone(A.profile), reports: clone(A.reports),
    library: clone(A.library), storage: clone(A.storage), accounts: clone(A.accounts), rooms: clone(A.rooms),
    removed: {}, renamed: {}, fixes: {},
    mf: { days: 7, worker: 'all', model: 'all', type: 'all' },
    lf: { q: '', show: 'all' }, tab: 'songs', test: null, signErr: false, signing: false
  };
  (q.get('dev') || '').split(',').forEach(function (k) { if (k in S.dev) S.dev[k] = true; });
  if (S.dev.hidden) { S.dev.storagelow = true; S.hidden.push(clone(A.hiddenDemo)); }
  if (S.dev.expired) { S.signedIn = false; S.expiredNote = true; }
  // Phone layout (under 60em, the same breakpoint as the CSS): tab bar + status pill, picker rows, sparkline metrics
  var MQ = window.matchMedia('(max-width: 59.99em)');
  function ph() { return MQ.matches; }

  // ---------- helpers ----------
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function ic(n, cls) { return '<svg class="' + (cls || 'i') + '" aria-hidden="true"><use href="#i-' + n + '"/></svg>'; }
  function dur(ms) {
    if (ms == null || !isFinite(ms)) return '–';
    var s = Math.round(ms / 1000);
    if (s < 60) return s + ' s';
    var m = Math.floor(s / 60); s = s % 60;
    if (m < 60) return m + ' min' + (s ? ' ' + s + ' s' : '');
    return Math.floor(m / 60) + ' h ' + (m % 60) + ' min';
  }
  function ago(t) {
    var d = NOW - t;
    if (d < 90000) return 'just now';
    if (d < HOUR) return Math.round(d / MIN) + ' min ago';
    if (d < DAY) return Math.floor(d / HOUR) + ' h ' + Math.round((d % HOUR) / MIN) + ' min ago';
    return Math.round(d / DAY) + ' days ago';
  }
  function clock(t) { var d = new Date(t); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
  var DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function dayName(t) { var d = new Date(t); return DAYS[d.getDay()] + ' ' + d.getDate() + ' ' + MONTHS[d.getMonth()]; }
  function when(t) { return NOW - t < DAY ? 'Today ' + clock(t) : dayName(t) + ', ' + clock(t); }
  function song(id) { return P.songs[id] || { id: id, t: id, a: '', len: '0:00', c: 'var(--enc-color-border-strong)' }; }
  function title(id) { return S.renamed[id] || song(id).t; }
  function person(id) { return P.people[id] || { id: id, name: id, slot: 1 }; }
  function pname(id) { return id ? person(id).name : ''; }
  function chip(id, extra) {
    var p = person(id);
    return '<span class="singer" style="--c:var(--enc-color-singer-' + p.slot + ')"><i aria-hidden="true">' + esc(p.name[0]) + '</i><span>' + esc(p.name) + '</span>' + (extra || '') + '</span>';
  }
  function tag(kind, text, icon) { return '<span class="tag ' + kind + '">' + (icon ? ic(icon) : '') + esc(text) + '</span>'; }
  function stat(kind, text) {
    var i = { ok: 'check', warn: 'alert', no: 'alert', off: 'clock', info: 'info' }[kind];
    return '<span class="status ' + kind + '">' + ic(i) + esc(text) + '</span>';
  }
  // Where a number comes from: today's job log, a small API change, or new backend work
  var PROV = {
    log: ['info', 'In the job log today', 'check'],
    api: ['warn', 'Small API change', 'info'],
    be: ['no', 'Needs backend work', 'alert']
  };
  // R4B-20: build-status tags are for reviewers, not for the admin acting on a row. They show only with Dev › Show build
  // status (or ?dev=build); COVERAGE.md keeps the full table.
  function prov(k) { if (!S.dev.build) return ''; var p = PROV[k]; return '<span class="tag prov ' + p[0] + '">' + ic(p[2]) + p[1] + '</span>'; }
  // A model id shown under its friendly name, breaking only at its underscores (R4B-20: no "HUBERT_ASR_LARG / E")
  function mid(id) { return '<code class="mid">' + esc(id).replace(/_/g, '_<wbr>') + '</code>'; }
  function worker(id) { return S.workers.filter(function (w) { return w.id === id; })[0]; }
  function wname(id) { var w = worker(id); return w ? w.name : id; }
  function model(kind, id) { return A.models[kind].filter(function (m) { return m.id === id; })[0] || { id: id, label: id }; }

  // ---------- toast, sheet, confirm ----------
  function toast(msg, undo) {
    var el = document.createElement('div');
    el.className = 'toast';
    el.innerHTML = '<span>' + esc(msg) + '</span>' + (undo ? '<button type="button">Undo</button>' : '');
    $('#toasts').appendChild(el);
    var t = setTimeout(function () { el.remove(); }, 5000);
    if (undo) el.querySelector('button').onclick = function () { clearTimeout(t); el.remove(); undo(); };
  }
  var lastFocus = null;
  function sheet(o) {
    lastFocus = document.activeElement;
    $('#layer').innerHTML = '<div class="scrim" data-close><section class="sheet' + (o.cls ? ' ' + o.cls : '') + '" role="dialog" aria-modal="true" aria-labelledby="sh-t">' +
      '<div class="grab" aria-hidden="true"></div><header><h2 id="sh-t">' + esc(o.title) + '</h2><button class="x" type="button" data-close aria-label="Close">' + ic('close') + '</button></header>' +
      '<div class="bd" id="sh-bd">' + o.body + '</div>' + (o.foot ? '<footer id="sh-ft">' + o.foot + '</footer>' : '') + '</section></div>';
    var sc = $('#layer .scrim');
    sc.addEventListener('click', function (e) { if (e.target === sc || e.target.closest('.x')) closeSheet(); });
    var f = $('#layer .sheet [autofocus]') || $('#layer .sheet .x');
    f.focus();
    if (o.wire) o.wire($('#layer .sheet'));
  }
  function closeSheet() { $('#layer').innerHTML = ''; S.test = null; if (lastFocus && document.contains(lastFocus)) lastFocus.focus(); }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && $('#layer .scrim')) closeSheet(); });
  // S-06 confirm: says what it does, one danger button
  function confirmIt(t, body, yes, go, danger) {
    sheet({
      title: t, body: body.charAt(0) === '<' ? body : '<p>' + body + '</p>',
      foot: '<button class="btn btn-ghost" type="button" data-close>Cancel</button><button class="btn ' + (danger === false ? 'btn-primary' : 'btn-danger') + '" type="button" id="cf-yes">' + esc(yes) + '</button>',
      wire: function (sh) {
        sh.querySelector('#cf-yes').onclick = function () { closeSheet(); go(); };
        sh.querySelector('footer [data-close]').onclick = closeSheet;
      }
    });
  }

  // ---------- workers with the dev states applied ----------
  function workers() {
    if (S.dev.first) return [];
    return S.workers.map(function (w) {
      var v = Object.assign({}, w);
      if (S.dev.offline && w.id === 'stage-gpu') { v.status = 'offline'; v.lastSeen = NOW - 4 * MIN; v.now = null; }
      return v;
    });
  }
  // The value a worker uses for one setting: its own override, else the profile
  function eff(w, key) { return w.over[key] !== undefined ? w.over[key] : S.profile[key]; }
  function missingModel(w) { var m = eff(w, 'stemsModel'); return w.does.stems && w.has.indexOf(m) < 0 ? m : null; }
  function overrides(w) { return Object.keys(w.over).filter(function (k) { return k !== 'fetch' && k !== 'stems' && k !== 'align'; }); }
  function setDevMissing() {
    var lap = S.workers.filter(function (w) { return w.id === 'kitchen-laptop'; })[0];
    if (S.dev.missing) lap.over.stemsModel = 'bs-roformer-1297';
    else if (lap.over.stemsModel === 'bs-roformer-1297') delete lap.over.stemsModel;
  }
  setDevMissing();

  // ---------- What the box can make right now (R4B-02) ----------
  // A job type is blocked when no online worker takes it (switched off, or its stem model is missing). Then new songs
  // can't be made: Needs you goes red, the pill goes red, and waiting jobs of that type say they're on hold.
  var JOBN = { fetch: 'downloads songs', stems: 'splits the voice', align: 'times the lyrics' };
  function online(w) { return w.status !== 'offline'; }
  function takes(w, t) { return online(w) && w.does[t] && (t !== 'stems' || !missingModel(w)); }
  function blocked() { var ws = workers(); if (!ws.length) return []; return ['fetch', 'stems', 'align'].filter(function (t) { return !ws.some(function (w) { return takes(w, t); }); }); }
  function phoneMaker() { return (N.problems.maker && N.problems.maker.phone) || 'Can\'t make new songs right now. Ready songs still play.'; }
  // One line for a job in the queue: where it is, or why it waits. Used by Admin home, the drawer, metrics and A-24.
  function qline(j) {
    var run = j.status === 'running', w = worker(j.workerId), bl = blocked();
    if (run && w && !w.does[j.jobType]) return { run: true, sub: wname(j.workerId) + ' · ' + j.pct + '% · finishes, then stops', st: stat('warn', 'Finishing') };
    if (run) return { run: true, sub: wname(j.workerId) + ' · ' + j.pct + '%', st: stat('info', 'Running') };
    if (bl.indexOf(j.jobType) >= 0 || !workers().some(online)) return { run: false, sub: 'On hold: no worker ' + (JOBN[j.jobType.split('-')[0]] || 'takes it'), st: stat('no', 'On hold') };
    return { run: false, sub: j.why, st: stat('off', 'Waiting') };
  }
  function forWho(j) { return j.for ? 'For ' + pname(j.for) : 'Picked by nobody yet'; }
  function openReps() { return S.dev.first ? [] : S.reports.filter(function (r) { return r.open; }); }
  // Why a song couldn't be made, in plain words, and the owner's rule for what happens next (decision 3, Dec 3)
  var REASON = { 'out-of-memory': 'out of memory', hung: 'stopped as hung', 'worker-lost': 'the worker dropped off', 'rate-limited': 'YouTube said too many requests', removed: 'the video was removed', silent: 'no voice found' };
  function failText(f) {
    if (!f.by) return title(f.mediaId) + ' failed at ' + JT[f.job].toLowerCase() + ' on ' + wname(f.worker) + ' (' + (REASON[f.reason] || f.reason) + '). Nobody was waiting for it; phones show it as Can\'t make tonight.';
    return N.failRule.admin.replace('{song}', title(f.mediaId)).replace('{job}', JT[f.job].toLowerCase()).replace('{worker}', wname(f.worker)).replace('{reason}', REASON[f.reason] || f.reason).replace(/\{a\}/g, pname(f.by)) +
      (f.swap ? ' (' + title(f.swap) + ', which is ready.)' : '');
  }
  function failOf(id) { return A.failed.filter(function (f) { return f.mediaId === id; }).pop(); }
  // Box warnings hidden for the whole room (decision 2): who hid it and when
  function hiddenOf(id) { return S.hidden.filter(function (h) { return h.check === id; })[0]; }
  function hidTag(h) { return tag('info', 'Hidden on phones by ' + pname(h.by) + ' (' + h.role + ')', 'info'); }

  // ---------- routes ----------
  // key: [screen id, title, nav group, icon, parent]
  var R = {
    signin: ['A-04', 'Admin sign-in'], key: ['A-05', "Where's my admin key?"],
    home: ['A-06', 'Admin home', 'Box', 'host'],
    workers: ['A-07', 'Workers', 'Box', 'server', 'home'], worker: ['A-08', 'Worker', null, null, 'workers'],
    profile: ['A-09', 'Model profile', 'Box', 'settings', 'home'], test: ['A-10', 'Test this worker', null, null, 'workers'],
    library: ['A-11', 'Library', 'Songs', 'music', 'home'], song: ['A-12', 'Song fix', null, null, 'library'],
    metrics: ['A-23', 'Processing metrics', 'Songs', 'chart', 'home'], log: ['A-24', 'Song making log', null, null, 'metrics'],
    tags: ['A-22', 'Tag songs', 'Later', 'star', 'home'],
    storage: ['A-13', 'Storage', 'Server', 'disk', 'home'], network: ['A-14', 'Network and joining', 'Server', 'wifi', 'home'],
    sources: ['A-15', 'Sources', 'Server', 'cloud', 'home'], rules: ['A-16', 'Song-making rules', 'Server', 'queue', 'home'],
    accounts: ['A-17', 'Accounts', 'People', 'people', 'home'], account: ['A-18', 'Account', null, null, 'accounts'],
    rooms: ['A-19', 'Rooms', 'Later', 'mic', 'home'],
    access: ['A-20', 'Admin access', 'Access', 'key', 'home'], about: ['A-21', 'About this box', 'Later', 'info', 'home'],
    settings: ['–', 'Settings']
  };
  // R4B-18: the three P2 stubs sit in one Later group at the bottom, so Access (the key) is above the fold at 1024 × 768
  var GROUPS = ['Box', 'Songs', 'Server', 'People', 'Access', 'Later'];
  var NAVL = { about: 'About' }; // short nav labels, so no row wraps
  // Phone tab bar: [tab, label, icon, root route]. Every route belongs to exactly one tab (see PHONE.md).
  // R2-20: labels short enough for 320 px at 130% text. "Box" is the laptop nav's group for Workers and Model profile; "More" holds the rest.
  var TABS = [['status', 'Status', 'host', 'home'], ['workers', 'Box', 'server', 'workers'], ['songs', 'Songs', 'music', 'library'], ['settings', 'More', 'settings', 'settings']];
  var TAB_OF = { home: 'status', workers: 'workers', worker: 'workers', test: 'workers', profile: 'workers', library: 'songs', song: 'songs', metrics: 'songs', log: 'songs' };
  function tabOf(key) { return TAB_OF[key] || 'settings'; }
  // Where the back link goes. On a phone, pages under the Settings tab go back to Settings, Model profile to Workers;
  // tab roots and the two Songs siblings (Library, Processing) have no back link.
  function upOf(key) {
    var r = R[key]; if (!ph()) return r[4];
    if (key === 'home' || key === 'workers' || key === 'library' || key === 'metrics' || key === 'settings') return null;
    if (key === 'profile') return 'workers';
    if (r[2] && tabOf(key) === 'settings') return 'settings';
    return r[4];
  }
  function route() {
    var h = location.hash.replace(/^#/, '');
    if (/^k=/.test(h)) return { key: 'link', arg: decodeURIComponent(h.slice(2)) };
    var p = h.split('/');
    return { key: R[p[0]] || p[0] === 'signout' || p[0] === 'guest' ? p[0] : 'home', arg: p[1] };
  }
  function go(h) { if (location.hash === '#' + h) render(); else location.hash = h; }

  function badge(key, inNav) {
    if (key === 'library') { var n = openReps().length; return n ? tag('warn', n + ' reports') : ''; }
    if (key === 'workers') { var ws = workers(); var off = ws.filter(function (w) { return w.status === 'offline'; }).length; var mis = ws.filter(missingModel).length; var bl = blocked().length; return bl ? tag('no', 'Can\'t make songs') : (off + mis) ? tag('warn', (off + mis) + ' to check') : ''; }
    if (key === 'storage' && S.dev.storagelow) return tag('no', 'Low');
    if (key === 'network' && S.dev.plainhttp) return tag('warn', 'http');
    if (!inNav && (key === 'tags' || key === 'rooms' || key === 'about')) return tag('info', 'Later');
    return '';
  }
  function navHtml(cur) {
    var top = R[cur] && R[cur][2] ? cur : (R[cur] && R[cur][4]) || 'home';
    var h = '';
    GROUPS.forEach(function (g) {
      h += '<h2>' + g + '</h2>';
      Object.keys(R).forEach(function (k) {
        if (R[k][2] !== g) return;
        h += '<a href="#' + k + '"' + (k === top ? ' aria-current="page"' : '') + '>' + ic(R[k][3]) + '<span>' + esc(NAVL[k] || R[k][1]) + '</span>' + badge(k, true) + '</a>';
      });
    });
    return h;
  }
  function topHtml(signed) {
    // R4B-21: on a phone the brand is short ("Admin"), so "‹ Party" keeps its label on one row even at 320 px and 130%
    return '<a class="brand" href="#home"><span class="plate">Encore</span><span class="lap">Server admin</span><span class="phx">Admin</span></a>' +
      (signed ? '<span class="who">' + ic('lock') + '<span>Signed in until ' + esc(A.box.sessionUntil) + '</span></span>' +
        '<button class="btn btn-ghost btn-sm menu-btn" type="button" id="menu" aria-haspopup="dialog">' + ic('settings') + 'All areas</button>' : '<span class="who"></span>') +
      '<a class="btn btn-quiet btn-sm" href="../client/" aria-label="Back to the party">' + ic('back') + '<span class="lap">Back to the party</span><span class="phx">Party</span></a>';
  }
  function head(key, sub, extra, back) {
    var r = R[key], up = back || upOf(key);
    return '<header class="phead">' + (key === 'library' || key === 'metrics' ? songsNav(key) : '') + (up ? '<a class="back' + (r[2] && !back && !ph() ? ' up' : '') + '" href="#' + up + '">' + ic('back') + esc(R[up] ? R[up][1] : 'Back') + '</a>' : '') +
      '<div class="row"><h1 id="ph">' + esc(r[1]) + '</h1>' + (extra || '') + '</div>' + (sub ? '<p>' + sub + '</p>' : '') + '</header>';
  }

  // ---------- Phone: Songs tab switcher, status pill + tab bar (Now bar variant C pattern), the box drawer, Settings hub ----------
  function songsNav(key) {
    if (!ph()) return '';
    return '<nav class="seg subnav" aria-label="Songs">' + [['library', 'Library'], ['metrics', 'Processing']].map(function (t) {
      return '<a href="#' + t[0] + '"' + (t[0] === key ? ' aria-current="page"' : '') + '>' + (t[0] === key ? ic('check') : '') + t[1] + '</a>';
    }).join('') + '</nav>';
  }
  // One read of the box for the pill, the drawer and Status: what's being made, who's offline, what failed today
  function pulse() {
    var ws = workers(), up = ws.filter(function (w) { return w.status !== 'offline'; });
    var off = ws.length - up.length, mis = up.filter(missingModel).length;
    var run = A.queue.filter(function (j) { return j.status === 'running'; }).length, wait = A.queue.length - run;
    var fails = A.attempts.filter(function (a) { return a.outcome !== 'ready' && a.finishedAt > NOW - DAY; });
    var bl = blocked();
    // Red when nothing new can be made: no worker, a job type no online worker takes (R4B-02), or storage nearly full
    var lvl = !up.length || bl.length || S.dev.storagelow ? 'no' : off || mis || fails.length || S.dev.plainhttp ? 'warn' : 'ok';
    var l1 = !ws.length ? 'No worker connected' : bl.length ? 'New songs can\'t be made' : (run ? run + (run > 1 ? ' songs' : ' song') + ' being made' : 'Nothing being made') +
      (off ? ' · ' + off + (off > 1 ? ' workers' : ' worker') + ' offline' : '') + (mis ? ' · ' + mis + ' model missing' : '') + (S.dev.storagelow ? ' · storage low' : '');
    var l2 = wait + ' waiting · ' + fails.length + ' failed today · ' + up.length + ' of ' + ws.length + ' workers up';
    // R2-19/R2-20: the one-line pill, for the Status tab (which lists the facts) and for 130% text: how many Needs you items to check
    var chk = checks().filter(function (c) { return c.k === 'warn' || c.k === 'no'; }).length;
    var s1 = (bl.length ? 'Can\'t make songs · ' : '') + (chk ? chk + ' to check' : run ? run + (run > 1 ? ' songs' : ' song') + ' being made' : 'All good');
    return { ws: ws, up: up, off: off, mis: mis, run: run, wait: wait, fails: fails, lvl: lvl, l1: l1, l2: l2, s1: s1, bl: bl };
  }
  function dockHtml(key) {
    var p = pulse(), cur = tabOf(key);
    var dot = function (t) {
      if (t === 'workers' && (p.off || p.mis || p.bl.length)) return '<span class="bdg" aria-hidden="true"></span><span class="vh">, ' + (p.bl.length ? 'new songs can\'t be made' : (p.off + p.mis) + ' to check') + '</span>';
      if (t === 'songs' && openReps().length) return '<span class="bdg" aria-hidden="true"></span><span class="vh">, lyrics reports</span>';
      if (t === 'settings' && (S.dev.storagelow || S.dev.plainhttp)) return '<span class="bdg" aria-hidden="true"></span><span class="vh">, needs you</span>';
      return '';
    };
    return '<div class="spwrap"><button class="spill ' + p.lvl + '" type="button" id="spill" aria-haspopup="dialog" aria-label="The box right now: ' + esc(p.l1 + '. ' + p.l2) + '. Open details">' +
      '<span class="grab" aria-hidden="true"></span><span class="sdot" aria-hidden="true">' + ic(p.lvl === 'ok' ? 'check' : 'alert') + '</span>' +
      '<span class="tx">' + (cur === 'status' ? '<b>' + esc(p.s1) + '</b>' : '<b><span class="l1">' + esc(p.l1) + '</span><span class="s1">' + esc(p.s1) + '</span></b><small>' + esc(p.l2) + '</small>') + '</span>' + ic('back', 'chev up') + '</button></div>' +
      '<nav class="tabbar" aria-label="Admin">' + TABS.map(function (t) {
        return '<a href="#' + t[3] + '"' + (t[0] === cur ? ' aria-current="page"' : '') + '>' + ic(t[2]) + '<span>' + t[1] + '</span>' + dot(t[0]) + '</a>';
      }).join('') + '</nav>';
  }
  function adminLink(show) { return A.box.lan + '/admin#k=' + (show ? A.box.adminKey : 'ADMIN-KEY-••••'); }
  function linkRow(id) {
    return '<div class="setr stack">' + ic('key', 'si') + '<span class="tx"><b>Admin link</b><small>Open it on the phone or laptop you want to use. The key is a placeholder here.</small></span>' +
      '<span class="end"><span class="pre"><code id="' + id + '" data-hidden="true">' + esc(adminLink(false)) + '</code>' +
      '<button class="btn btn-ghost btn-sm" type="button" data-reveal="' + id + '" aria-pressed="false">Show</button><button class="btn btn-ghost btn-sm" type="button" data-copylink="' + id + '">Copy</button></span></span></div>';
  }
  function wireLinks(root) {
    (root || document).querySelectorAll('[data-reveal]').forEach(function (b) {
      b.onclick = function () { var c = $('#' + b.dataset.reveal), on = c.dataset.hidden === 'true'; c.dataset.hidden = !on; c.textContent = adminLink(on); b.textContent = on ? 'Hide' : 'Show'; b.setAttribute('aria-pressed', on); };
    });
    (root || document).querySelectorAll('[data-copylink]').forEach(function (b) {
      b.onclick = function () {
        var done = function () { b.textContent = 'Copied'; setTimeout(function () { b.textContent = 'Copy'; }, 2000); };
        if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(adminLink(true)).then(done, done); else done();
      };
    });
  }
  function openBox() {
    var p = pulse();
    var wrows = p.ws.map(function (w) {
      return '<a class="item' + (w.status === 'offline' ? ' off' : '') + '" href="#worker/' + w.id + '"><span class="devbadge" aria-hidden="true">' + (w.device === 'gpu' ? 'GPU' : 'CPU') + '</span><span class="tx"><b>' + esc(w.name) + '</b>' + wStatus(w) + '</span>' + ic('back', 'chev') + '</a>';
    }).join('');
    var qrows = A.queue.map(function (j) {
      var L = qline(j);
      return '<a class="item" href="#log/' + j.mediaId + '"><span class="tx"><b>' + esc(title(j.mediaId)) + '</b><small>' + esc(JT[j.jobType]) + ' · ' + esc(L.sub) + '</small>' +
        (L.run ? '<span class="meter" role="img" aria-label="' + j.pct + '% done"><span style="width:' + j.pct + '%"></span></span>' : '') + '</span>' + L.st + '</a>';
    }).join('');
    var frows = p.fails.slice().reverse().slice(0, 3).map(function (a) {
      return '<a class="item" href="#log/' + a.mediaId + '"><span class="tx"><b>' + esc(title(a.mediaId)) + ' · ' + esc(JT[a.jobType]) + '</b><small>' + esc(wname(a.workerId)) + ' · ' + when(a.finishedAt) + '</small><code class="errline">' + esc(a.error) + '</code></span>' + ic('back', 'chev') + '</a>';
    }).join('');
    var asks = allAsks().length ? allAsks().map(function (k) { return '<div class="item"><span class="tx"><b>' + esc(pname(k.by)) + ' asked about ' + esc(k.name) + '</b><small>' + ago(k.at) + ' · from Room settings › Ready for tonight</small></span>' + stat('info', 'New') + '</div>'; }).join('') : '';
    sheet({
      title: 'The box right now', cls: 'drawer',
      body: '<section class="sect" aria-labelledby="dw-w"><header><h2 id="dw-w">Workers · ' + p.up.length + ' of ' + p.ws.length + ' up</h2></header>' + (wrows ? '<div class="list">' + wrows + '</div>' : '<div class="card">' + stat('no', 'No worker connected') + '</div>') + '</section>' +
        (p.bl.length ? '<div class="banner no">' + ic('alert') + '<div><b>New songs can\'t be made</b><p>No online worker ' + esc(p.bl.map(function (t) { return JOBN[t]; }).join(' or ')) + '. Guests see "' + esc(phoneMaker()) + '"</p></div></div>' : '') +
        (asks ? '<section class="sect" aria-labelledby="dw-a"><header><h2 id="dw-a">Guests asked</h2></header><div class="list">' + asks + '</div></section>' : '') +
        '<section class="sect" aria-labelledby="dw-q"><header><h2 id="dw-q">Being made · ' + p.run + ' running, ' + p.wait + ' waiting</h2></header>' + (qrows ? '<div class="list">' + qrows + '</div>' : '<div class="card">' + stat('ok', 'Nothing is being made') + '</div>') + '</section>' +
        '<section class="sect" aria-labelledby="dw-f"><header><h2 id="dw-f">Failed today · ' + p.fails.length + '</h2><a class="lnk" href="#metrics">All failures</a></header>' + (frows ? '<div class="list">' + frows + '</div>' : '<div class="card">' + stat('ok', 'Nothing failed today') + '</div>') + '</section>' +
        '<section class="sect" aria-labelledby="dw-k"><header><h2 id="dw-k">Admin key</h2></header><div class="setcard">' + linkRow('dw-link') +
        '<a class="setr" href="#access">' + ic('lock', 'si') + '<span class="tx"><b>Admin access</b><small>Sign out, sign out everywhere, a new key</small></span><span class="end">' + ic('back', 'chev') + '</span></a></div></section>',
      wire: function (sh) { wireLinks(sh); sh.querySelectorAll('a').forEach(function (a) { a.addEventListener('click', closeSheet); }); }
    });
  }
  // Settings tab root: every admin area that isn't Status, Workers or Songs, as Settings rows
  function vSettings() {
    var row = function (k, sub) { return '<a class="setr" href="#' + k + '">' + ic(R[k][3], 'si') + '<span class="tx"><b>' + esc(R[k][1]) + '</b><small>' + sub + '</small></span><span class="end">' + badge(k) + ic('back', 'chev') + '</span></a>'; };
    var grp = function (t, rows) { return '<div class="setgrp"><h3>' + t + '</h3><div class="setcard">' + rows + '</div></div>'; };
    return '<div class="page">' + head('settings', 'Everything about the box that isn\'t a worker or a song.') +
      grp('Making songs', row('profile', 'Default models every worker uses') + row('rules', 'Limits, better copies, bulk re-make') + row('sources', 'YouTube and lyrics providers')) +
      grp('The box', row('storage', freeGb() + ' GB left for songs') + row('network', 'The join address and https') + row('about', 'Version and env-only settings')) +
      grp('People', row('accounts', S.accounts.length + ' saved accounts') + row('rooms', S.rooms[0].host ? pname(S.rooms[0].host) + ' is host · release a stuck host' : 'No host tonight yet')) +
      grp('Access', row('access', 'The admin link, sign out, a new key') + '<a class="setr" href="#key">' + ic('info', 'si') + '<span class="tx"><b>Where\'s my admin key?</b><small>The log line, a fixed key</small></span><span class="end">' + ic('back', 'chev') + '</span></a>') +
      grp('Later', row('tags', 'Moods, decades and genres by hand')) + '</div>';
  }

  // ---------- A-04 Admin sign-in, A-05 key help ----------
  function vSignin(arg) {
    if (S.guest) {
      // A-04 guest panel: the door a guest meets from the phone's "Open the admin area" (R4B-03). The same words as the
      // phone's Server admin panel (R4B-10): Admin runs the box for every room.
      return '<div class="door"><section class="card" aria-labelledby="ph"><h1 id="ph">This is for the box\'s admin</h1>' +
        '<p>It runs the box for every room: song makers, the library, storage, the network and accounts. You don\'t need it to sing.</p>' +
        '<p>Room settings (turns, the TV look, people) are on your phone, under You.</p>' +
        '<p class="note">' + esc(pname(ME)) + ' runs this box. Run it yourself? Open the admin link from the server log, or paste the key.</p>' +
        '<div class="btns"><a class="btn btn-primary" href="../client/">' + ic('back') + 'Back to the party</a>' +
        (S.signedIn ? '<button class="btn btn-quiet" type="button" id="iam">Open Admin (signed in here)</button>' : '<button class="btn btn-quiet" type="button" id="iam">I have the admin key</button>') + '</div></section></div>';
    }
    if (S.signing) {
      return '<div class="door"><section class="card" aria-labelledby="ph" aria-busy="true"><h1 id="ph">Signing you in…</h1><p class="inrow"><span class="spin" aria-hidden="true"></span>Checking the admin link. The key has been taken out of the address bar.</p></section></div>';
    }
    return '<div class="door"><section class="card" aria-labelledby="ph"><div class="phead"><h1 id="ph">Server admin</h1>' +
      '<p>For whoever runs the box: workers, models, the library, storage and accounts. Party settings stay on the phones.</p></div>' +
      (S.expiredNote ? '<div class="banner warn" role="status">' + ic('clock') + '<div><b>You were signed out</b><p>Your admin session ran out. Paste the key again, or open the admin link from the log.</p></div></div>' : '') +
      '<form id="sf" class="field" novalidate><label for="key">Admin key</label>' +
      '<div class="inrow"><input class="inp' + (S.signErr ? ' err' : '') + '" id="key" name="key" type="password" autocomplete="off" spellcheck="false" placeholder="Paste the key from the server log"' + (S.signErr ? ' aria-invalid="true" aria-describedby="kerr"' : '') + ' autofocus>' +
      '<button class="btn btn-ghost btn-sm" type="button" id="show" aria-pressed="false">Show</button></div>' +
      (S.signErr ? '<p class="ferr" id="kerr" role="alert">' + ic('alert') + '<span>That\'s not the admin key. Check you copied all of it, or open the admin link from the log.</span></p>' : '') +
      '<button class="btn btn-primary" type="submit">' + ic('key') + 'Sign in</button></form>' +
      '<p><a href="#key">Where\'s my admin key?</a></p>' +
      '<p class="note">Signing in keeps this browser in for 30 days. Prototype key: <code>' + esc(A.box.adminKey) + '</code></p></section></div>';
  }
  function wireSignin() {
    var f = $('#sf'); if (!f) { var b = $('#iam'); if (b) b.onclick = function () { S.guest = S.guestQ = false; history.replaceState(null, '', location.pathname + (S.signedIn ? '#home' : '#signin')); render(); }; return; }
    $('#show').onclick = function () { var k = $('#key'); var on = k.type === 'password'; k.type = on ? 'text' : 'password'; this.setAttribute('aria-pressed', on); this.textContent = on ? 'Hide' : 'Show'; };
    f.onsubmit = function (e) {
      e.preventDefault();
      if ($('#key').value.trim() === A.box.adminKey) { S.signErr = false; signIn(); }
      else { S.signErr = true; render(); $('#key').focus(); }
    };
  }
  function signIn() { S.signedIn = true; S.expiredNote = false; S.dev.expired = false; sessionStorage.setItem('enc-admin', 'in'); toast('Signed in on this browser until ' + A.box.sessionUntil); go('home'); }
  function signOut(all) {
    S.signedIn = false; sessionStorage.setItem('enc-admin', 'out');
    go('signin');
    toast(all ? 'Signed out everywhere. Every admin phone needs the key again.' : 'Signed out on this browser');
  }
  function vKey() {
    return '<div class="page">' + '<header class="phead"><a class="back" href="#' + (S.signedIn ? 'access' : 'signin') + '">' + ic('back') + (S.signedIn ? 'Admin access' : 'Admin sign-in') + '</a><h1 id="ph">Where\'s my admin key?</h1>' +
      '<p>Encore prints one admin link in the server log each time it starts. Open it on the phone or laptop you want to use. The key rides after the <code>#</code>, so it never reaches a log or a proxy.</p></header>' +
      '<section class="sect"><header><h2>1. Read it from the log</h2></header><div class="card">' +
      '<p>On the machine running Encore, in the folder with <code>compose.yaml</code>:</p>' +
      '<div class="pre"><code id="c1">docker compose logs core | grep "Admin link"</code><button class="btn btn-ghost btn-sm" type="button" data-copy="c1">Copy</button></div>' +
      '<p>It looks like this:</p><div class="pre"><code>[core] Admin link: http://192.168.1.20:3000/admin#k=' + esc(A.box.adminKey) + '</code></div></div></section>' +
      '<section class="sect"><header><h2>2. Logs gone? Restart for a new key</h2></header><div class="card">' +
      '<div class="pre"><code id="c2">docker compose restart core</code><button class="btn btn-ghost btn-sm" type="button" data-copy="c2">Copy</button></div>' +
      '<p>A new key is printed. Admin phones that were already signed in stay signed in. To lock them out, use <b>Sign out everywhere</b> in Admin access, then the new link.</p></div></section>' +
      '<section class="sect"><header><h2>3. Or set a fixed key</h2></header><div class="card">' +
      '<p>Set <code>ENCORE_ADMIN_TOKEN</code> in the core service\'s environment (at least 24 characters). The log line then shows <code>&lt;your ENCORE_ADMIN_TOKEN&gt;</code> instead of the key. Change it and restart to rotate.</p>' +
      '<div class="pre"><code id="c3">ENCORE_ADMIN_TOKEN=' + esc(A.box.adminKey) + '</code><button class="btn btn-ghost btn-sm" type="button" data-copy="c3">Copy</button></div></div></section></div>';
  }

  // ---------- A-20 Admin access ----------
  function vAccess() {
    var acc = S.accounts.filter(function (a) { return a.id === ME; })[0];
    return '<div class="page">' + head('access', 'The key, and who is signed in with it.') +
      '<div class="setgrp"><h3>This browser</h3><div class="setcard">' +
      '<div class="setr">' + ic('lock', 'si') + '<span class="tx"><b>Signed in on this browser</b><small>Until ' + esc(A.box.sessionUntil) + ' (30 days from the link)</small></span></div>' +
      '<button class="setr" type="button" id="so1">' + ic('back', 'si') + '<span class="tx"><b>Sign out</b><small>Just this browser. You\'ll need the key again here.</small></span>' + prov('api') + '</button>' +
      '<button class="setr" role="switch" aria-checked="' + (acc.admin ? 'true' : 'false') + '" type="button" id="useacc">' + ic('user', 'si') + '<span class="tx"><b>Use my login instead of the key</b><small>Phones where ' + esc(pname(ME)) + ' is logged in open Admin without the key</small></span><span class="end"><span class="tgl"><i>' + ic('check') + '</i></span></span></button>' +
      '</div></div>' +
      '<div class="setgrp"><h3>Every admin phone and laptop</h3><div class="setcard">' +
      '<div class="setr">' + ic('people', 'si') + '<span class="tx"><b>' + A.box.adminSessions + ' admin sessions are open</b><small>Encore keeps when each started and ends, not which phone it is</small></span></div>' +
      '<button class="setr danger" type="button" id="soall">' + ic('close', 'si') + '<span class="tx"><b>Sign out everywhere</b><small>Every admin session ends, including this one</small></span></button>' +
      '</div><p class="fn note">A new key at restart does not sign anyone out (owner decision, Dec 2). Use this after a restart to lock out old phones.</p></div>' +
      '<div class="setgrp"><h3>The key</h3><div class="setcard">' + linkRow('ac-link') +
      '<button class="setr danger" type="button" id="newkey">' + ic('restart', 'si') + '<span class="tx"><b>Make a new admin key</b><small>The old link stops working. Phones already signed in stay in.</small></span><span class="end">' + prov('be') + '</span></button></div>' +
      '<p class="fn note">Today a new key needs a restart of core (or a new <code>ENCORE_ADMIN_TOKEN</code>). Making one from here is new backend work.</p></div>' +
      '<div class="setgrp"><h3>Help</h3><div class="setcard"><a class="setr" href="#key">' + ic('key', 'si') + '<span class="tx"><b>Where\'s my admin key?</b><small>The log line, a fixed key, a new key</small></span><span class="end">' + ic('back', 'chev') + '</span></a></div></div></div>';
  }
  function wireAccess() {
    $('#so1').onclick = function () { signOut(false); };
    $('#soall').onclick = function () { confirmIt('Sign out everywhere?', 'All ' + A.box.adminSessions + ' admin sessions end, including this laptop. Anyone who needs Admin again opens the link from the server log.', 'Sign out everywhere', function () { signOut(true); }); };
    wireLinks($('#main'));
    $('#newkey').onclick = function () { confirmIt('Make a new admin key?', 'The admin link in the log and on this page change. Anyone with the old link can\'t sign in with it. Phones and laptops already signed in stay signed in; use Sign out everywhere to end those too.', 'Make a new key', function () { toast('New admin key made · copy the new link'); }); };
    $('#useacc').onclick = function () { var a = S.accounts.filter(function (x) { return x.id === ME; })[0]; setAdmin(a, !a.admin); };
  }

  // ---------- A-06 Admin home ----------
  function freeGb() { return S.dev.storagelow ? S.storage.lowFreeGb : +S.storage.freeGb.toFixed(1); }
  // R4B-08: what guests asked. Live asks come from the phone through party.js (tap "Ask Ruth" on the phone in this
  // browser and it shows here); Dev > "A guest asked" adds the sample one. A fresh ask reads "just now" on the mock clock.
  function allAsks() {
    var live = P.asked().map(function (k) { return { by: k.by, check: k.check, name: k.name, at: NOW - Math.max(0, Date.now() - k.at) }; });
    var dev = S.dev.asked ? A.asks.filter(function (d) { return !live.some(function (k) { return k.check === d.check; }); }) : [];
    return live.concat(dev);
  }
  // Needs you. id: the room-level box warning a check matches on phones (maker, storage, join), so it can be hidden
  // for the room (decision 2) and say who hid it.
  function checks() {
    var ws = workers(), out = [], bl = blocked();
    var up = ws.filter(online);
    var guests = 'Ready songs still play. Guests see "' + phoneMaker() + '"';
    if (!up.length) out.push({ k: 'no', id: 'maker', t: 'No worker connected', p: ((N.problems.maker && N.problems.maker.admin) || 'No worker is online: new songs wait in the queue.') + ' ' + guests, fix: '<a class="btn btn-ghost btn-sm" href="#workers">How to start a worker</a>' });
    else bl.forEach(function (t) { out.push({ k: 'no', id: 'maker', t: 'No worker ' + JOBN[t], p: 'New songs can\'t be made: they wait in the queue. ' + guests, fix: '<a class="btn btn-ghost btn-sm" href="#workers">Open Workers</a>' }); });
    ws.forEach(function (w) {
      if (w.status === 'offline') out.push({ k: 'warn', t: w.name + ' is offline', p: 'Last seen ' + ago(w.lastSeen) + '. Its settings are kept for when it comes back.', fix: '<a class="btn btn-ghost btn-sm" href="#worker/' + w.id + '">Open ' + esc(w.name) + '</a>' });
      var m = missingModel(w);
      if (m && w.status !== 'offline') out.push({ k: 'warn', t: w.name + ' can\'t run its stem model', p: model('stems', m).label + ' is not on this worker, so it takes no stem jobs until you pick one it has.', fix: '<a class="btn btn-ghost btn-sm" href="#worker/' + w.id + '">Pick a model</a>' });
    });
    if (S.dev.storagelow) out.push({ k: 'no', id: 'storage', t: 'Storage is nearly full', p: ((N.problems.storage && N.problems.storage.admin) || 'Only {free} GB left under the cap.').replace('{free}', freeGb()) + ' New songs stop being saved at ' + S.storage.stopGb + ' GB. Ready songs still play.', fix: '<a class="btn btn-ghost btn-sm" href="#storage">Clear space</a>' });
    if (S.dev.plainhttp) out.push({ k: 'warn', id: 'join', t: 'Phones join over plain http', p: 'Joining works. Copy link, keeping the screen awake and key change on the TV need https.', fix: '<a class="btn btn-ghost btn-sm" href="#network">How to fix</a>' });
    if (!S.dev.first) {
      // Decision 3: a song that failed tonight is told to the admin here, with the rule the singer and the room hear
      A.failed.filter(function (f) { return f.tonight; }).forEach(function (f) { out.push({ k: 'info', t: title(f.mediaId) + ' couldn\'t be made', p: failText(f) + ' Nothing else happens to it until you re-make it.', fix: '<a class="btn btn-ghost btn-sm" href="#log/' + f.mediaId + '">Open its log</a>' }); });
      // R4B-08: "Ask the box's admin" from a guest's Ready for tonight
      allAsks().forEach(function (k) { out.push({ k: 'info', t: pname(k.by) + ' asked about ' + k.name, p: ago(k.at).replace(/^./, function (c) { return c.toUpperCase(); }) + ', from Room settings › Ready for tonight. Their phone shows "Not ready · Asked" until it\'s fixed.', fix: '<a class="btn btn-ghost btn-sm" href="#workers">Open Workers</a><button class="btn btn-quiet btn-sm" type="button" data-seen>Mark as seen</button>' }); });
      var rep = openReps().length;
      if (rep) out.push({ k: 'info', t: rep + ' lyrics problems reported', p: 'Guests tapped "Report a lyrics problem". Only you can fix the words.', fix: '<a class="btn btn-ghost btn-sm" href="#library/reports">Open reports</a>' });
    }
    // A room-level warning can be hidden on phones for tonight (host or admin), and says who hid it
    out.forEach(function (c) {
      if (!c.id) return;
      var h = hiddenOf(c.id);
      c.tag = h ? hidTag(h) : '';
      c.fix += h ? '<button class="btn btn-quiet btn-sm" type="button" data-unhide="' + c.id + '">Show on phones again</button>' : '<button class="btn btn-quiet btn-sm" type="button" data-hide="' + c.id + '">Hide on phones tonight</button>';
    });
    return out;
  }
  function ckRow(c) {
    var w = { ok: 'Ready', warn: 'Check', no: 'Not ready', info: 'New' }[c.k];
    return '<div class="ck ' + c.k + '"><span class="stt">' + ic(c.k === 'ok' ? 'check' : c.k === 'info' ? 'info' : 'alert') + w + '</span><div class="bd"><b>' + esc(c.t) + '</b>' + (c.tag || '') + '<p>' + esc(c.p) + '</p></div>' + (c.fix ? '<div class="fx">' + c.fix + '</div>' : '') + '</div>';
  }
  var CKN = { maker: 'Making new songs', storage: 'Room for new songs', join: 'Phones can join' };
  // Decision 2: the room-wide hides, with who and when. Guests can only hide a warning on their own phone.
  function hiddenSect() {
    var rows = S.hidden.map(function (h) {
      return '<div class="setr">' + ic('info', 'si') + '<span class="tx"><b>' + esc(CKN[h.check] || h.check) + '</b><small>Hidden on every phone in ' + esc(N.room) + ' by ' + esc(pname(h.by)) + ' (' + h.role + ') at ' + clock(h.at) + '. The TV and Admin still show it.</small></span>' +
        '<span class="end"><button class="btn btn-ghost btn-sm" type="button" data-unhide="' + h.check + '">Show it again</button></span></div>';
    }).join('');
    return '<section class="sect" aria-labelledby="hid"><header><h2 id="hid">Hidden on phones</h2></header><div class="setcard">' +
      (rows || '<div class="setr">' + ic('check', 'si') + '<span class="tx"><b>No box warning is hidden for the room</b><small>A guest can hide one on their own phone only. Hiding one for everyone takes the host or an admin.</small></span></div>') + '</div></section>';
  }
  function wireHome() {
    var g = $('#glq'); if (g) g.onclick = openBox;
    document.querySelectorAll('[data-hide]').forEach(function (b) { b.onclick = function () { var id = b.dataset.hide, h = { check: id, by: ME, role: 'admin', at: NOW }; S.hidden.push(h); render(); toast('Hidden on phones in ' + N.room + ' tonight · Admin and the TV still show it', function () { S.hidden = S.hidden.filter(function (x) { return x !== h; }); render(); }); }; });
    document.querySelectorAll('[data-unhide]').forEach(function (b) { b.onclick = function () { var id = b.dataset.unhide, old = S.hidden.slice(); S.hidden = S.hidden.filter(function (x) { return x.check !== id; }); render(); toast('Showing on every phone again', function () { S.hidden = old; render(); }); }; });
    document.querySelectorAll('[data-seen]').forEach(function (b) { b.onclick = function () { var was = S.dev.asked, kept = P.asked(); S.dev.asked = false; P.askedClear(); render(); toast('Marked as seen', function () { S.dev.asked = was; kept.forEach(function (k) { P.ask(k.check, k.by); }); render(); }); }; });
    document.querySelectorAll('[data-remk]').forEach(function (b) { b.onclick = remakeClick(b); });
  }
  function summary() {
    var ws = workers(), up = ws.filter(online), gpu = up.filter(function (w) { return w.device === 'gpu'; }).length;
    var waiting = A.queue.filter(function (j) { return j.status === 'queued'; }).length;
    return ws.length + ' workers · ' + gpu + ' GPU · ' + (ws.length - up.length) + ' offline · ' + A.queue.length + ' being made' + (waiting ? ', ' + waiting + ' waiting' : '');
  }
  function vHome() {
    var ws = workers();
    // R2-19: on the phone's Status tab, At a glance and the pill already say these facts, so no subtitle
    var h = '<div class="page">' + head('home', S.dev.first ? 'Encore is running. Four steps, one of them optional, and the box is ready.' : ph() ? '' : summary());
    if (ph() && !S.dev.first) {
      // Phone: the four checks an admin opens Admin for, one tap each
      var p = pulse(), wk = p.bl.length ? 'no' : p.off || p.mis ? 'warn' : 'ok';
      h += '<div class="setgrp"><h3>At a glance</h3><div class="setcard">' +
        '<a class="setr" href="#workers">' + ic('server', 'si') + '<span class="tx"><b>Workers</b>' + stat(wk, p.up.length + ' of ' + p.ws.length + ' online' + (p.bl.length ? ' · can\'t make songs' : p.mis ? ' · 1 model missing' : '')) + '</span><span class="end">' + ic('back', 'chev') + '</span></a>' +
        '<button class="setr" type="button" id="glq">' + ic('queue', 'si') + '<span class="tx"><b>Being made</b>' + stat(p.bl.length && p.wait ? 'no' : 'info', p.run + ' running · ' + p.wait + (p.bl.length && p.wait ? ' on hold' : ' waiting')) + '</span><span class="end">' + ic('back', 'chev') + '</span></button>' +
        '<a class="setr" href="#metrics/fails">' + ic('alert', 'si') + '<span class="tx"><b>Failed today</b>' + stat(p.fails.length ? 'warn' : 'ok', p.fails.length ? p.fails.length + ' attempts failed or retried' : 'Nothing failed') + '</span><span class="end">' + ic('back', 'chev') + '</span></a>' +
        '<a class="setr" href="#access">' + ic('key', 'si') + '<span class="tx"><b>Admin key and link</b><small>Copy the link, sign out, a new key</small></span><span class="end">' + ic('back', 'chev') + '</span></a></div></div>';
    }
    if (S.dev.first) {
      // R4B-19: four steps, one optional; nothing is "done" yet; Test needs a connected worker
      var steps = [
        { t: 'Connect a worker', p: 'A worker makes songs singable. Docker ships one; start it on this machine or another one.', cmd: 'docker compose up -d worker', href: '#workers', b: 'Open Workers', k: 'no', s: 'To do' },
        { t: 'Check the models', p: 'The defaults are fine to start: Demucs for the voice, word-by-word timing, Whisper base.', href: '#profile', b: 'Open Model profile', k: 'ask', s: 'Optional' },
        { t: 'Test the worker', p: 'Runs a 20-second sample through each step. Nothing goes in the library.', b: 'Test a worker', k: 'ask', s: 'After step 1', off: 'Connect a worker first' },
        { t: 'Check phones can reach the box', p: 'Guests open ' + A.box.lan + ' from the QR on the TV.', href: '#network', b: 'Check the join address', k: 'no', s: 'To do' }
      ];
      h += '<section class="card" aria-labelledby="fr"><header><h2 id="fr">First run</h2>' + tag('info', '0 of 3 done · 1 optional') + '</header><ol class="checks" style="list-style:none;margin:0;padding:0">' +
        steps.map(function (s, i) {
          return '<li class="ck ' + (s.k === 'ask' ? 'ask' : 'no') + '"><span class="stt">' + ic(s.k === 'ask' ? 'clock' : 'alert') + esc(s.s) + '</span><div class="bd"><b>' + (i + 1) + '. ' + esc(s.t) + '</b><p>' + esc(s.p) + '</p>' +
            (s.cmd ? '<div class="pre"><code id="fc' + i + '">' + esc(s.cmd) + '</code><button class="btn btn-ghost btn-sm" type="button" data-copy="fc' + i + '">Copy</button></div>' : '') + '</div><div class="fx">' +
            (s.off ? '<button class="btn btn-ghost btn-sm" type="button" disabled aria-describedby="fo' + i + '">' + esc(s.b) + '</button><small id="fo' + i + '">' + esc(s.off) + '</small>' : '<a class="btn btn-ghost btn-sm" href="' + s.href + '">' + esc(s.b) + '</a>') + '</div></li>';
        }).join('') + '</ol><p class="note">The party side (TV, sound, a test song) is set up by any guest on Room settings › Ready for tonight. It doesn\'t need the key.</p></section>';
    }
    var c = checks();
    h += '<section class="sect" aria-labelledby="needs"><header><h2 id="needs">Needs you</h2></header>' +
      (c.length ? '<div class="checks">' + c.map(ckRow).join('') + '</div>' : '<div class="checks">' + ckRow({ k: 'ok', t: 'Everything is ready', p: 'Workers are up, models are on every worker, storage has room.' }) + '</div>') + '</section>';
    if (!S.dev.first) {
      h += hiddenSect();
      h += '<div class="grid2"><section class="sect" aria-labelledby="now"><header><h2 id="now">Making right now</h2><a class="lnk" href="#metrics">All metrics</a></header>' +
        (A.queue.length ? '<div class="list">' + A.queue.map(function (j) {
          var L = qline(j);
          return '<a class="item" href="#log/' + j.mediaId + '"><span class="art" style="--c:' + song(j.mediaId).c + '" aria-hidden="true"></span><span class="tx"><b>' + esc(title(j.mediaId)) + '</b><small>' + esc(JT[j.jobType]) + ' · ' + esc(L.sub) + '</small><small>' + esc(forWho(j)) + '</small></span>' + L.st + '</a>';
        }).join('') + '</div>' : '<div class="card">' + stat('ok', 'Nothing is being made. Every song in the line is ready.') + '</div>') + '</section>' +
        '<section class="sect" aria-labelledby="box"><header><h2 id="box">The box</h2></header><div class="card"><dl class="facts">' +
        '<div><dt>Songs made this week</dt><dd>' + made(7) + '</dd></div><div><dt>Typical time to ready</dt><dd>' + dur(median(readyTimes(fa({ days: 7 })))) + '</dd></div>' +
        '<div><dt>Room for songs</dt><dd>' + freeGb() + ' GB left</dd></div><div><dt>Tonight\'s host</dt><dd>' + (S.rooms[0].host ? esc(pname(S.rooms[0].host)) : 'Nobody yet') + '</dd></div><div><dt>Version</dt><dd>' + esc(A.box.version) + '</dd></div></dl></div></section></div>';
    }
    return h + '</div>';
  }
  var JT = { fetch: 'Download', stems: 'Split the voice', align: 'Time the lyrics', 'stems-upgrade': 'Better stems', 'stems-remake': 'Re-make sound', 'align-remake': 'Re-make lyrics' };

  // ---------- A-07 Workers ----------
  function wStatus(w) {
    if (w.status === 'offline') return stat('off', 'Offline · last seen ' + ago(w.lastSeen));
    if (missingModel(w)) return stat('warn', 'Has a problem: model missing');
    return w.now ? stat('ok', 'Working') : stat('ok', 'Idle');
  }
  // R4B-17: an offline worker's jobs are all grey; the ones it will take again say "when back"
  function doesChips(w) {
    var off = w.status === 'offline';
    return '<span class="chips">' + [['fetch', 'Download'], ['stems', 'Stems'], ['align', 'Lyrics']].map(function (d) {
      return !w.does[d[0]] ? tag('', d[1] + ' off', 'close') : off ? tag('', d[1] + ' · when back', 'clock') : tag('ok', d[1], 'check');
    }).join('') + '</span>';
  }
  function vWorkers() {
    var ws = workers();
    var bl = blocked();
    var h = '<div class="page">' + head('workers', ws.length ? summary() : 'Workers make songs singable: download, split the voice, time the lyrics.');
    if (bl.length) h += '<div class="banner no">' + ic('alert') + '<div><b>No online worker ' + esc(bl.map(function (t) { return JOBN[t]; }).join(' or ')) + '</b><p>New songs can\'t be made: they wait in the queue. Ready songs still play. Turn the job back on for a worker below.</p></div></div>';
    if (!ws.length) {
      return h + '<section class="card"><h2>No workers connected</h2><p>Songs that are already ready still play. Start a worker on this machine, or on any computer that can reach it:</p>' +
        '<div class="pre"><code id="w1">docker compose up -d worker</code><button class="btn btn-ghost btn-sm" type="button" data-copy="w1">Copy</button></div>' +
        '<p class="note">Another computer needs <code>ENCORE_CORE_URL=ws://192.168.1.20:3000/ws?role=worker</code> and the worker token (<code>ENCORE_WORKER_TOKEN</code>, shown here as <code>---- 7f3a</code>).</p></section></div>';
    }
    h += '<div class="list">' + ws.map(function (w) {
      var ov = overrides(w).length, mis = missingModel(w);
      return '<a class="item' + (w.status === 'offline' ? ' off' : '') + '" href="#worker/' + w.id + '"><span class="devbadge" aria-hidden="true">' + (w.device === 'gpu' ? 'GPU' : 'CPU') + '</span>' +
        '<span class="tx"><b>' + esc(w.name) + ' <small class="mono">' + esc(w.id) + '</small></b><small>' + esc(w.machine) + ' · ' + w.cpu + ' cores · ' + esc(w.mem) + (w.gpu ? ' · ' + esc(w.gpu) + ', ' + esc(w.vram) : ' · no GPU') + '</small>' +
        wStatus(w) + (w.now ? '<small>Now: ' + esc(w.now.what) + ' <i>' + esc(title(w.now.song)) + '</i> · ' + w.now.pct + '%</small>' : '') + doesChips(w) + '</span>' +
        '<span class="end">' + (mis ? tag('warn', 'Can\'t run its model', 'alert') : '') + (ov ? tag('info', ov + ' changed from default') : '') + ic('back', 'chev') + '</span></a>';
    }).join('') + '</div><p class="note">' + prov('log') + ' Name, machine, device and current job come from each worker\'s hello and heartbeat. ' + prov('be') + ' Offline workers and "last seen" need a saved worker list (B1).</p>';
    return h + '</div>';
  }

  // ---------- Job cards, shared by A-08 Worker detail and A-09 Model profile ----------
  function usesCount(key, val) { var ws = workers(); return ws.filter(function (w) { return eff(w, key) === val; }).length + ' of ' + ws.length + ' workers use this'; }
  function lineState(w, key) {
    if (!w) { var n = workers().filter(function (x) { return x.over[key] !== undefined; }).length; return '<span class="chg">' + esc(usesCount(key, S.profile[key])) + (n ? ' · ' + n + ' changed' : '') + '</span>'; }
    if (w.over[key] !== undefined) return '<span class="chg">' + ic('info', 'i') + 'Changed from default · <button class="lnk" type="button" data-reset="' + key + '">Reset</button></span>';
    return '<span class="note">Default</span>';
  }
  function slider(w, key, kind, list, label) {
    var cur = w ? eff(w, key) : S.profile[key];
    var idx = list.indexOf(cur), custom = idx < 0;
    if (custom) { var r = model(kind, cur).rank || 0; idx = 0; list.forEach(function (id, i) { if ((model(kind, id).rank || 0) <= r) idx = i; }); }
    var names = list.map(function (id, i) { return i === 0 ? 'Faster' : i === list.length - 1 ? 'Better' : 'Balanced'; });
    var text = custom ? 'Custom · ' + model(kind, cur).label : names[idx] + ' · ' + model(kind, list[idx]).label;
    return '<div class="setr stack"><span class="tx"><b id="lb-' + key + '-q">' + esc(label) + '</b><small>Picks the model for you. Moving it replaces a hand-picked one.</small></span><span class="end"><span class="qs">' +
      '<input type="range" min="0" max="' + (list.length - 1) + '" step="1" value="' + idx + '" data-q="' + key + '" data-list="' + list.join(',') + '" aria-labelledby="lb-' + key + '-q" aria-valuetext="' + esc(text) + '">' +
      '<span class="ends"><span>Faster</span><output>' + esc(text) + '</output><span>Better</span></span></span></span></div>';
  }
  function select(w, key, kind, label, help) {
    var cur = w ? eff(w, key) : S.profile[key];
    var miss = w && kind === 'stems' && w.has.indexOf(cur) < 0;
    var opts = A.models[kind].map(function (m) {
      var no = w && kind === 'stems' && w.has.indexOf(m.id) < 0;
      return '<option value="' + m.id + '"' + (m.id === cur ? ' selected' : '') + (no && m.id !== cur ? ' disabled' : '') + '>' + esc(m.label + (no ? ' · Not on this worker' : m.note ? ' · ' + m.note : '')) + '</option>';
    }).join('');
    var slow = w && w.device === 'cpu' && (model(kind, cur).slowCpu || cur === 'bs-roformer-1297');
    if (ph()) {
      // Phone: a Settings row (name, value, chevron) that opens a picker sheet, instead of a native select
      return '<button class="setr' + (miss ? ' missing' : '') + '" type="button" data-pickm="' + key + '" data-kind="' + kind + '" data-label="' + esc(label) + '">' +
        '<span class="tx"><b>' + esc(label) + (slow ? tag('warn', 'Slow on CPU') : '') + '</b>' + (miss ? '<small>' + ic('alert', 'i') + ' Not on this worker. Pick one it has.</small>' : '') +
        '<span class="val">' + esc(model(kind, cur).label) + '</span>' + (w && w.over[key] !== undefined ? '<span class="chg">' + ic('info', 'i') + 'Changed from default</span>' : '') + '</span><span class="end">' + ic('back', 'chev') + '</span></button>';
    }
    return '<div class="setr stack' + (miss ? ' missing' : '') + '"><span class="tx"><b><label for="s-' + key + '">' + esc(label) + '</label>' + (slow ? tag('warn', 'Slow on CPU') : '') + '</b>' +
      (miss ? '<small>' + ic('alert', 'i') + ' Not on this worker. It takes no stem jobs until you pick a model it has. It never swaps models by itself.</small>' : help ? '<small>' + esc(help) + '</small>' : '') + lineState(w, key) + '</span>' +
      '<span class="end"><select class="sel" id="s-' + key + '" data-k="' + key + '">' + opts + '</select></span></div>';
  }
  function stepper(w, type, label) {
    var v = w.at[type];
    return '<div class="setr"><span class="tx"><b id="at-' + type + '">' + esc(label) + '</b><small>Today it\'s set when the worker starts</small></span><span class="end mstep" role="group" aria-labelledby="at-' + type + '"><button type="button" aria-label="Fewer" data-at="' + type + '" data-d="-1"' + (v <= 1 ? ' disabled' : '') + '>' + ic('minus') + '</button><output>' + v + '</output><button type="button" aria-label="More" data-at="' + type + '" data-d="1"' + (v >= 4 ? ' disabled' : '') + '>' + ic('plus') + '</button></span></div>';
  }
  function onOff(w, type, label) {
    return '<button class="setr" type="button" role="switch" aria-checked="' + !!w.does[type] + '" data-does="' + type + '">' + ic(type === 'fetch' ? 'down' : type === 'stems' ? 'guide' : 'music', 'si') + '<span class="tx"><b>' + esc(label) + '</b><small>' + (w.does[type] ? 'On' : 'Off: jobs go to other workers') + '</small></span><span class="end"><span class="tgl"><i>' + ic('check') + '</i></span></span></button>';
  }
  function jobCards(w) {
    var off = function (t) { return w && !w.does[t] ? ' off' : ''; };
    var h = '<div class="setgrp"><h3>Download</h3><div class="setcard' + off('fetch') + '">' + (w ? onOff(w, 'fetch', 'Let this worker download songs') : '') +
      '<div class="setr"><span class="tx"><b>Audio source</b><small>Where songs come from. Change sources on <a href="#sources">Sources</a>.</small>' + lineState(w, 'fetcher') + '</span><span class="end"><span class="val">YouTube (yt-dlp)</span></span></div>' +
      (w ? stepper(w, 'fetch', 'Downloads at once') : '') + '</div></div>';
    h += '<div class="setgrp"><h3>Split the voice (stems)</h3><div class="setcard' + off('stems') + '">' + (w ? onOff(w, 'stems', 'Let this worker split stems') : '') +
      slider(w, 'stemsModel', 'stems', A.models.stemsSlider, 'Quality vs speed') + select(w, 'stemsModel', 'stems', 'Stem model', w ? (w.zoo ? 'Plus ' + w.zoo + ' models from its model zoo' : 'Only the built-in models') : 'Every worker uses this unless it changes it') +
      (w ? stepper(w, 'stems', 'Songs split at once') + '<div class="setr"><span class="tx"><b>Device</b><small>Set by <code>ENCORE_DEVICE</code>, needs a worker restart</small></span><span class="end"><span class="val">' + (w.device === 'gpu' ? 'GPU (' + esc(w.gpu) + ')' : 'CPU, ' + w.cpu + ' cores') + '</span></span></div>' :
        '<button class="setr" type="button" role="switch" aria-checked="' + S.profile.upgrade + '" data-pt="upgrade">' + ic('star', 'si') + '<span class="tx"><b>Make a better copy later</b><small>After the first pass, re-split with ' + esc(model('stems', S.profile.upgradeModel).label) + ' when a worker is free</small></span><span class="end"><span class="tgl"><i>' + ic('check') + '</i></span></span></button>') + '</div></div>';
    h += '<div class="setgrp"><h3>Time the lyrics</h3><div class="setcard' + off('align') + '">' + (w ? onOff(w, 'align', 'Let this worker time lyrics') : '') +
      '<div class="setr stack"><span class="tx"><b id="lb-sync">Lyric timing</b>' + lineState(w, 'syncMode') + '</span><span class="end"><span class="seg" role="group" aria-labelledby="lb-sync" style="grid-template-columns:repeat(2,minmax(0,1fr))">' +
      A.models.sync.map(function (m) { var on = (w ? eff(w, 'syncMode') : S.profile.syncMode) === m.id; return '<button type="button" aria-pressed="' + on + '" data-sync="' + m.id + '">' + (on ? ic('check') : '') + esc(m.label) + '</button>'; }).join('') + '</span></span></div>' +
      select(w, 'aligner', 'aligner', 'Timer (aligner) model', w ? 'Today it\'s loaded once when the worker starts' : 'Fits the words to the voice, in English') +
      slider(w, 'asrModel', 'asr', A.models.asr.map(function (m) { return m.id; }), 'Lyrics reader quality') +
      select(w, 'asrModel', 'asr', 'Lyrics reader (Whisper)', 'Listens to the voice when no lyric text is found') + '</div></div>';
    return h;
  }
  function wireCards(w) {
    var target = function (key, val) {
      if (w) { if (val === S.profile[key]) delete w.over[key]; else w.over[key] = val; }
      else S.profile[key] = val;
      render();
      toast(w ? 'Saved · ' + w.name + ' checked it can load ' + (model(key === 'asrModel' ? 'asr' : key === 'aligner' ? 'aligner' : 'stems', val).label || val) : 'Saved · new jobs use it; running jobs finish as they were', w ? null : undefined);
    };
    document.querySelectorAll('[data-k]').forEach(function (s) { s.onchange = function () { target(s.dataset.k, s.value); }; });
    document.querySelectorAll('[data-pickm]').forEach(function (b) {
      b.onclick = function () {
        var key = b.dataset.pickm, kind = b.dataset.kind, cur = w ? eff(w, key) : S.profile[key];
        sheet({
          title: b.dataset.label, body: (w ? '<p class="note">For ' + esc(w.name) + ' only. Default: ' + esc(model(kind, S.profile[key]).label) + '.</p>' : '<p class="note">Every worker uses this unless it changes it.</p>') +
            '<div class="setcard" role="radiogroup" aria-label="' + esc(b.dataset.label) + '">' + A.models[kind].map(function (m) {
              var no = w && kind === 'stems' && w.has.indexOf(m.id) < 0;
              return '<button class="setr opt" type="button" role="radio" aria-checked="' + (m.id === cur) + '" data-mv="' + m.id + '"' + (no ? ' disabled' : '') + '><span class="tx"><b>' + esc(m.label) + '</b>' +
                (no ? '<small>Not on this worker</small>' : m.note ? '<small>' + esc(m.note) + '</small>' : '') + '</span>' + ic('check', 'tick') + '</button>';
            }).join('') + '</div>' + (w && w.over[key] !== undefined ? '<button class="btn btn-quiet btn-sm" type="button" id="pm-reset">Reset to the default</button>' : ''),
          wire: function (sh) {
            sh.querySelectorAll('[data-mv]').forEach(function (o) { o.onclick = function () { closeSheet(); target(key, o.dataset.mv); }; });
            var rs = sh.querySelector('#pm-reset'); if (rs) rs.onclick = function () { closeSheet(); target(key, S.profile[key]); };
          }
        });
      };
    });
    document.querySelectorAll('[data-q]').forEach(function (r) { r.onchange = function () { target(r.dataset.q, r.dataset.list.split(',')[+r.value]); }; });
    document.querySelectorAll('[data-sync]').forEach(function (b) { b.onclick = function () { target('syncMode', b.dataset.sync); }; });
    document.querySelectorAll('[data-reset]').forEach(function (b) { b.onclick = function () { var k = b.dataset.reset, old = w.over[k]; delete w.over[k]; render(); toast('Back to the default: ' + (k === 'stemsModel' ? model('stems', S.profile[k]).label : S.profile[k]), function () { w.over[k] = old; render(); }); }; });
    // R4B-02: every job-type change has Undo; switching off the last online worker for a job type warns first
    document.querySelectorAll('[data-does]').forEach(function (b) {
      b.onclick = function () {
        var t = b.dataset.does, on = !w.does[t];
        var busy = w.now && w.now.type === t;
        var apply = function () {
          w.does[t] = on; render();
          toast(w.name + (on ? ' takes ' : ' no longer takes ') + JT[t].toLowerCase() + ' jobs' + (!on && busy ? ' · its current song finishes first' : ''), function () { w.does[t] = !on; render(); });
        };
        var others = workers().some(function (x) { return x.id !== w.id && takes(x, t); });
        if (!on && online(w) && !others) {
          confirmIt('No worker will be able to make new songs', '<p>' + esc(w.name) + ' is the last online worker that ' + JOBN[t] + '. Turn it off and new songs can\'t be made: they wait in the queue, and guests see "' + esc(phoneMaker()) + '"</p><p>Ready songs still play.' + (busy ? ' The song it\'s working on now finishes first.' : '') + '</p>', 'Turn it off', apply);
        } else apply();
      };
    });
    document.querySelectorAll('[data-at]').forEach(function (b) { b.onclick = function () { var t = b.dataset.at; w.at[t] = Math.max(1, Math.min(4, w.at[t] + +b.dataset.d)); render(); toast('Saved · ' + w.name + ' restarts its ' + (t === 'fetch' ? 'downloader' : 'worker') + ' between songs'); }; });
    document.querySelectorAll('[data-pt]').forEach(function (b) { b.onclick = function () { var k = b.dataset.pt; S.profile[k] = !S.profile[k]; render(); toast('Saved'); }; });
  }

  // ---------- A-08 Worker detail ----------
  function vWorker(id) {
    var w = workers().filter(function (x) { return x.id === id; })[0];
    if (!w) return '<div class="page">' + head('worker', 'That worker isn\'t connected and isn\'t in the saved list.', '', 'workers') + '<a class="btn btn-ghost" href="#workers">Back to Workers</a></div>';
    var real = worker(id);
    var jobs = A.attempts.filter(function (a) { return a.workerId === id; }).slice(-10).reverse();
    var ov = overrides(real).length;
    var h = '<div class="page">' + head('worker', esc(w.machine), '<span class="tag mono">' + esc(w.id) + '</span>' + wStatus(w), 'workers').replace('>Worker<', '>' + esc(w.name) + '<');
    if (w.status === 'offline') h += '<div class="banner warn">' + ic('clock') + '<div><b>Offline since ' + esc(clock(w.lastSeen)) + ' (' + ago(w.lastSeen) + ')</b><p>Its settings below are kept and apply when it reconnects with the same id. ' + prov('be') + '</p></div></div>';
    h += '<div class="btns"><button class="btn btn-primary" type="button" id="test"' + (w.status === 'offline' ? ' disabled' : '') + '>' + ic('check') + 'Test this worker</button>' +
      '<button class="btn btn-ghost" type="button" id="rename">Rename</button>' + (ov ? '<button class="btn btn-quiet" type="button" id="resetall">Reset all ' + ov + ' to default</button>' : '') +
      (w.status === 'offline' ? '<button class="btn btn-danger" type="button" id="forget">Forget this worker</button>' : '') + '</div>' +
      (w.status === 'offline' ? '<p class="note">Test needs the worker online.</p>' : '');
    h += '<div class="grid2"><div class="sect">' + jobCards(real) + '</div><div class="sect">' +
      '<section class="card" aria-labelledby="mf"><header><h2 id="mf">Machine</h2>' + prov('log') + '</header><dl class="facts">' +
      '<div><dt>Device</dt><dd>' + (w.device === 'gpu' ? 'GPU · ' + esc(w.gpu) : 'CPU only') + '</dd></div><div><dt>GPU memory</dt><dd>' + esc(w.vram || 'none') + '</dd></div>' +
      '<div><dt>CPU</dt><dd>' + w.cpu + ' cores</dd></div><div><dt>Memory</dt><dd>' + esc(w.mem) + '</dd></div><div><dt>Worker version</dt><dd>' + esc(w.version) + '</dd></div><div><dt>Runs in</dt><dd>' + (w.container ? 'Docker' : 'Directly') + '</dd></div></dl></section>' +
      '<section class="sect" aria-labelledby="lj"><header><h2 id="lj">Last 10 jobs</h2>' + prov('log') + '</header><div class="list">' +
      (jobs.length ? jobs.map(function (a) {
        return '<a class="item" href="#log/' + a.mediaId + '"><span class="tx"><b>' + esc(title(a.mediaId)) + '</b><small>' + esc(JT[a.jobType]) + (a.model ? ' · ' + esc(a.model) : '') + (a.asrModel ? ' · Whisper ' + esc(a.asrModel) : '') + ' · ' + when(a.enqueuedAt) + '</small></span><span class="end num">' + dur(a.finishedAt - a.startedAt) + ' ' + (a.outcome === 'ready' ? stat('ok', 'Ready') : stat('no', a.outcome === 'abandoned' ? 'Retried' : 'Failed')) + '</span></a>';
      }).join('') : '<p class="item note">No jobs yet.</p>') + '</div></section></div></div>';
    return h + '</div>';
  }
  function wireWorker(id) {
    var w = worker(id); if (!w) return;
    wireCards(w);
    var t = $('#test'); if (t) t.onclick = function () { openTest(id); };
    var r = $('#rename'); if (r) r.onclick = function () {
      sheet({ title: 'Rename ' + w.name, body: '<div class="field"><label for="nn">Name</label><input class="inp" id="nn" value="' + esc(w.name) + '" maxlength="24" autofocus><small>The id <code>' + esc(w.id) + '</code> stays the same.</small></div>',
        foot: '<button class="btn btn-primary" type="button" id="nsave">Save</button>', wire: function (sh) { sh.querySelector('#nsave').onclick = function () { var v = sh.querySelector('#nn').value.trim(); if (!v) return; w.name = v; closeSheet(); render(); toast('Renamed to ' + v); }; } });
    };
    var ra = $('#resetall'); if (ra) ra.onclick = function () { var old = clone(w.over); overrides(w).forEach(function (k) { delete w.over[k]; }); render(); toast(w.name + ' uses the default profile again', function () { w.over = old; render(); }); };
    var f = $('#forget'); if (f) f.onclick = function () { confirmIt('Forget ' + w.name + '?', 'It leaves the list and its settings are deleted. If it connects again it shows up as new, with the default profile.', 'Forget it', function () { S.workers = S.workers.filter(function (x) { return x.id !== id; }); go('workers'); toast(w.name + ' forgotten'); }); };
  }

  // ---------- A-09 Model profile ----------
  function vProfile() {
    var ceil = [['none', 'No limit'], ['htdemucs_ft', 'Up to Demucs fine-tuned'], ['htdemucs', 'Up to Demucs (fastest)']];
    return '<div class="page">' + head('profile', 'What every worker does unless its own page changes it. New jobs use changes; running jobs finish as they were.') +
      '<div class="grid2"><div class="sect">' + jobCards(null) + '</div><div class="sect">' +
      '<div class="setgrp"><h3>Rooms</h3><div class="setcard" role="radiogroup" aria-labelledby="ceil-h"><div class="setr"><span class="tx"><b id="ceil-h">Highest quality any room may ask for</b><small>Was the room\'s Quality setting. Better models cost worker time.</small></span></div>' +
      ceil.map(function (c) { return '<button class="setr opt" type="button" role="radio" aria-checked="' + (S.profile.ceiling === c[0]) + '" data-ceil="' + c[0] + '"><span class="tx"><b>' + esc(c[1]) + '</b></span>' + ic('check', 'tick') + '</button>'; }).join('') + '</div></div>' +
      '<div class="setgrp"><h3>Which worker gets a job</h3><div class="setcard">' +
      '<button class="setr" type="button" role="switch" aria-checked="' + S.profile.gpuFirst + '" data-pt="gpuFirst">' + ic('bolt', 'si') + '<span class="tx"><b>Send stem splitting to GPU workers first</b><small>Then the better model, then the most free slots</small></span><span class="end"><span class="tgl"><i>' + ic('check') + '</i></span></span></button>' +
      '<div class="setr"><span class="tx"><b id="cpu-a">Use a CPU worker after</b><small>So the party never waits on a busy GPU</small></span><span class="end mstep" role="group" aria-labelledby="cpu-a"><button type="button" aria-label="Sooner" data-cpu="-1"' + (S.profile.cpuAfterMin <= 1 ? ' disabled' : '') + '>' + ic('minus') + '</button><output>' + S.profile.cpuAfterMin + ' min</output><button type="button" aria-label="Later" data-cpu="1">' + ic('plus') + '</button></span></div></div>' +
      '<p class="fn note">' + prov('be') + ' Per-worker overrides, routing scores and the aligner choice need B2, B5 and B6. ' + prov('log') + ' Stem model, Whisper size and timing mode are today\'s global settings.</p></div>' +
      '<div class="banner">' + ic('info') + '<div><b>Changed a model?</b><p>Songs already made keep the old one. <a href="#rules">Re-make old songs in bulk</a> on Song-making rules.</p></div></div></div></div></div>';
  }
  function wireProfile() {
    wireCards(null);
    document.querySelectorAll('[data-ceil]').forEach(function (b) { b.onclick = function () { S.profile.ceiling = b.dataset.ceil; render(); toast('Saved · rooms can ask for this at most'); }; });
    document.querySelectorAll('[data-cpu]').forEach(function (b) { b.onclick = function () { S.profile.cpuAfterMin = Math.max(1, Math.min(10, S.profile.cpuAfterMin + +b.dataset.cpu)); render(); toast('Saved'); }; });
  }

  // ---------- A-10 Test this worker (sheet) ----------
  function openTest(id) {
    var w = worker(id);
    var steps = [['fetch', 'Download the sample', 3100], ['stems', 'Split the voice', w.device === 'gpu' ? 11800 : 64000], ['align', 'Time the lyrics', w.device === 'gpu' ? 6200 : 21500]].filter(function (s) { return w.does[s[0]]; });
    S.test = { id: id, i: 0, steps: steps, fail: S.dev.testfail ? 'stems' : null, done: false };
    sheet({ title: 'Test ' + w.name, body: '<p>Runs a 20-second sample built into Encore through each job this worker does. Nothing goes in the library or the line.</p><ol class="steps" id="tsteps"></ol><p id="tres" role="status" aria-live="polite"></p>', foot: '<button class="btn btn-primary" type="button" id="tgo">' + ic('check') + 'Start the test</button>',
      wire: function (sh) { drawTest(); sh.querySelector('#tgo').onclick = runTest; } });
  }
  function drawTest() {
    var T = S.test, el = $('#tsteps'); if (!el) return;
    el.innerHTML = T.steps.map(function (s, i) {
      var st = i < T.i ? (T.fail === s[0] ? 'no' : 'ok') : i === T.i && T.running ? 'run' : 'wait';
      return '<li class="' + (st === 'no' ? 'no' : '') + '"><b>' + esc(s[1]) + '</b>' +
        (st === 'ok' ? stat('ok', 'Pass · ' + dur(s[2])) : st === 'no' ? stat('no', 'Fail') : st === 'run' ? '<span class="status info"><span class="spin sm" aria-hidden="true"></span>Running…</span>' : stat('off', 'Waiting')) +
        (st === 'no' ? '<span class="err mono">CUDA out of memory. Tried to allocate 1.46 GiB (GPU 0; 11.76 GiB total capacity)</span>' : '') + '</li>';
    }).join('');
  }
  function runTest() {
    var T = S.test; T.i = 0; T.running = true; T.done = false;
    $('#tres').textContent = ''; $('#tgo').disabled = true; $('#tgo').innerHTML = '<span class="spin sm" aria-hidden="true"></span>Testing…';
    (function next() {
      if (!S.test) return;
      drawTest();
      setTimeout(function () {
        if (!S.test) return;
        var s = T.steps[T.i]; T.i++;
        if (T.fail === s[0] || T.i >= T.steps.length) {
          T.running = false; T.done = true; drawTest();
          var ok = T.fail !== s[0];
          $('#tres').innerHTML = ok ? stat('ok', 'Passed. ' + worker(T.id).name + ' is ready to make songs.') : stat('no', 'Failed at "' + s[1] + '". Try a smaller stem model, or 1 song at once.');
          $('#sh-ft').innerHTML = ok ? '<button class="btn btn-primary" type="button" data-close>Done</button>' : '<button class="btn btn-ghost" type="button" id="tagain">Test again</button><button class="btn btn-primary" type="button" data-close>Change the model</button>';
          $('#sh-ft').querySelectorAll('[data-close]').forEach(function (b) { b.onclick = closeSheet; });
          var ag = $('#tagain'); if (ag) ag.onclick = function () { $('#sh-ft').innerHTML = '<button class="btn btn-primary" type="button" id="tgo">Start the test</button>'; $('#tgo').onclick = runTest; runTest(); };
          return;
        }
        next();
      }, 650);
    })();
  }

  // ---------- Library helpers from the job log ----------
  // The same state the phone shows (party.js state at this moment), plus where the job is
  function songState(id) {
    var job = A.queue.filter(function (j) { return j.mediaId === id; })[0];
    if (job) { var L = qline(job); return L.st.indexOf('On hold') >= 0 ? { k: 'no', t: 'On hold' } : { k: 'info', t: job.status === 'running' ? 'Being made' : 'Waiting to be made' }; }
    var st = P.state ? P.state(id, N.moment) : song(id).ready;
    if (st === 'cant') return { k: 'no', t: 'Couldn\'t be made' };
    if (st === 'prep') return { k: 'warn', t: 'Made when picked (~2 min)' };
    return { k: 'ok', t: 'Ready' };
  }
  function madeWith(id) {
    var at = A.attempts.filter(function (a) { return a.mediaId === id && a.outcome === 'ready'; });
    var st = at.filter(function (a) { return a.jobType === 'stems'; }).pop(), al = at.filter(function (a) { return a.jobType === 'align'; }).pop();
    if (!st) { var ps = P.state ? P.state(id, N.moment) : song(id).ready; return ps === 'prep' ? 'Not made yet: it\'s made when someone picks it' : ps === 'cant' ? 'Couldn\'t be made: see its log' : 'Made before the job log, details unknown'; }
    return 'Stems: ' + model('stems', st.model).label + ', on ' + wname(st.workerId) + (al ? ' · Lyrics timed on ' + wname(al.workerId) : '');
  }
  function libIds() {
    return Object.keys(P.songs).filter(function (id) { return !S.removed[id]; });
  }

  // ---------- A-11 Library, with the Lyrics reports inbox ----------
  function vLibrary(arg) {
    if (arg === 'reports') S.tab = 'reports';
    var open = openReps();
    var h = '<div class="page">' + head('library', libIds().length + ' songs · changes here apply to every room and every future night.') +
      '<div class="fchips" role="group" aria-label="Show"><button type="button" aria-pressed="' + (S.tab === 'songs') + '" data-tab="songs">' + ic('music') + 'Songs</button><button type="button" aria-pressed="' + (S.tab === 'reports') + '" data-tab="reports">' + ic('alert') + 'Lyrics reports (' + open.length + ')</button></div>';
    if (S.tab === 'reports') {
      h += '<p class="note">Guests tap <b>Report a lyrics problem</b> on a song. Only the admin can fix the words. ' + prov('be') + '</p>';
      h += open.length ? '<div class="list">' + open.map(function (r) {
        return '<div class="item"><span class="art" style="--c:' + song(r.mediaId).c + '" aria-hidden="true"></span><span class="tx"><b>' + esc(title(r.mediaId)) + ' · ' + esc(r.what) + '</b>' +
          (r.line ? '<small>Line: "' + esc(r.line) + '"</small>' : '') + (r.note ? '<small>' + esc(r.note) + '</small>' : '') + '<span class="inrow">' + chip(r.by) + '<small>' + ago(r.at) + '</small></span></span>' +
          '<span class="end"><a class="btn btn-primary btn-sm" href="#song/' + r.mediaId + '">Fix the lyrics</a><button class="btn btn-quiet btn-sm" type="button" data-dismiss="' + r.id + '">Not a problem</button></span></div>';
      }).join('') + '</div>' : '<div class="card"><p>' + stat('ok', 'No open reports. Guests\' reports land here.') + '</p></div>';
      return h + '</div>';
    }
    var ids = libIds().filter(function (id) {
      var s = song(id), st = songState(id);
      if (S.lf.q && (title(id) + ' ' + s.a).toLowerCase().indexOf(S.lf.q.toLowerCase()) < 0) return false;
      if (S.lf.show === 'kept' && !S.library[id].kept) return false;
      if (S.lf.show === 'problem' && st.k !== 'no' && !S.reports.some(function (r) { return r.open && r.mediaId === id; })) return false;
      if (S.lf.show === 'making' && st.k !== 'info') return false;
      return true;
    });
    h += '<div class="filters"><div class="field"><label for="lq">Find a song</label><input class="inp" id="lq" type="search" placeholder="Song or artist" value="' + esc(S.lf.q) + '"></div>' +
      '<div class="btns"><button class="btn btn-ghost btn-sm" type="button" id="rescan">' + ic('search') + 'Look for new files</button></div></div>' +
      '<div class="fchips" role="group" aria-label="Filter">' + [['all', 'All'], ['problem', 'Needs a fix'], ['making', 'Being made'], ['kept', 'Kept']].map(function (f) { return '<button type="button" aria-pressed="' + (S.lf.show === f[0]) + '" data-lf="' + f[0] + '">' + (S.lf.show === f[0] ? ic('check') : '') + f[1] + '</button>'; }).join('') + '</div>';
    if (!ids.length) return h + '<div class="card"><p>No songs match "' + esc(S.lf.q) + '". Try the artist\'s name.</p></div></div>';
    h += '<div class="list">' + ids.map(function (id) {
      var s = song(id), st = songState(id), rep = S.reports.filter(function (r) { return r.open && r.mediaId === id; }).length;
      return '<div class="item"><span class="art" style="--c:' + s.c + '" aria-hidden="true"></span><a class="tx" href="#song/' + id + '" style="color:inherit;text-decoration:none"><b>' + esc(title(id)) + '</b><small>' + esc(s.a) + ' · ' + s.len + ' · ' + S.library[id].sizeMb + ' MB</small><small>' + esc(madeWith(id)) + '</small>' +
        '<span class="chips">' + tag(st.k, st.t) + (S.library[id].kept ? tag('info', 'Kept') : '') + (rep ? tag('warn', rep + ' lyrics report', 'alert') : '') + '</span></a>' +
        '<span class="end"><a class="btn btn-ghost btn-sm" href="#song/' + id + '">Fix</a><a class="btn btn-quiet btn-sm" href="#log/' + id + '">Log</a></span></div>';
    }).join('') + '</div>';
    return h + '</div>';
  }
  function wireLibrary() {
    document.querySelectorAll('[data-tab]').forEach(function (b) { b.onclick = function () { S.tab = b.dataset.tab; go(S.tab === 'reports' ? 'library/reports' : 'library'); }; });
    document.querySelectorAll('[data-lf]').forEach(function (b) { b.onclick = function () { S.lf.show = b.dataset.lf; render(); }; });
    document.querySelectorAll('[data-dismiss]').forEach(function (b) { b.onclick = function () { var r = S.reports.filter(function (x) { return x.id === b.dataset.dismiss; })[0]; r.open = false; render(); toast('Report closed', function () { r.open = true; render(); }); }; });
    var lq = $('#lq'); if (lq) lq.oninput = function () { S.lf.q = lq.value; var pos = lq.selectionStart; render(); var n = $('#lq'); n.focus(); n.setSelectionRange(pos, pos); };
    var rs = $('#rescan'); if (rs) rs.onclick = function () { rs.disabled = true; rs.innerHTML = '<span class="spin sm" aria-hidden="true"></span>Looking…'; setTimeout(function () { render(); toast('Found 2 new files · they\'re being made now'); }, 700); };
  }

  // ---------- A-12 Song fix (admin only) ----------
  function fixOf(id) {
    if (!S.fixes[id]) S.fixes[id] = { pick: 'lrclib', nudge: 0, lines: P.lyrics.slice(0, 6), dirty: false, using: 'default' };
    return S.fixes[id];
  }
  function vSong(id) {
    if (!P.songs[id] || S.removed[id]) return '<div class="page">' + head('song', 'That song isn\'t in the library any more.', '', 'library') + '</div>';
    var s = song(id), F = fixOf(id), reps = S.reports.filter(function (r) { return r.open && r.mediaId === id; });
    var cands = [['lrclib', 'LRCLIB, synced', 'Timed lines from LRCLIB, then fitted word by word'], ['captions', 'Captions from the video', 'The uploader\'s own captions'], ['asr', 'Heard by Whisper', 'Written down by listening to the voice']];
    var h = '<div class="page">' + head('song', esc(s.a) + ' · ' + s.len + ' · ' + esc(madeWith(id)), tag(songState(id).k, songState(id).t), 'library').replace('>Song fix<', '>' + esc(title(id)) + '<');
    reps.forEach(function (r) { h += '<div class="banner warn">' + ic('alert') + '<div><b>' + esc(person(r.by).name) + ' reported: ' + esc(r.what) + '</b><p>' + (r.line ? 'At "' + esc(r.line) + '". ' : '') + esc(r.note || '') + ' ' + ago(r.at) + '</p></div></div>'; });
    h += '<div class="grid2"><div class="sect">' +
      '<div class="setgrp"><h3>Which lyrics</h3><div class="setcard" role="radiogroup" aria-label="Which lyrics">' + cands.map(function (c) { return '<button class="setr opt" type="button" role="radio" aria-checked="' + (F.pick === c[0]) + '" data-pick="' + c[0] + '"><span class="tx"><b>' + c[1] + '</b><small>' + c[2] + '</small></span>' + ic('check', 'tick') + '</button>'; }).join('') + '</div></div>' +
      '<div class="setgrp"><h3>Timing</h3><div class="setcard"><div class="setr"><span class="tx"><b id="nd">Move all the words</b><small>Earlier or later, in tenths of a second. Positive = later.</small></span><span class="end mstep" role="group" aria-labelledby="nd"><button type="button" aria-label="Earlier" data-nudge="-1">' + ic('minus') + '</button><output class="num">' + (F.nudge > 0 ? '+' : F.nudge < 0 ? '−' : '') + Math.abs(F.nudge / 10).toFixed(1) + ' s</output><button type="button" aria-label="Later" data-nudge="1">' + ic('plus') + '</button></span></div></div></div>' +
      '<div class="setgrp"><h3>Fix the words</h3><div class="card"><p class="note">Change a line and save. Timing is kept for lines you don\'t touch.</p>' +
      F.lines.map(function (l, i) { return '<div class="field"><label class="small" for="ln' + i + '">Line ' + (i + 1) + '</label><input class="inp" id="ln' + i + '" data-line="' + i + '" value="' + esc(l) + '"></div>'; }).join('') + '</div></div>' +
      '<div class="btns"><button class="btn btn-primary" type="button" id="fsave"' + (F.dirty ? '' : ' disabled') + '>' + ic('check') + 'Save the lyrics</button>' + (F.dirty ? '<button class="btn btn-quiet" type="button" id="fundo">Discard changes</button>' : '<span class="note">Change something to save</span>') + '</div></div>' +
      '<div class="sect"><div class="setgrp"><h3>Make it again</h3><div class="setcard">' +
      '<div class="setr stack"><span class="tx"><b><label for="using">Using</label></b><small>Which settings the re-make uses</small></span><span class="end"><select class="sel" id="using">' +
      [['default', 'Default profile'], ['best', 'Best available (Roformer on Stage GPU)'], ['stage-gpu', 'Stage GPU\'s own settings'], ['kitchen-laptop', 'Kitchen laptop\'s own settings']].map(function (o) { return '<option value="' + o[0] + '"' + (F.using === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select></span></div>' +
      '<button class="setr" type="button" data-remake="sound">' + ic('restart', 'si') + '<span class="tx"><b>Re-make the sound</b><small>Splits the voice again. Waits until this song isn\'t playing.</small></span><span class="end">' + prov('be') + '</span></button>' +
      '<button class="setr" type="button" data-remake="lyrics">' + ic('restart', 'si') + '<span class="tx"><b>Re-make the lyrics</b><small>Finds and times the words again</small></span></button></div><p class="fn note">"Using" needs B9; today a re-make uses the global settings.</p></div>' +
      '<div class="setgrp"><h3>This song</h3><div class="setcard">' +
      '<button class="setr" type="button" id="srename">' + ic('settings', 'si') + '<span class="tx"><b>Rename</b><small>' + esc(title(id)) + '</small></span><span class="end">' + ic('back', 'chev') + '</span></button>' +
      '<button class="setr" type="button" role="switch" aria-checked="' + !!S.library[id].kept + '" id="skeep">' + ic('star', 'si') + '<span class="tx"><b>Keep</b><small>Never cleared to save space</small></span><span class="end"><span class="tgl"><i>' + ic('check') + '</i></span></span></button>' +
      '<a class="setr" href="#log/' + id + '">' + ic('clock', 'si') + '<span class="tx"><b>Song making log</b><small>Every attempt, worker and timing</small></span><span class="end">' + ic('back', 'chev') + '</span></a>' +
      '<button class="setr danger" type="button" id="sdel">' + ic('close', 'si') + '<span class="tx"><b>Delete from the library</b><small>Its files go. It comes out of every line and playlist.</small></span></button></div></div></div></div>';
    return h + '</div>';
  }
  function wireSong(id) {
    if (!P.songs[id]) return;
    var F = fixOf(id), dirty = function () { F.dirty = true; };
    document.querySelectorAll('[data-pick]').forEach(function (b) { b.onclick = function () { F.pick = b.dataset.pick; dirty(); render(); }; });
    document.querySelectorAll('[data-nudge]').forEach(function (b) { b.onclick = function () { F.nudge += +b.dataset.nudge; dirty(); render(); }; });
    document.querySelectorAll('[data-line]').forEach(function (inp) { inp.oninput = function () { F.lines[+inp.dataset.line] = inp.value; if (!F.dirty) { F.dirty = true; var s = $('#fsave'); s.disabled = false; } }; });
    var sv = $('#fsave'); if (sv) sv.onclick = function () {
      sv.disabled = true; sv.innerHTML = '<span class="spin sm" aria-hidden="true"></span>Saving…';
      setTimeout(function () { F.dirty = false; S.reports.forEach(function (r) { if (r.mediaId === id) r.open = false; }); render(); toast('Lyrics saved · every room sees them from the next play'); }, 500);
    };
    var un = $('#fundo'); if (un) un.onclick = function () { delete S.fixes[id]; render(); };
    $('#using').onchange = function () { F.using = this.value; };
    document.querySelectorAll('[data-remake]').forEach(function (b) { b.onclick = function () { toast('Re-make queued · it runs after the songs people picked'); }; });
    $('#skeep').onclick = function () { S.library[id].kept = !S.library[id].kept; render(); toast(S.library[id].kept ? 'Kept' : 'No longer kept'); };
    $('#srename').onclick = function () {
      sheet({ title: 'Rename song', body: '<div class="field"><label for="sn">Title</label><input class="inp" id="sn" value="' + esc(title(id)) + '" autofocus></div>', foot: '<button class="btn btn-primary" type="button" id="snok">Save</button>',
        wire: function (sh) { sh.querySelector('#snok').onclick = function () { var v = sh.querySelector('#sn').value.trim(); if (v) { var old = S.renamed[id]; S.renamed[id] = v; closeSheet(); render(); toast('Renamed', function () { if (old) S.renamed[id] = old; else delete S.renamed[id]; render(); }); } }; } });
    };
    $('#sdel').onclick = function () { confirmIt('Delete ' + title(id) + '?', 'Its audio and made files go, and it comes out of every line, crate and playlist. You have 5 seconds to undo.', 'Delete song', function () { S.removed[id] = true; go('library'); toast('Deleted ' + title(id), function () { delete S.removed[id]; render(); }); }); };
  }

  // ---------- Metrics maths: the same rollups as core/src/lib/server/jobs/metrics.ts, run on the mock job log ----------
  function fa(f) {
    var since = NOW - f.days * DAY;
    return A.attempts.filter(function (a) {
      if (a.enqueuedAt < since) return false;
      if (f.worker && f.worker !== 'all' && a.workerId !== f.worker) return false;
      if (f.model && f.model !== 'all' && a.model !== f.model && a.asrModel !== f.model) return false;
      if (f.type && f.type !== 'all' && a.jobType !== f.type) return false;
      return true;
    });
  }
  function byProc(list) { var m = {}; list.forEach(function (a) { (m[a.processingId] = m[a.processingId] || []).push(a); }); return m; }
  function lastOf(list, type) { var x = null; list.forEach(function (a) { if (a.jobType === type && (!x || a.attempt > x.attempt)) x = a; }); return x; }
  function reached(list) { var s = lastOf(list, 'stems'), al = lastOf(list, 'align'); return !!(s && al && s.outcome === 'ready' && al.outcome === 'ready'); }
  function readyTimes(list) {
    var m = byProc(list), out = [];
    Object.keys(m).forEach(function (k) { var l = m[k]; if (reached(l)) out.push(Math.max.apply(null, l.map(function (a) { return a.finishedAt; })) - Math.min.apply(null, l.map(function (a) { return a.enqueuedAt; }))); });
    return out;
  }
  function median(v) { if (!v.length) return null; var s = v.slice().sort(function (a, b) { return a - b; }); return s[Math.ceil(0.5 * s.length) - 1]; }
  function pct(v, p) { if (!v.length) return null; var s = v.slice().sort(function (a, b) { return a - b; }); return s[Math.min(s.length - 1, Math.ceil(p / 100 * s.length) - 1)]; }
  function mean(v) { return v.length ? v.reduce(function (s, x) { return s + x; }, 0) / v.length : null; }
  function made(days) { var m = byProc(fa({ days: days })); return Object.keys(m).filter(function (k) { return reached(m[k]); }).length; }
  function work(a) { return a.finishedAt - a.startedAt; }
  function songParts(list) {
    var o = { wait: 0, fetch: 0, stems: 0, align: 0 };
    list.forEach(function (a) { o.wait += a.assignedAt - a.enqueuedAt; if (a.outcome === 'ready') o[a.jobType === 'fetch' ? 'fetch' : a.jobType.indexOf('stems') === 0 ? 'stems' : 'align'] += work(a); else o.wait += work(a); });
    return o;
  }
  function stackBar(o, scale, label) {
    var parts = [['wait', 'Waiting'], ['fetch', 'Download'], ['stems', 'Stems'], ['align', 'Lyrics']];
    var tot = o.wait + o.fetch + o.stems + o.align;
    return '<span class="sbar" role="img" aria-label="' + esc(label + ': ' + parts.map(function (p) { return p[1] + ' ' + dur(o[p[0]]); }).join(', ')) + '">' +
      parts.map(function (p) { var w = o[p[0]] / scale * 100; return w > 0 ? '<span class="k-' + p[0] + '" style="width:' + w.toFixed(2) + '%" title="' + p[1] + ' ' + dur(o[p[0]]) + '">' + (w > (p[1].length + dur(o[p[0]]).length + 1) * 1.4 ? p[1] + ' ' + dur(o[p[0]]) : '') + '</span>' : ''; }).join('') + '</span>' +
      '<span class="tot">' + dur(tot) + '</span>';
  }
  var LEG = '<ul class="legend"><li><span class="sw k-wait"></span>Waiting (striped)</li><li><span class="sw k-fetch"></span>Download</li><li><span class="sw k-stems"></span>Stems</li><li><span class="sw k-align"></span>Lyrics</li></ul>';
  var CSV_COLUMNS = ['id', 'jobId', 'mediaId', 'processingId', 'jobType', 'attempt', 'workerId', 'enqueuedAt', 'assignedAt', 'startedAt', 'finishedAt', 'outcome', 'error', 'engine', 'model', 'backend', 'device', 'threads', 'vadThreads', 'concurrency', 'demucsJobs', 'asrCompute', 'handSet', 'asrModel', 'syncMode', 'audioSec'];
  function csvCell(v) { if (v == null) return ''; var s = String(v); if (/^[=+\-@\t\r]/.test(s) && typeof v === 'string') s = "'" + s; return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  function exportCsv(list) {
    var body = [CSV_COLUMNS.join(',')].concat(list.map(function (a) { return CSV_COLUMNS.map(function (c) { return csvCell(a[c]); }).join(','); })).join('\r\n') + '\r\n';
    var f = S.mf, name = 'encore-attempts-' + f.days + 'd' + (f.worker !== 'all' ? '-' + f.worker : '') + (f.model !== 'all' ? '-' + f.model : '') + (f.type !== 'all' ? '-' + f.type : '') + '.csv';
    var url = URL.createObjectURL(new Blob([body], { type: 'text/csv;charset=utf-8' }));
    var a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    toast('Downloaded ' + name + ' · ' + list.length + ' attempts');
  }

  // ---------- A-23 Processing metrics ----------
  function opt(v, t, cur) { return '<option value="' + v + '"' + (cur === v ? ' selected' : '') + '>' + esc(t) + '</option>'; }
  function mFilters(f, n) {
    var range = '<div class="field range"><span class="lab" id="rg">Date range</span><span class="seg" role="group" aria-labelledby="rg">' +
      [[1, 'Today'], [7, '7 days'], [30, '30 days']].map(function (d) { return '<button type="button" aria-pressed="' + (f.days === d[0]) + '" data-days="' + d[0] + '">' + (f.days === d[0] ? ic('check') : '') + d[1] + '</button>'; }).join('') + '</span></div>';
    var more = mMore(f, n);
    if (ph()) {
      // Phone: the date range stays in view; worker, model, job type and CSV fold into "More filters"
      var on = ['worker', 'model', 'type'].filter(function (k) { return f[k] !== 'all'; }).length;
      return '<section class="card" aria-labelledby="flt"><header><h2 id="flt">Filter</h2></header>' + range +
        '<details class="mfmore"' + (S.mfOpen ? ' open' : '') + '><summary class="lnk">More filters' + (on ? ' (' + on + ' on)' : '') + ' and CSV</summary><div class="filters">' + more + '</div></details></section>';
    }
    return '<section class="card" aria-labelledby="flt"><header><h2 id="flt">Filter</h2>' + prov('be') + '</header><div class="filters">' + range + more;
  }
  function mMore(f, n) {
    return '<div class="field"><label for="fw">Worker</label><select class="sel" id="fw" data-mf="worker">' + opt('all', 'All workers', f.worker) +
      S.workers.map(function (w) { return opt(w.id, w.name + (w.device === 'gpu' ? ' (GPU)' : ' (CPU)'), f.worker); }).join('') + '</select></div>' +
      '<div class="field"><label for="fm">Model</label><select class="sel" id="fm" data-mf="model">' + opt('all', 'All models', f.model) +
      A.models.stems.concat(A.models.asr).map(function (m) { return opt(m.id, m.label, f.model); }).join('') + '</select></div>' +
      '<div class="field"><label for="ft">Job type</label><select class="sel" id="ft" data-mf="type">' + opt('all', 'All jobs', f.type) +
      Object.keys(JT).map(function (k) { return opt(k, JT[k], f.type); }).join('') + '</select></div>' +
      '<div class="field"><span class="lab" id="csv-l">Export</span><span class="inrow"><button class="btn btn-ghost btn-sm" type="button" id="csv" aria-describedby="csv-n">' + ic('down') + 'Download CSV</button><small id="csv-n">' + n + ' attempts</small></span></div>' +
      (ph() ? '<p class="note">Today the API filters by days only. Worker, model and job type need new query options.</p>' : '</div><p class="note">Today the API filters by days only, and its CSV holds every attempt in that window (admin only). Filtering by worker, model and job type needs new query options.</p></section>');
  }
  function mOverview(procs, ids, done, rt, fails) {
    var rate = ids.length ? Math.round(done.length / ids.length * 100) : 0;
    var gaveUp = ids.filter(function (k) { return !reached(procs[k]); }).length;
    return '<section class="sect" aria-labelledby="ov"><header><h2 id="ov">Overview</h2>' + prov('log') + '</header><div class="card"><dl class="facts">' +
      '<div><dt>Songs made today</dt><dd class="big">' + made(1) + '</dd></div><div><dt>This week</dt><dd class="big">' + made(7) + '</dd></div>' +
      '<div><dt>In this filter</dt><dd class="big">' + done.length + '</dd></div>' +
      '<div><dt>Median time to ready</dt><dd class="big">' + dur(median(rt)) + '<small>9 in 10 within ' + dur(pct(rt, 90)) + '</small></dd></div>' +
      '<div><dt>Succeeded</dt><dd class="big">' + rate + '%<small>' + done.length + ' of ' + ids.length + ' songs</small></dd></div>' +
      '<div><dt>Failed</dt><dd class="big">' + (ids.length ? 100 - rate : 0) + '%<small>' + gaveUp + ' songs not ready, ' + fails.length + ' attempts failed or retried</small></dd></div></dl>' +
      (done.length < 10 ? '<p class="note">' + ic('info') + ' Fewer than 10 songs: too few to trust the averages yet.</p>' : '') + '</div></section>';
  }
  function mTime(list, procs, done) {
    var recent = done.slice(-8).reverse();
    var partsList = recent.map(function (k) { return songParts(procs[k]); });
    var all = done.map(function (k) { return songParts(procs[k]); });
    var md = function (key) { return median(all.map(function (o) { return o[key]; })) || 0; };
    var typical = { wait: md('wait'), fetch: md('fetch'), stems: md('stems'), align: md('align') };
    var scale = Math.max.apply(null, partsList.concat([typical]).map(function (o) { return o.wait + o.fetch + o.stems + o.align; })) || 1;
    var sub = {};
    list.forEach(function (a) { if (a.outcome === 'ready') (a.stages || []).forEach(function (s) { var k = a.jobType + '|' + s.stage; (sub[k] = sub[k] || []).push(s.ms); }); });
    return '<section class="sect" aria-labelledby="tg"><header><h2 id="tg">Where the time goes</h2>' + prov('api') + '</header><div class="card">' + LEG +
      '<ol class="bars"><li><span class="lab"><b>Typical song</b>median of ' + done.length + '</span>' + stackBar(typical, scale, 'Typical song') + '</li>' +
      recent.map(function (k, i) {
        var a0 = procs[k][0];
        return '<li><span class="lab"><b><a href="#log/' + a0.mediaId + '">' + esc(title(a0.mediaId)) + '</a></b>' + when(a0.enqueuedAt) + ' · ' + song(a0.mediaId).len + ' long</span>' + stackBar(partsList[i], scale, title(a0.mediaId)) + '</li>';
      }).join('') + '</ol>' +
      '<p class="note">Per-song splits are computed by today\'s code (readySongs) but not sent by the API. Striped = waiting for a worker, plus time lost to failed tries.</p>' +
      '<details><summary class="lnk">Inside each step (what workers report)</summary><table class="tbl"><thead><tr><th>Step</th><th>Part</th><th class="n">Runs</th><th class="n">Average</th></tr></thead><tbody>' +
      Object.keys(sub).map(function (k) { var p = k.split('|'); return '<tr><td data-l="Step">' + esc(JT[p[0]]) + '</td><td data-l="Part"><code>' + esc(p[1]) + '</code></td><td class="n" data-l="Runs">' + sub[k].length + '</td><td class="n" data-l="Average">' + dur(mean(sub[k])) + '</td></tr>'; }).join('') +
      '</tbody></table></details></div></section>';
  }
  function mWho(list) {
    var wrow = S.workers.map(function (w) {
      var mine = list.filter(function (a) { return a.workerId === w.id; }); if (!mine.length) return '';
      var avg = function (t) { var v = mine.filter(function (a) { return a.jobType === t && a.outcome === 'ready'; }).map(work); return v.length ? dur(mean(v)) : '–'; };
      var rts = mine.filter(function (a) { return a.outcome === 'ready' && a.jobType === 'stems'; }).map(function (a) { return work(a) / 1000 / a.audioSec; });
      var nf = mine.filter(function (a) { return a.outcome !== 'ready'; }).length;
      return '<tr><td data-l="Worker"><a href="#worker/' + w.id + '">' + esc(w.name) + '</a></td><td data-l="Device">' + (w.device === 'gpu' ? 'GPU' : 'CPU') + '</td><td class="n" data-l="Jobs">' + mine.length + '</td>' +
        '<td class="n" data-l="Download">' + avg('fetch') + '</td><td class="n" data-l="Stems">' + avg('stems') + '</td><td class="n" data-l="Lyrics">' + avg('align') + '</td>' +
        '<td class="n" data-l="Stems speed">' + (rts.length ? mean(rts).toFixed(2) + '× song' : '–') + '</td><td class="n" data-l="Failures">' + (nf ? stat('no', nf + ' failed') : stat('ok', 'None')) + '</td></tr>';
    }).join('');
    var sp = function (dev) { return list.filter(function (a) { return a.jobType === 'stems' && a.outcome === 'ready' && a.device === dev; }).map(function (a) { return work(a) / 1000 / a.audioSec; }); };
    var g = sp('cuda'), c = sp('cpu');
    var mrow = function (kind, key) {
      return A.models[kind].map(function (m) {
        var mine = list.filter(function (a) { return a[key] === m.id && a.outcome === 'ready'; }); if (!mine.length) return '';
        var rr = mine.map(function (a) { return work(a) / 1000 / a.audioSec; });
        var on = []; mine.forEach(function (a) { var n = wname(a.workerId); if (on.indexOf(n) < 0) on.push(n); });
        return '<tr><td data-l="Model">' + esc(m.label) + '</td><td class="n" data-l="Runs">' + mine.length + '</td><td class="n" data-l="Average">' + dur(mean(mine.map(work))) + '</td><td class="n" data-l="Speed">' + mean(rr).toFixed(2) + '× song</td><td data-l="On">' + esc(on.join(', ')) + '</td></tr>';
      }).join('');
    };
    var th = '<thead><tr><th>Model</th><th class="n">Runs</th><th class="n">Average</th><th class="n">Speed</th><th>On</th></tr></thead>';
    return '<section class="sect" aria-labelledby="pw"><header><h2 id="pw">By worker and by model</h2>' + prov('log') + '</header>' +
      (g.length && c.length ? '<div class="banner">' + ic('bolt') + '<div><b>The GPU splits stems ' + (mean(c) / mean(g)).toFixed(1) + ' times faster than the CPU workers here</b><p>GPU: ' + mean(g).toFixed(2) + '× the song\'s length. CPU: ' + mean(c).toFixed(2) + '×.</p></div></div>' : '') +
      '<div class="card"><table class="tbl"><caption class="vh">Per worker</caption><thead><tr><th>Worker</th><th>Device</th><th class="n">Jobs</th><th class="n">Download</th><th class="n">Stems</th><th class="n">Lyrics</th><th class="n">Stems speed</th><th class="n">Failures</th></tr></thead><tbody>' + wrow + '</tbody></table></div>' +
      '<div class="grid2"><div class="card"><h3>Stem models</h3><table class="tbl">' + th + '<tbody>' + mrow('stems', 'model') + '</tbody></table><p class="note">The API also compares each model with its published benchmark.</p></div>' +
      '<div class="card"><h3>Lyrics readers</h3><table class="tbl">' + th + '<tbody>' + mrow('asr', 'asrModel') + '</tbody></table><p class="note">' + prov('be') + ' Which timer (aligner) model ran isn\'t recorded yet (B5).</p></div></div></section>';
  }
  function mQueue() {
    if (!A.queue.length) return '<section class="sect" aria-labelledby="qn"><header><h2 id="qn">Queue right now</h2>' + prov('api') + '</header><div class="card">' + stat('ok', 'Nothing is being made') + '</div></section>';
    return '<section class="sect" aria-labelledby="qn"><header><h2 id="qn">Queue right now</h2>' + prov('api') + '</header><div class="list">' + A.queue.map(function (j) {
      var L = qline(j);
      return '<div class="item"><span class="tx"><b>' + esc(title(j.mediaId)) + ' · ' + esc(JT[j.jobType]) + '</b><small>' + esc(forWho(j)) + ' · ' +
        (L.run ? esc(L.sub) + ' · started ' + dur(NOW - j.since) + ' ago' : esc(L.sub) + ' · waiting ' + dur(NOW - j.since)) + '</small>' +
        (L.run ? '<span class="meter" role="img" aria-label="' + j.pct + '% done"><span style="width:' + j.pct + '%"></span></span>' : '') + '</span>' +
        '<span class="end">' + L.st + '</span></div>';
    }).join('') + '</div>' + (S.dev.build ? '<p class="note">The jobs table already holds status, worker, stage and progress. It needs an admin endpoint.</p>' : '') + '</section>';
  }
  function mFails(fails, cap) {
    var rows = fails.slice().reverse().slice(0, cap || 12).map(function (a) {
      // Decision 3: a song that gave up says what happened to the singer, in the same words as the phone and the TV
      var f = a.attempt === 3 ? failOf(a.mediaId) : null;
      return '<div class="item"><span class="tx"><b><a href="#log/' + a.mediaId + '">' + esc(title(a.mediaId)) + '</a> · ' + esc(JT[a.jobType]) + ' · try ' + a.attempt + '</b>' +
        '<small>' + esc(wname(a.workerId)) + ' (' + (a.device === 'cuda' ? 'GPU' : 'CPU') + ') · ' + when(a.finishedAt) + '</small>' + errBlock(a.error, 'fe' + a.id) + (f ? '<small class="rule">' + esc(failText(f)) + '</small>' : '') + '</span>' +
        '<span class="end">' + stat(a.outcome === 'abandoned' ? 'warn' : 'no', a.outcome === 'abandoned' ? 'Retried' : 'Failed') +
        '<button class="btn btn-ghost btn-sm" type="button" data-remk="' + a.mediaId + '">' + ic('restart') + 'Re-make</button></span></div>';
    }).join('');
    return '<section class="sect" aria-labelledby="fl"><header><h2 id="fl">Failures</h2>' + prov('log') + '</header>' +
      (rows ? '<div class="list">' + rows + '</div>' : '<div class="card">' + stat('ok', 'No failures in this range.') + '</div>') +
      (cap && fails.length > cap ? '<button class="btn btn-ghost btn-sm" type="button" data-mx="fails">Show all ' + fails.length + '</button>' : '') +
      (S.dev.build ? '<p class="note">The API groups failures by cause with the newest error line. One row per attempt is in the CSV today; listing them here is a small API change.</p>' : '') + '</section>';
  }
  function mTrend(list, nd) {
    var arr = [];
    for (var d = nd - 1; d >= 0; d--) {
      var a0 = new Date(NOW - d * DAY); a0.setHours(0, 0, 0, 0);
      var s0 = a0.getTime(), e0 = s0 + DAY;
      var dl = byProc(list.filter(function (a) { return a.enqueuedAt >= s0 && a.enqueuedAt < e0; }));
      var ok = 0, bad = 0; Object.keys(dl).forEach(function (k) { if (reached(dl[k])) ok++; else bad++; });
      arr.push({ t: s0, ok: ok, bad: bad });
    }
    var mx = Math.max.apply(null, arr.map(function (x) { return x.ok + x.bad; })) || 1;
    var col = function (x) {
      var tot = x.ok + x.bad, lab = dayName(x.t) + ': ' + x.ok + ' made, ' + x.bad + ' not';
      return '<div title="' + lab + '"><span class="k-ok" style="height:' + (x.ok / mx * 100).toFixed(1) + '%"></span><span class="k-fail" style="height:' + (x.bad / mx * 100).toFixed(1) + '%"></span>' +
        (tot && (nd <= 7 || tot === mx) ? '<i style="bottom:calc(' + (tot / mx * 100).toFixed(1) + '% + 0.1rem)">' + tot + '</i>' : '') + '</div>';
    };
    return '<section class="sect" aria-labelledby="tr"><header><h2 id="tr">Trends</h2>' + prov('be') + '</header><div class="card">' +
      '<ul class="legend"><li><span class="sw k-ok"></span>Made</li><li><span class="sw k-fail"></span>Not made (striped)</li></ul>' +
      '<div class="cols" role="img" aria-label="' + esc('Songs per day. ' + arr.map(function (x) { return dayName(x.t) + ' ' + x.ok + ' made, ' + x.bad + ' not'; }).join('; ')) + '">' + arr.map(col).join('') + '</div>' +
      '<div class="xax" aria-hidden="true">' + arr.map(function (x, i) { var dt = new Date(x.t); return '<span>' + (nd <= 7 || i % 5 === 0 || i === arr.length - 1 ? DAYS[dt.getDay()] + (nd > 7 ? ' ' + dt.getDate() : '') : '') + '</span>'; }).join('') + '</div>' +
      '<p class="note">A day-by-day series isn\'t in the API; today you would build it from the CSV.</p></div></section>';
  }
  // Phone: each chart is one sparkline row; tapping it opens the full chart in a sheet
  function daily(f, nd) {
    var out = [];
    for (var d = nd - 1; d >= 0; d--) {
      var a0 = new Date(NOW - d * DAY); a0.setHours(0, 0, 0, 0);
      var s0 = a0.getTime(), e0 = s0 + DAY;
      var dl = fa({ days: nd, worker: f.worker, model: f.model, type: f.type }).filter(function (a) { return a.enqueuedAt >= s0 && a.enqueuedAt < e0; });
      var m = byProc(dl), ok = Object.keys(m).filter(function (k) { return reached(m[k]); }).length;
      out.push({ t: s0, made: ok, ready: median(readyTimes(dl)), fail: dl.filter(function (a) { return a.outcome !== 'ready'; }).length });
    }
    return out;
  }
  function spark(vals, kind) {
    var v = vals.map(function (x) { return x == null ? 0 : x; }), mx = Math.max.apply(null, v) || 1, n = v.length;
    var pts = v.map(function (x, i) { return (n > 1 ? i / (n - 1) * 100 : 50).toFixed(1) + ',' + (28 - x / mx * 26).toFixed(1); }).join(' ');
    return '<svg class="spark ' + kind + '" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"><polyline points="0,30 ' + pts + ' 100,30" class="area"/><polyline points="' + pts + '" class="ln"/></svg>';
  }
  function mSparks(f, list, procs, done, fails) {
    var nd = Math.max(7, f.days), s = daily(f, nd), last = s[s.length - 1];
    var row = function (id, t, now, vals, kind, desc) {
      return '<button class="setr sprow" type="button" data-mx="' + id + '" aria-label="' + esc(t + ': ' + now + '. ' + desc + '. Open the chart') + '"><span class="tx"><b>' + esc(t) + '</b><small>' + esc(now) + '</small></span>' +
        '<span class="end">' + spark(vals, kind) + ic('back', 'chev') + '</span></button>';
    };
    var g = list.filter(function (a) { return a.jobType === 'stems' && a.outcome === 'ready'; });
    var sp = function (dev) { return mean(g.filter(function (a) { return a.device === dev; }).map(function (a) { return work(a) / 1000 / a.audioSec; })); };
    var gs = sp('cuda'), cs = sp('cpu');
    return '<section class="sect" aria-labelledby="sk"><header><h2 id="sk">Charts · last ' + nd + ' days</h2>' + '</header><div class="setcard">' +
      row('trend', 'Songs made per day', last.made + ' today · ' + done.length + ' in this filter', s.map(function (x) { return x.made; }), 'ok', 'Per day: ' + s.map(function (x) { return x.made; }).join(', ')) +
      row('time', 'Time to ready', 'Median ' + dur(median(readyTimes(list))) + ' · tap for each step', s.map(function (x) { return x.ready; }), 'info', 'Daily median in seconds: ' + s.map(function (x) { return x.ready == null ? 'none' : Math.round(x.ready / 1000); }).join(', ')) +
      row('fails', 'Failed or retried', last.fail + ' today · ' + fails.length + ' in this filter', s.map(function (x) { return x.fail; }), 'no', 'Per day: ' + s.map(function (x) { return x.fail; }).join(', ')) +
      row('who', 'By worker and model', gs && cs ? 'GPU splits stems ' + (cs / gs).toFixed(1) + '× faster than CPU' : 'Jobs, speed and failures per worker', S.workers.map(function (w) { return list.filter(function (a) { return a.workerId === w.id; }).length; }), 'bars', 'Jobs per worker') +
      '</div></section>';
  }
  var MX = { trend: 'Songs made per day', time: 'Where the time goes', fails: 'Failures', who: 'By worker and by model' };
  function vMetrics(arg) {
    var f = S.mf, list = fa(f), procs = byProc(list), ids = Object.keys(procs);
    var done = ids.filter(function (k) { return reached(procs[k]); });
    var fails = list.filter(function (a) { return a.outcome !== 'ready'; });
    var about = 'How fast songs get made, where the time goes, and what failed. Built from the job log, one row per attempt.';
    var key = S.dev.build ? '<div class="prov-key"><span class="small">Where each number comes from:</span>' + prov('log') + prov('api') + prov('be') + '</div>' : '';
    if (ph()) {
      // R4B-13: on a phone the first screen has numbers: Overview first, then filters; the explainer folds away
      var h0 = '<div class="page wide">' + head('metrics', '') + '<details class="about"><summary class="lnk">About these numbers</summary><p class="note">' + about + '</p>' + key + '</details>';
      if (!list.length) return h0 + mFilters(f, list.length) + '<div class="card"><p>No jobs match these filters. Try a longer date range or All workers.</p></div></div>';
      return h0 + mOverview(procs, ids, done, readyTimes(list), fails) + mFilters(f, list.length) + mSparks(f, list, procs, done, fails) + mQueue() + mFails(fails, 5) + '</div>';
    }
    var h = '<div class="page wide">' + head('metrics', about) + key + mFilters(f, list.length);
    if (!list.length) return h + '<div class="card"><p>No jobs match these filters. Try a longer date range or All workers.</p></div></div>';
    return h + mOverview(procs, ids, done, readyTimes(list), fails) + mTime(list, procs, done) + mWho(list) + mQueue() + mFails(fails) + mTrend(list, f.days) + '</div>';
  }
  function openChart(id) {
    var f = S.mf, list = fa(f), procs = byProc(list), done = Object.keys(procs).filter(function (k) { return reached(procs[k]); });
    var fails = list.filter(function (a) { return a.outcome !== 'ready'; });
    var body = id === 'trend' ? mTrend(fa({ days: Math.max(7, f.days), worker: f.worker, model: f.model, type: f.type }), Math.max(7, f.days)) : id === 'time' ? mTime(list, procs, done) : id === 'who' ? mWho(list) : mFails(fails);
    sheet({ title: MX[id], cls: 'chart', body: body, wire: function (sh) { sh.querySelectorAll('a').forEach(function (a) { a.addEventListener('click', closeSheet); }); wireRemake(sh); } });
  }
  function remakeClick(b) { return function () { b.disabled = true; b.textContent = 'Queued'; toast('Re-make of ' + title(b.dataset.remk) + ' queued · runs after the songs people picked'); }; }
  function wireRemake(root) { root.querySelectorAll('[data-remk]').forEach(function (b) { b.onclick = remakeClick(b); }); wireErr(root); }
  // R4B-05: a worker's error line, full width in mono, two lines at most, with a tap to see all of it
  function errBlock(text, id) {
    return '<span class="errwrap"><code class="errline" id="' + id + '">' + esc(text) + '</code><button class="lnk errmore" type="button" aria-expanded="false" aria-controls="' + id + '">Show the whole error</button></span>';
  }
  function wireErr(root) {
    (root || document).querySelectorAll('.errmore').forEach(function (b) {
      var c = document.getElementById(b.getAttribute('aria-controls'));
      // Only offer the tap when the line is actually cut
      if (c && c.scrollHeight <= c.clientHeight + 1) { b.hidden = true; return; }
      b.onclick = function () { var open = b.getAttribute('aria-expanded') !== 'true'; c.classList.toggle('all', open); b.setAttribute('aria-expanded', open); b.textContent = open ? 'Show less' : 'Show the whole error'; };
    });
  }
  function wireMetrics(arg) {
    document.querySelectorAll('[data-mx]').forEach(function (b) { b.onclick = function () { openChart(b.dataset.mx); }; });
    var md = $('.mfmore'); if (md) md.ontoggle = function () { S.mfOpen = md.open; };
    if (arg === 'fails') { var fl = $('#fl'); if (fl) setTimeout(function () { fl.scrollIntoView({ block: 'start' }); }, 0); }
    document.querySelectorAll('[data-days]').forEach(function (b) { b.onclick = function () { S.mf.days = +b.dataset.days; render(); }; });
    document.querySelectorAll('[data-mf]').forEach(function (s) { s.onchange = function () { S.mf[s.dataset.mf] = s.value; render(); var n = $('#' + s.id); if (n) n.focus(); }; });
    var c = $('#csv'); if (c) c.onclick = function () { exportCsv(fa(S.mf)); };
    wireRemake(document);
  }

  // ---------- A-24 Song making log ----------
  function vLog(id) {
    var at = A.attempts.filter(function (a) { return a.mediaId === id; });
    var job = A.queue.filter(function (j) { return j.mediaId === id; });
    var procs = byProc(at), keys = Object.keys(procs), f = failOf(id);
    var h = '<div class="page">' + head('log', esc(song(id).a) + ' · ' + song(id).len + ' long · sung ' + (song(id).sung || 0) + ' times', prov('log'), 'metrics').replace('>Song making log<', '>' + esc(title(id)) + '<');
    h += '<div class="btns"><a class="btn btn-ghost btn-sm" href="#song/' + id + '">Fix this song</a><button class="btn btn-ghost btn-sm" type="button" data-remk="' + id + '">' + ic('restart') + 'Re-make</button></div>';
    // Decision 3: a song that couldn't be made says the one rule every surface uses
    if (f) h += '<div class="banner no">' + ic('alert') + '<div><b>Couldn\'t be made</b><p>' + esc(failText(f)) + '</p><p>Nothing else happens until you re-make it. ' + (f.by ? 'Nobody is taken out of the line.' : '') + '</p></div></div>';
    job.forEach(function (j) { var L = qline(j); h += '<div class="banner' + (L.st.indexOf('On hold') >= 0 ? ' no' : '') + '">' + ic('clock') + '<div><b>Now: ' + esc(JT[j.jobType]) + ' · ' + esc(L.sub) + '</b><p>' + esc(forWho(j)) + '. Step ' + esc(j.stage) + '.</p></div></div>'; });
    if (!keys.length && !job.length) return h + '<div class="card"><p>No timings were recorded for this song. It was made before the job log existed.</p></div></div>';
    keys.reverse().forEach(function (k, i) {
      var l = procs[k], ok = reached(l), t0 = l[0].enqueuedAt, t1 = Math.max.apply(null, l.map(function (a) { return a.finishedAt; }));
      var live = !ok && job.length && i === 0;
      h += '<section class="card" aria-labelledby="run' + i + '"><header><h2 id="run' + i + '">Run ' + (keys.length - i) + ' · ' + when(t0) + '</h2>' + (ok ? stat('ok', 'Ready in ' + dur(t1 - t0)) : live ? stat('info', 'Being made') : stat('no', 'Not ready')) + '</header>' +
        '<table class="tbl log"><thead><tr><th>Step</th><th>Worker</th><th>Model</th><th class="n">Waited</th><th class="n">Took</th><th class="res">Result</th></tr></thead><tbody>' +
        l.map(function (a) {
          var res = a.outcome === 'ready' ? stat('ok', 'Ready') : stat(a.outcome === 'abandoned' ? 'warn' : 'no', a.outcome === 'abandoned' ? 'Retried' : 'Failed');
          // R4B-20: friendly model names, with the id in mono under them and breaking only at underscores
          var m = a.jobType === 'stems' ? esc(model('stems', a.model).label) : a.jobType === 'align' ? esc('Whisper ' + a.asrModel + ', ' + (a.syncMode === 'forced' ? 'word by word' : 'line by line') + ', ' + model('aligner', a.aligner).label.replace(' (default)', '')) + '<br>' + mid(a.aligner) : 'YouTube (yt-dlp)';
          // R4B-05: under 30em the cells stack two to a row, the result sits on the step's title row, and the error is its own full-width row
          return '<tr><td data-l="Step"><span class="stp">' + esc(JT[a.jobType]) + (a.attempt > 1 ? ' · try ' + a.attempt : '') + '</span><span class="rchip">' + res + '</span></td><td class="wide" data-l="Worker">' + esc(wname(a.workerId)) + ' · ' + (a.device === 'cuda' ? 'GPU' : 'CPU') + ', ' + a.threads + ' threads</td><td class="wide" data-l="Model">' + m + '</td>' +
            '<td class="n" data-l="Waited">' + dur(a.assignedAt - a.enqueuedAt) + '</td><td class="n" data-l="Took">' + dur(work(a)) + '</td><td class="res" data-l="Result">' + res + '</td></tr>' +
            (a.error ? '<tr class="errrow"><td colspan="6" data-l="Error">' + errBlock(a.error, 'le' + a.id) + '</td></tr>' : '');
        }).join('') + '</tbody></table>' +
        '<details><summary class="lnk">Inside each step</summary><ul class="legend" style="display:grid">' + l.filter(function (a) { return a.outcome === 'ready'; }).map(function (a) {
          return '<li>' + esc(JT[a.jobType]) + ': ' + (a.stages || []).map(function (s) { return '<code>' + esc(s.stage) + '</code> ' + dur(s.ms); }).join(' · ') + '</li>';
        }).join('') + '</ul></details></section>';
    });
    return h + (S.dev.build ? '<p class="note">Model aligner name per run needs B5. Everything else here is stored per attempt today (job_attempts).</p>' : '') + '</div>';
  }

  // ---------- A-13 Storage ----------
  function vStorage() {
    // The same numbers as the phone's "Room for new songs" (party.js box.storage): what's left under the cap
    var st = S.storage, low = S.dev.storagelow, free = freeGb();
    var used = low ? st.capGb - free : st.parts.reduce(function (s, p) { return s + p.gb; }, 0);
    var canClear = st.parts.reduce(function (s, p) { return s + (p.clearable || 0); }, 0);
    var h = '<div class="page">' + head('storage', free + ' GB left for new songs (about ' + (low ? st.lowSongsRoom : st.songsRoom) + ' songs). Songs use ' + used.toFixed(1) + ' of the ' + st.capGb + ' GB cap; the disk has ' + st.diskFreeGb + ' GB free.');
    if (low) h += '<div class="banner no">' + ic('alert') + '<div><b>Storage is nearly full</b><p>New songs stop being saved at ' + st.stopGb + ' GB left. Ready songs still play. Clear made files below, or raise the cap.</p>' + (hiddenOf('storage') ? '<p>' + hidTag(hiddenOf('storage')) + '</p>' : '') + '</div></div>';
    h += '<section class="card" aria-labelledby="su"><header><h2 id="su">What\'s using space</h2>' + prov('log') + '</header>' +
      '<div class="meter' + (low ? ' warn' : '') + '" role="img" aria-label="' + Math.round(used / st.capGb * 100) + '% of the cap used"><span style="width:' + Math.min(100, used / st.capGb * 100).toFixed(1) + '%"></span></div>' +
      '<div class="list">' + st.parts.map(function (p) {
        return '<div class="item"><span class="tx"><b>' + esc(p.label) + '</b><small>' + esc(p.note) + '</small></span><span class="end num"><b>' + (p.gb < 1 ? Math.round(p.gb * 1000) + ' MB' : p.gb.toFixed(1) + ' GB') + '</b>' + (p.keep ? tag('info', 'Back up') : tag('ok', 'Can be made again')) + '</span></div>';
      }).join('') + '</div></section>' +
      '<div class="setgrp"><h3>Clear space</h3><div class="setcard"><button class="setr" type="button" id="clear"' + (canClear < 0.01 ? ' disabled' : '') + '>' + ic('disk', 'si') + '<span class="tx"><b>Clear ' + canClear.toFixed(1) + ' GB of made files</b><small>Thumbnails, and stems of songs nobody sang in 90 days. They\'re made again if someone picks them.</small></span><span class="end">' + ic('back', 'chev') + '</span></button>' +
      '<div class="setr"><span class="tx"><b>Cap for songs</b><small>Set by <code>ENCORE_MEDIA_MAX_GB</code>, needs a restart</small></span><span class="end"><span class="val">' + st.capGb + ' GB</span></span></div></div></div>';
    return h + '</div>';
  }
  function wireStorage() {
    var c = $('#clear'); if (!c) return;
    c.onclick = function () {
      confirmIt('Clear 4.3 GB?', 'Removes thumbnails and the made files of 12 songs nobody sang in 90 days. Original audio and lyrics stay. Those songs take about 2 min to make again when picked.', 'Clear space', function () {
        S.storage.parts.forEach(function (p) { if (p.clearable) { p.gb = +(p.gb - p.clearable).toFixed(2); p.clearable = 0; } });
        S.storage.freeGb += 4.3; if (S.dev.storagelow) { S.dev.storagelow = false; S.hidden = S.hidden.filter(function (x) { return x.check !== 'storage'; }); drawDev(); }
        render(); toast('Cleared 4.3 GB');
      });
    };
  }

  // ---------- A-14 Network and joining ----------
  function vNetwork() {
    var http = S.dev.plainhttp, addr = http ? A.box.lan : A.box.join;
    var h = '<div class="page">' + head('network', 'The address on the TV\'s QR, and whether phones can reach it.');
    h += '<div class="checks">' + ckRow({ k: 'ok', t: 'Phones can reach the box', p: 'Checked from this browser at ' + clock(NOW) + '.', fix: '<button class="btn btn-ghost btn-sm" type="button" id="recheck">Check again</button>' }) +
      (http ? ckRow({ k: 'warn', t: 'Phones join over plain http', p: 'Joining works. Phone browsers turn off Copy link and keeping the screen awake, and the TV\'s browser can\'t change key, without https.', fix: '<a class="btn btn-ghost btn-sm" href="#about">Set an https address</a>' }) :
        ckRow({ k: 'ok', t: 'Secure address (https)', p: 'Every phone feature works.' })) + '</div>';
    h += '<div class="setgrp"><h3>Join address</h3><div class="setcard" role="radiogroup" aria-label="Join address">' +
      [[A.box.join, 'Through your https proxy'], [A.box.lan, 'This machine on the Wi-Fi']].map(function (o) {
        return '<button class="setr opt" type="button" role="radio" aria-checked="' + (addr === o[0]) + '" data-addr="' + o[0] + '"><span class="tx"><b><code>' + esc(o[0]) + '</code></b><small>' + o[1] + '</small></span>' + ic('check', 'tick') + '</button>';
      }).join('') + '</div><p class="fn note">Only the admin can change this: a guest changing it could send phones to the wrong place.</p></div>' +
      '<section class="card" aria-labelledby="hj"><header><h2 id="hj">How guests join</h2></header><div class="inrow"><div class="qrplate" style="--qs:calc(var(--enc-size-tile) * 0.8)">' + qrSvg() + '</div>' +
      '<div><p class="mono">' + esc(addr.replace(/^https?:\/\//, '')) + '</p><p>Room code <b>PINE 42</b></p><p class="note">The TV shows this; phones never need the admin key.</p></div></div></section>';
    return h + '</div>';
  }
  function qrSvg() {
    var r = '', seed = 11; function n() { seed = (seed * 48271) % 2147483647; return seed / 2147483647; }
    for (var y = 0; y < 21; y++) for (var x = 0; x < 21; x++) {
      var fin = (x < 7 && y < 7) || (x > 13 && y < 7) || (x < 7 && y > 13);
      var on = fin ? (x % 20 === 0 || y % 20 === 0 || x === 6 || y === 6 || x === 14 || y === 14 || (x > 1 && x < 5 && y > 1 && y < 5) || (x > 15 && x < 19 && y > 1 && y < 5) || (x > 1 && x < 5 && y > 15 && y < 19)) : n() > 0.5;
      if (on) r += '<rect x="' + x + '" y="' + y + '" width="1" height="1"/>';
    }
    return '<svg class="qr" viewBox="0 0 21 21" role="img" aria-label="Join QR code (sample)">' + r + '</svg>';
  }
  function wireNetwork() {
    $('#recheck').onclick = function () { this.disabled = true; this.innerHTML = '<span class="spin sm" aria-hidden="true"></span>Checking…'; setTimeout(function () { render(); toast('Phones can reach the box'); }, 600); };
    document.querySelectorAll('[data-addr]').forEach(function (b) { b.onclick = function () { S.dev.plainhttp = b.dataset.addr.indexOf('http:') === 0; drawDev(); render(); toast('Saved · the TV shows the new QR'); }; });
  }

  // ---------- A-15 Sources ----------
  function vSources() {
    var lastYt = A.attempts.filter(function (a) { return a.jobType === 'fetch' && /429/.test(a.error || ''); }).pop();
    return '<div class="page">' + head('sources', 'Where songs and lyrics come from. Workers check these and report problems.') +
      '<div class="setgrp"><h3>Audio</h3><div class="setcard" role="radiogroup" aria-label="Audio source"><button class="setr opt" type="button" role="radio" aria-checked="true"><span class="tx"><b>YouTube (yt-dlp)</b><small>Searches and downloads the song\'s audio</small></span>' + ic('check', 'tick') + '</button></div></div>' +
      '<div class="checks">' + ckRow({ k: 'ok', t: 'YouTube downloads work', p: 'Stage GPU and Kitchen laptop checked at start.' + (lastYt ? ' Last refusal ("Too Many Requests") was ' + ago(lastYt.finishedAt) + '; Encore retried.' : '') }) +
      ckRow({ k: 'ok', t: 'Lyrics providers reachable', p: 'Captions from the video, LRCmux and LRCLIB. If none answer, Whisper listens to the voice instead.' }) + '</div>' +
      '<div class="setgrp"><h3>Set on each worker</h3><div class="setcard">' +
      '<div class="setr"><span class="tx"><b>Name songs with MusicBrainz</b><small><code>ENCORE_ANNOTATE</code></small></span><span class="end"><span class="val">On</span></span></div>' +
      '<div class="setr"><span class="tx"><b>Offline mode</b><small><code>ENCORE_OFFLINE</code>: only files already on the box</small></span><span class="end"><span class="val">Off</span></span></div>' +
      '<div class="setr"><span class="tx"><b>Lyrics providers</b><small><code>ENCORE_LRCMUX_URL</code>, <code>ENCORE_LRCLIB_URL</code></small></span><span class="end"><span class="val">Defaults</span></span></div></div>' +
      '<p class="fn note">' + prov('be') + ' Showing these per worker needs workers to report them (B4). Today they\'re env vars read at start.</p></div></div>';
  }

  // ---------- A-16 Song-making rules ----------
  function vRules() {
    var old = Object.keys(P.songs).filter(function (id, i) { return i % 3 === 0; }).length;
    return '<div class="page">' + head('rules', 'Limits that keep workers from being swamped.') +
      '<div class="setgrp"><h3>Picking songs</h3><div class="setcard"><div class="setr"><span class="tx"><b id="ps">Songs one singer can have being made at once</b><small>0 means no limit. Ready songs don\'t count.</small></span><span class="end mstep" role="group" aria-labelledby="ps"><button type="button" aria-label="Fewer" data-ps="-1"' + (S.profile.perSinger <= 0 ? ' disabled' : '') + '>' + ic('minus') + '</button><output>' + (S.profile.perSinger || 'No limit') + '</output><button type="button" aria-label="More" data-ps="1"' + (S.profile.perSinger >= 20 ? ' disabled' : '') + '>' + ic('plus') + '</button></span></div></div></div>' +
      '<div class="setgrp"><h3>Rooms</h3><div class="setcard"><div class="setr"><span class="tx"><b id="rc">Most phones in one party</b><small>' + S.rooms[0].people + ' of ' + S.rooms[0].cap + ' in ' + esc(S.rooms[0].code) + ' now. A guest who scans after that sees "This party is full" on their phone; the TV shows "The party is full".</small></span><span class="end mstep" role="group" aria-labelledby="rc"><button type="button" aria-label="Fewer" data-cap="-1"' + (S.rooms[0].cap <= 4 ? ' disabled' : '') + '>' + ic('minus') + '</button><output>' + S.rooms[0].cap + '</output><button type="button" aria-label="More" data-cap="1"' + (S.rooms[0].cap >= 40 ? ' disabled' : '') + '>' + ic('plus') + '</button></span></div></div></div>' +
      '<div class="setgrp"><h3>Better copies</h3><div class="setcard"><button class="setr" type="button" role="switch" aria-checked="' + S.profile.upgrade + '" data-pt="upgrade">' + ic('star', 'si') + '<span class="tx"><b>Re-process at higher quality</b><small>After a song is ready, make a better copy with ' + esc(model('stems', S.profile.upgradeModel).label) + ' when a worker is free. Never swaps mid-song.</small></span><span class="end"><span class="tgl"><i>' + ic('check') + '</i></span></span></button>' +
      '<a class="setr" href="#profile">' + ic('settings', 'si') + '<span class="tx"><b>Which model for better copies</b></span><span class="end"><span class="val">' + esc(model('stems', S.profile.upgradeModel).label) + '</span>' + ic('back', 'chev') + '</span></a></div></div>' +
      '<div class="setgrp"><h3>Re-make old songs</h3><div class="setcard"><button class="setr" type="button" id="bulk">' + ic('restart', 'si') + '<span class="tx"><b>Re-make ' + old + ' songs made with Demucs htdemucs</b><small>Uses today\'s model profile. They run after the songs people pick.</small></span><span class="end">' + ic('back', 'chev') + '</span></button></div></div></div>';
  }
  function wireRules() {
    document.querySelectorAll('[data-pt]').forEach(function (b) { b.onclick = function () { S.profile.upgrade = !S.profile.upgrade; render(); toast('Saved'); }; });
    document.querySelectorAll('[data-cap]').forEach(function (b) { b.onclick = function () { var r = S.rooms[0]; r.cap = Math.max(4, Math.min(40, r.cap + +b.dataset.cap)); render(); toast('Saved · rooms take up to ' + r.cap + ' people'); }; });
    document.querySelectorAll('[data-ps]').forEach(function (b) { b.onclick = function () { S.profile.perSinger = Math.max(0, Math.min(20, S.profile.perSinger + +b.dataset.ps)); render(); toast('Saved'); }; });
    $('#bulk').onclick = function () { confirmIt('Re-make 15 songs?', 'They\'re split again with today\'s profile, one by one, after the songs people pick. Each song keeps playing as it is until its new copy is ready.', 'Re-make 15 songs', function () { toast('15 re-makes queued'); }, false); };
  }

  // ---------- A-17 Accounts, A-18 Account ----------
  function vAccounts() {
    var list = S.accounts.filter(function (a) { return !S.removed['acc-' + a.id]; });
    return '<div class="page">' + head('accounts', list.length + ' saved accounts. People in tonight\'s room are on Room settings › People.') +
      (list.length ? '<div class="list">' + list.map(function (a) {
        return '<a class="item" href="#account/' + a.id + '">' + chip(a.id, (a.admin ? '<b class="hl">ADMIN</b>' : '') + (a.id === S.rooms[0].host ? '<b class="hl">HOST</b>' : '')) + '<span class="tx"><small>' + a.phones + ' phone' + (a.phones > 1 ? 's' : '') + ' · ' + (a.password ? 'has a password' : 'no password') + ' · ' + a.nights + ' nights kept</small><small>Last seen ' + ago(a.lastSeen) + '</small></span><span class="end">' + ic('back', 'chev') + '</span></a>';
      }).join('') + '</div>' : '<div class="card"><p>No saved accounts yet. Guests save one from You › Account.</p></div>') + '</div>';
  }
  function vAccount(id) {
    var a = S.accounts.filter(function (x) { return x.id === id; })[0];
    if (!a || S.removed['acc-' + id]) return '<div class="page">' + head('account', 'That account was deleted.', '', 'accounts') + '</div>';
    var n = person(id).name;
    return '<div class="page">' + head('account', a.phones + ' phones · ' + (a.password ? 'has a password' : 'no password') + ' · last seen ' + ago(a.lastSeen), chip(id), 'accounts').replace('>Account<', '>' + esc(n) + '<') +
      '<div class="setgrp"><h3>Sign-in</h3><div class="setcard">' +
      '<button class="setr" type="button" data-act="phones">' + ic('wifi', 'si') + '<span class="tx"><b>Sign out ' + n + '\'s phones</b><small>' + a.phones + ' phones need the password, or a new join, next time</small></span></button>' +
      '<button class="setr" type="button" data-act="code">' + ic('key', 'si') + '<span class="tx"><b>Reset password</b><small>Gives a one-time code to read out to ' + n + '</small></span></button></div></div>' +
      // R4B-01: admin power is its own group, away from password chores, and turning it on goes through a confirm
      '<div class="setgrp"><h3>Admin power</h3><div class="setcard">' +
      '<button class="setr" type="button" role="switch" aria-checked="' + a.admin + '" data-act="admin">' + ic('lock', 'si') + '<span class="tx"><b>Opens Admin without the key</b><small>' + (a.admin ? n + ' can change workers, songs, storage and accounts from their phone' : 'Off. ' + n + ' can\'t open Admin.') + '</small></span><span class="end"><span class="tgl"><i>' + ic('check') + '</i></span></span></button></div>' +
      (id === S.rooms[0].host ? '<p class="fn note">' + n + ' is tonight\'s host. Host and admin are separate: being host gives no admin power.</p>' : '') + '</div>' +
      '<div class="setgrp"><h3>Tidy up</h3><div class="setcard">' +
      '<button class="setr" type="button" data-act="merge">' + ic('people', 'si') + '<span class="tx"><b>Merge with another account</b><small>When one person made two</small></span><span class="end">' + ic('back', 'chev') + '</span></button>' +
      '<button class="setr danger" type="button" data-act="delete">' + ic('close', 'si') + '<span class="tx"><b>Delete account</b><small>Their nights and playlists go for good</small></span></button></div></div></div>';
  }
  function wireAccount(id) {
    var a = S.accounts.filter(function (x) { return x.id === id; })[0]; if (!a) return;
    var n = person(id).name;
    document.querySelectorAll('[data-act]').forEach(function (b) {
      b.onclick = function () {
        var k = b.dataset.act;
        if (k === 'admin') setAdmin(a, !a.admin);
        if (k === 'phones') confirmIt('Sign out ' + n + '\'s phones?', 'All ' + a.phones + ' phones are signed out. ' + n + ' keeps the account and can log in again.', 'Sign out phones', function () { a.phones = 0; render(); toast(n + '\'s phones signed out'); });
        if (k === 'code') confirmIt('Reset ' + n + '\'s password?', 'The old password stops working. You get a one-time code to give ' + n + '.', 'Reset password', function () { sheet({ title: 'Code for ' + n, body: '<p>Read this out to ' + n + '. It works once, for 15 minutes.</p><p class="mono" style="font-size:var(--enc-font-size-phone-title)">CODE-EXAMPLE</p>', foot: '<button class="btn btn-primary" type="button" data-close>Done</button>', wire: function (sh) { sh.querySelector('footer [data-close]').onclick = closeSheet; } }); });
        if (k === 'merge') sheet({ title: 'Merge ' + n + ' with…', body: '<div class="setcard" role="radiogroup" aria-label="Merge with">' + S.accounts.filter(function (x) { return x.id !== id; }).map(function (x) { return '<button class="setr opt" type="button" role="radio" aria-checked="false" data-into="' + x.id + '"><span class="tx"><b>' + esc(person(x.id).name) + '</b><small>' + x.nights + ' nights</small></span>' + ic('check', 'tick') + '</button>'; }).join('') + '</div>',
          wire: function (sh) { sh.querySelectorAll('[data-into]').forEach(function (r) { r.onclick = function () { var into = person(r.dataset.into).name; closeSheet(); confirmIt('Merge ' + n + ' into ' + into + '?', 'Nights, playlists and phones move to ' + into + '. ' + n + '\'s account goes.', 'Merge', function () { S.removed['acc-' + id] = true; go('accounts'); toast('Merged into ' + into, function () { delete S.removed['acc-' + id]; render(); }); }); }; }); } });
        if (k === 'delete') confirmIt('Delete ' + n + '\'s account?', 'Their kept nights and playlists go for good, and their phones are signed out.', 'Delete account', function () { S.removed['acc-' + id] = true; go('accounts'); toast(n + '\'s account deleted', function () { delete S.removed['acc-' + id]; render(); }); });
      };
    });
  }

  // R4B-01: every change to who can open Admin. On: a confirm that says what it grants, then Undo. Off: Undo (and a
  // confirm when it's your own login, since you'd need the key again).
  function setAdmin(a, on) {
    var n = pname(a.id), self = a.id === ME;
    var done = function () { a.admin = on; render(); toast(on ? n + '\'s login opens Admin' : n + '\'s login no longer opens Admin', function () { a.admin = !on; render(); }); };
    if (on) return confirmIt('Let ' + n + ' open Admin without the key?', '<p>' + esc(n) + '\'s login gets the whole box, the same as the admin key, from any phone they\'re logged in on:</p>' +
      '<ul class="grants"><li>Turn workers and their jobs on or off, and change models</li><li>Fix, re-make and delete songs, for every room</li><li>Sign people\'s phones out, reset passwords, merge and delete accounts</li><li>Release a stuck host and change the join address</li></ul>' +
      '<p>Being host doesn\'t need this. You can turn it off here at any time.</p>', 'Let ' + n + ' open Admin', done, false);
    if (self) return confirmIt('Stop your login opening Admin?', 'Phones where you\'re logged in stop opening Admin. To get back in you\'ll need the admin key or the link from the server log. This browser stays signed in until you sign out.', 'Stop it', done);
    done();
  }

  // ---------- P2 stubs: A-19 Rooms, A-21 About, A-22 Tag songs ----------
  function later(t) { return '<div class="banner">' + ic('info') + '<div><b>Later (P2)</b><p>' + t + '</p></div></div>'; }
  function vRooms() {
    var r = S.rooms[0];
    return '<div class="page">' + head('rooms', 'Rooms open on this box.', tag('info', 'Later')) + later('A light version so a stuck host can be released. Needs B11 (opt-in host).') +
      '<div class="list"><div class="item"><span class="tx"><b>' + esc(r.code) + ' · ' + r.people + ' people · ' + esc(r.phase) + '</b>' + (r.host ? '<span class="inrow">' + chip(r.host, '<b class="hl">HOST</b>') + '<small>host since ' + esc(typeof r.hostSince === 'number' ? clock(r.hostSince) : r.hostSince) + (r.locks && r.locks.length ? ' · locked: ' + esc(r.locks.join(', ')) : '') + '</small></span>' : '<small>No host: everyone can change room settings</small>') +
        // R4C-14: the same totals as the phone's recap and the TV's T-11 / T-12 (party.js recap)
        (r.tonight ? '<small class="tonight">' + (r.withLast ? 'Tonight, with the last song: ' : 'Tonight so far: ') + r.tonight.songs + ' songs, ' + r.tonight.singers + ' singers, ' + r.tonight.cheers + ' cheers from ' + r.tonight.people + ' people</small>' : '') + '</span>' +
      '<span class="end">' + (r.host ? '<button class="btn btn-ghost btn-sm" type="button" id="rel">Release host</button>' : '') + '</span></div></div><p class="note">Admin isn\'t the host. ' + esc(pname(ME)) + ' can take host from their own phone like anyone.</p></div>';
  }
  function wireRooms() {
    var b = $('#rel'); if (!b) return;
    b.onclick = function () { var r = S.rooms[0], who = person(r.host).name; confirmIt('Release ' + who + ' as host?', 'Room controls open to everyone in ' + r.code + '. The TV says "Room controls are open again".', 'Release host', function () { var old = r.host; r.host = null; render(); toast(who + ' is no longer host', function () { r.host = old; render(); }); }); };
  }
  function vAbout() {
    var env = [['Version', A.box.version], ['Address it listens on', '0.0.0.0:3000 (HOST, PORT)'], ['Join address fallback', 'ENCORE_PUBLIC_ORIGIN: ' + A.box.join], ['Data folder', '/data (DATA_DIR)'], ['Song folders', 'audio, derived, meta (MEDIA_DIR)'], ['Fixed admin key', 'Not set: a new one each start (ENCORE_ADMIN_TOKEN)'], ['Worker token', 'Set, shown as ' + A.box.keyMasked], ['Storage cap', A.storage.capGb + ' GB (ENCORE_MEDIA_MAX_GB)']];
    return '<div class="page">' + head('about', 'Settings that only change in the server\'s environment, read only.', tag('info', 'Later')) + later('Read-only list; change these in compose.yaml and restart.') +
      '<div class="setcard">' + env.map(function (e) { return '<div class="setr"><span class="tx"><b>' + esc(e[0]) + '</b><small class="mono">' + esc(e[1]) + '</small></span></div>'; }).join('') + '</div></div>';
  }
  function vTags() {
    return '<div class="page">' + head('tags', 'Add moods, decades and genres by hand, for browsing by mood (G-38).', tag('info', 'Later')) + later('A future extension. Encore\'s songs carry too little metadata to build mood rows on their own. The media_tags table already exists.') +
      '<div class="list">' + ['valerie', 'dancing-queen', 'mr-brightside'].map(function (id) { var s = song(id); return '<div class="item"><span class="art" style="--c:' + s.c + '" aria-hidden="true"></span><span class="tx"><b>' + esc(s.t) + '</b><span class="chips">' + s.moods.map(function (m) { return tag('', m); }).join('') + tag('', s.dec) + tag('', s.genre) + '</span></span></div>'; }).join('') + '</div></div>';
  }

  // ---------- Dev panel and Jump to a screen (prototype only) ----------
  var DEVS = [['first', 'First run', 'No worker yet, first-run card'], ['offline', 'Worker offline', 'Stage GPU drops off'], ['missing', 'Model missing on worker', 'Kitchen laptop set to Roformer, which it lacks'],
    ['testfail', 'Test fails', 'Test this worker fails at stems'], ['storagelow', 'Storage low', '1.9 GB left for songs'], ['plainhttp', 'Plain http', 'Join address is http'],
    ['hidden', 'Warning hidden for the room', 'Storage low, hidden on phones by the host (or the admin)'], ['asked', 'A guest asked', 'Sam tapped "Ask the box\'s admin"'],
    ['unreachable', 'Can\'t reach the box', 'This page lost the box (S-01)'], ['expired', 'Session ran out', 'Signed out: back to A-04'], ['build', 'Show build status', 'Tags for what needs backend work']];
  var JUMP = [['A-04', 'signout', 'Admin sign-in'], ['A-04', 'guest', 'Sign-in: a guest arrives'], ['A-05', 'key', 'Where\'s my admin key?'], ['A-06', 'home', 'Admin home'], ['A-07', 'workers', 'Workers'], ['A-08', 'worker/stage-gpu', 'Worker detail: Stage GPU'],
    ['A-08', 'worker/old-mini', 'Worker detail: offline'], ['A-09', 'profile', 'Model profile'], ['A-10', 'test/stage-gpu', 'Test this worker'], ['A-11', 'library', 'Library'], ['A-11', 'library/reports', 'Lyrics reports'],
    ['A-12', 'song/take-on-me', 'Song fix'], ['A-13', 'storage', 'Storage'], ['A-14', 'network', 'Network and joining'], ['A-15', 'sources', 'Sources'], ['A-16', 'rules', 'Song-making rules'], ['A-17', 'accounts', 'Accounts'],
    ['A-18', 'account/theo', 'Account'], ['A-19', 'rooms', 'Rooms (P2)'], ['A-20', 'access', 'Admin access'], ['A-21', 'about', 'About this box (P2)'], ['A-22', 'tags', 'Tag songs (P2)'], ['A-23', 'metrics', 'Processing metrics'], ['A-23', 'metrics/fails', 'Metrics: failures'], ['A-24', 'log/bohemian', 'Song making log'], ['–', 'settings', 'Settings tab (phone)']];
  function drawDev() {
    $('#devp').innerHTML = '<h2>Simulate the box</h2><div class="setcard">' + DEVS.map(function (d) {
      return '<button class="setr" type="button" role="switch" aria-checked="' + S.dev[d[0]] + '" data-dev="' + d[0] + '"><span class="tx"><b>' + d[1] + '</b><small>' + d[2] + '</small></span><span class="end"><span class="tgl"><i>' + ic('check') + '</i></span></span></button>';
    }).join('') + '<button class="setr" type="button" role="switch" aria-checked="' + document.documentElement.classList.contains('bigtext') + '" data-dev="bigtext"><span class="tx"><b>Text at 130%</b></span><span class="end"><span class="tgl"><i>' + ic('check') + '</i></span></span></button>' +
      '<button class="setr" type="button" role="switch" aria-checked="' + document.documentElement.classList.contains('reduce') + '" data-dev="reduce"><span class="tx"><b>Reduce motion</b></span><span class="end"><span class="tgl"><i>' + ic('check') + '</i></span></span></button></div>' +
      '<details open><summary>Jump to a screen</summary><ul class="jump">' + JUMP.map(function (j) { return '<li><a href="#' + j[1] + '"><code>' + j[0] + '</code>' + esc(j[2]) + '</a></li>'; }).join('') + '</ul></details>';
    $('#devp').querySelectorAll('[data-dev]').forEach(function (b) {
      b.onclick = function () {
        var k = b.dataset.dev;
        if (k === 'bigtext' || k === 'reduce') document.documentElement.classList.toggle(k);
        else {
          S.dev[k] = !S.dev[k];
          if (k === 'missing') setDevMissing();
          if (k === 'hidden') { S.hidden = S.hidden.filter(function (x) { return x.check !== A.hiddenDemo.check; }); if (S.dev.hidden) { S.dev.storagelow = true; S.hidden.push(clone(A.hiddenDemo)); } }
          if (k === 'expired' && S.dev.expired) { S.signedIn = false; S.expiredNote = true; sessionStorage.setItem('enc-admin', 'out'); history.replaceState(null, '', location.pathname + location.search + '#signin'); }
        }
        drawDev(); render();
      };
    });
  }
  $('#devt').onclick = function () { var p = $('#devp'), open = p.hidden; p.hidden = !open; this.setAttribute('aria-expanded', open); if (open) drawDev(); };

  // ---------- render ----------
  var VIEWS = {
    home: [vHome, wireHome], settings: [vSettings], workers: [vWorkers], worker: [vWorker, wireWorker], test: [vWorker, function (id) { wireWorker(id); if (worker(id)) openTest(id); }],
    profile: [vProfile, wireProfile], library: [vLibrary, wireLibrary], song: [vSong, wireSong], storage: [vStorage, wireStorage],
    network: [vNetwork, wireNetwork], sources: [vSources], rules: [vRules, wireRules], accounts: [vAccounts], account: [vAccount, wireAccount],
    rooms: [vRooms, wireRooms], access: [vAccess, wireAccess], about: [vAbout], tags: [vTags], metrics: [vMetrics, wireMetrics], log: [vLog, wireMetrics], key: [vKey]
  };
  var lastKey = null;
  function render() {
    var r = route(), key = r.key;
    S.guest = key === 'guest' || S.guestQ;
    if (S.guest) key = 'signin';
    if (key === 'signout') { S.signedIn = false; sessionStorage.setItem('enc-admin', 'out'); history.replaceState(null, '', '#signin'); key = 'signin'; }
    if (key === 'link') {
      history.replaceState(null, '', location.pathname + location.search + '#signin');
      if (r.arg === A.box.adminKey) { S.signing = true; S.guest = false; setTimeout(function () { S.signing = false; signIn(); }, 700); } else S.signErr = true;
      key = 'signin';
    }
    if (!S.signedIn && key !== 'key') key = 'signin';
    if (S.signedIn && key === 'signin' && !S.guest) { go('home'); return; }
    var out = !S.signedIn || S.guest;
    $('#top').innerHTML = topHtml(!out);
    $('#nav').innerHTML = out ? '' : navHtml(key);
    $('#layout').style.gridTemplateColumns = out ? 'minmax(0,1fr)' : '';
    $('#nav').hidden = out;
    var html = key === 'signin' ? vSignin() : VIEWS[key][0](r.arg);
    // R4C-23: the S-01 banner, when this page loses the box
    if (S.dev.unreachable && !out) html = '<div class="banner warn conn" role="status">' + ic('wifi') + '<div><b>Can\'t reach the box</b><p>Trying again… Changes you make here wait until it\'s back. Ready songs keep playing in the room.</p></div></div>' + html;
    $('#main').innerHTML = html;
    document.title = (R[key] ? R[key][1] : 'Admin') + ' · Server admin · Encore';
    if (key === 'signin') wireSignin(); else if (VIEWS[key][1]) VIEWS[key][1](r.arg);
    document.querySelectorAll('[data-copy]').forEach(function (b) {
      b.onclick = function () {
        var t = $('#' + b.dataset.copy).textContent;
        var done = function () { b.textContent = 'Copied'; setTimeout(function () { b.textContent = 'Copy'; }, 2000); };
        if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(t).then(done, done); else done();
      };
    });
    var m = $('#menu'); if (m) m.onclick = function () {
      sheet({ title: 'All areas', body: '<nav class="navsheet" aria-label="Admin areas">' + navHtml(key) + '</nav>', wire: function (sh) { sh.querySelectorAll('a').forEach(function (a) { a.addEventListener('click', closeSheet); }); } });
    };
    // Phone dock: status pill + tab bar, only when signed in and under 60em
    var dk = $('#dock');
    dk.hidden = out || !ph();
    dk.innerHTML = dk.hidden ? '' : dockHtml(key);
    var sp = $('#spill'); if (sp) sp.onclick = openBox;
    dockH();
    var newKey = key + '/' + (r.arg || '');
    if (newKey !== lastKey) { window.scrollTo(0, 0); if (lastKey !== null) { var h1 = $('#ph'); if (h1) { h1.setAttribute('tabindex', '-1'); h1.focus({ preventScroll: true }); } } }
    lastKey = newKey;
  }
  // Publish the dock's height as --dock-h (in rem, so 130% text stays right); 0 while hidden or the keyboard is up
  function dockH() {
    var dk = $('#dock'), root = document.documentElement;
    var hgt = dk.hidden || root.classList.contains('kb') ? 0 : dk.getBoundingClientRect().height;
    root.style.setProperty('--dock-h', (hgt / parseFloat(getComputedStyle(root).fontSize)).toFixed(3) + 'rem');
  }
  if (window.ResizeObserver) new ResizeObserver(dockH).observe($('#dock'));
  // The keyboard rule (Now bar C): while a text field has focus on a phone, the pill and the tab bar hide and take no space
  var TYPING = 'input:not([type=range]):not([type=checkbox]):not([type=radio]),textarea';
  document.addEventListener('focusin', function (e) { if (ph() && e.target.matches && e.target.matches(TYPING)) { document.documentElement.classList.add('kb'); dockH(); } });
  document.addEventListener('focusout', function (e) {
    if (!e.target.matches || !e.target.matches(TYPING)) return;
    setTimeout(function () { var a = document.activeElement; if (!(a && a.matches && a.matches(TYPING))) { document.documentElement.classList.remove('kb'); dockH(); } }, 0);
  });
  if (MQ.addEventListener) MQ.addEventListener('change', function () { document.documentElement.classList.remove('kb'); render(); });
  // R4B-08: a guest asking on the phone (another tab) shows on Admin home straight away
  window.addEventListener('storage', function (e) { if (e.key === 'enc-asks' || e.key === null) render(); });
  window.addEventListener('hashchange', function () { if ($('#layer .scrim')) $('#layer').innerHTML = ''; render(); });
  render();
})();
