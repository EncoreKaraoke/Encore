/* Encore guest phone prototype: state, screens and the dev panel. Plain JS, no dependencies. */
(function () {
  'use strict';
  var D = window.ENC_DATA, S = D.songs, P = D.people;
  var html = document.documentElement;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return [].slice.call((r || document).querySelectorAll(s)); };
  var clone = function (o) { return JSON.parse(JSON.stringify(o)); };
  var RM = function () { return html.classList.contains('rm') || matchMedia('(prefers-reduced-motion: reduce)').matches; };
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var ic = function (n) { return '<svg aria-hidden="true"><use href="#i-' + n + '"/></svg>'; };
  var secs = function (len) { var p = len.split(':'); return +p[0] * 60 + +p[1]; };
  var mmss = function (s) { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); };
  var ordS = function (n) { var s = ['th', 'st', 'nd', 'rd'], v = n % 100; return s[(v - 20) % 10] || s[v] || s[0]; };
  var ord = function (n) { return n + '<sup>' + ordS(n) + '</sup>'; };
  var ordT = function (n) { return n + ordS(n); };
  var buzz = function (p) { try { if (navigator.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive) && (!window.ENC_BUZZ || window.ENC_BUZZ())) navigator.vibrate(p || 30); } catch (e) { /* no vibration here */ } };
  var KEYNAME = { '-4': 'much lower', '-3': 'lower', '-2': 'lower', '-1': 'a bit lower', '0': 'original', '1': 'a bit higher', '2': 'higher', '3': 'higher', '4': 'much higher' };
  var keyLabel = function (k) { return k === 0 ? '0' : (k > 0 ? '+' : '−') + Math.abs(k); };
  var REACTIONS = [['clap', 'Clap', 'clap'], ['love', 'Love', 'heart'], ['fire', 'On fire', 'flame'], ['star', 'Star', 'star'], ['again', 'Again!', 'restart']];
  var ONLINE = [
    ['o-valerie-live', 'Valerie (Live at the BBC)', 'Amy Winehouse', 2007, '4:02'],
    ['o-dq-live', 'Dancing Queen (Live)', 'ABBA', 1979, '4:10'],
    ['o-rasputin', 'Rasputin', 'Boney M.', 1978, '4:43'],
    ['o-mamma', 'Mamma Mia', 'ABBA', 1975, '3:32'],
    ['o-respect', 'Respect', 'Aretha Franklin', 1967, '2:28'],
    ['o-bohemian', 'Bohemian Rhapsody (Karaoke version)', 'Queen', 1975, '5:55'],
    ['o-adele-hello', 'Hello', 'Adele', 2015, '4:55'],
    ['o-9to5', '9 to 5', 'Dolly Parton', 1980, '2:45']
  ];
  var FAILS = { zombie: true }; // this one fails to prepare, to show the error row

  /* ------------------------------------------------------------ state */
  var st;
  function fresh() {
    return {
      joined: false, me: { name: '', slot: 2 }, firstTimer: false, clashOk: false, editing: false,
      phase: html.dataset.phase || 'peak',
      now: clone(D.line.now), queue: clone(D.line.queue), pool: clone(D.line.pool), seq: 10, here: D.here.slice(), lastCall: false, moment: 'arrive',
      picks: [], myTurn: null, last: null, failNext: false,
      playlists: clone(D.playlists), sungTonight: D.sungTonight.slice(), plSeq: 0,
      screen: 'join-scan', base: 'discover', overlay: null, side: null, arg: null,
      swap: null, cheers: 12, reaction: 'clap', taps: [], cool: false,
      hint: true, hintOn: false, peek: false, dotSeen: {}, lastIdx: null, jump: null, lineView: 'all', grab: null, rxOpen: false, ready: false, deckFor: null, twoFor: null,
      filter: 'all', q: '', prev: null, who: null, menu: null, justAdded: {}, codeErr: false,
      // added for the complete phone app (guest settings, host extras, shared states)
      // Roles (docs/roles-and-admin.md §2, §6): no host by default, so every guest has every room control.
      // role: 'none' | 'me' (this phone took host) | 'other' (hostId is the host). Taking host locks nothing; the host turns locks on.
      role: 'none', hostId: null, locks: {}, lockAll: false, hostSince: null, quiet: null, handTo: null, invite: null, rep: null,
      conn: 'online', discState: null, paused: false, featured: null, saveFail: false,
      crates: clone(D.crates), nights: clone(D.nights), checks: D.checks.map(function (c) { return { id: c.id, state: c.start || 'ready' }; }), cr: crFresh(),
      setupStep: 0, setupDone: false, started: true, removedMe: false,
      set: { keep: false, login: false, nights: true, buzz: true, rm: false, biglyr: false, skip: 'all', grace: '5', auto: true, behind: 'beat', dimlate: true, limit: '3' },
      saved: null, saveErr: null, mySung: [], nameErr: false, pwErr: null, loginErr: false, edit: null, pick: null, crSeq: 0,
      // Review 4: box warnings hidden on this phone only (owner decision 1), the TV dropping (R4C-17), who ended or removed
      hidden: {}, tvDown: false, endedBy: null, removedBy: null, asked: {}, turnSwap: false
    };
  }
  st = fresh();
  // This phone is always Sam's. The HOST badge goes on whoever took host: Sam (role 'me') or st.hostId (role 'other').
  var person = function (id) { if (id === 'me') return { id: 'me', name: st.me.name || 'You', slot: st.me.slot, host: st.role === 'me' }; var p = P[id] || D.everyonePeople[id]; if (!p) return p; var h = st.role === 'other' && id === st.hostId; return !!p.host === h ? p : Object.assign({}, p, { host: h }); };
  var guests = function () { return Object.keys(P); };
  /* ---------- Room controls and locks (C-22 to C-25) */
  // One switch per room control on Host controls (C-23), plus Lock everything.
  var CTL = [['skip', 'Skip', 'Skip anyone\'s song'], ['pause', 'Pause and restart', 'The song that\'s playing'], ['line', 'The line', 'Move or remove anyone\'s song'], ['turns', 'Turns', 'Who can skip, songs per guest, quiet phones'],
    ['tv', 'TV look and sound', 'Lyrics, behind the lyrics, on screen, sound'], ['phases', 'Night phases', 'Pick a phase, or let it switch'], ['crates', 'Crates', 'Make, edit and feature crates'],
    ['screens', 'Screens', 'Name, add or remove screens'], ['people', 'People', 'Remove someone from the room'], ['night', 'End the night', 'Ends it for everyone']];
  var CTLN = {}; CTL.forEach(function (c) { CTLN[c[0]] = c[1]; });
  var isHost = function () { return st.role === 'me'; };
  var hostName = function () { return st.role === 'other' ? person(st.hostId).name : st.role === 'me' ? 'you' : ''; };
  var locked = function (k) { return st.role === 'other' && (st.lockAll || !!st.locks[k]); };
  var lockN = function () { return st.lockAll ? CTL.length : CTL.filter(function (c) { return st.locks[c[0]]; }).length; };
  // Which control each room page and sheet belongs to, so a locked one shows the C-24 state
  var PAGECTL = { turns: 'turns', output: 'tv', 'tv-lyrics': 'tv', behind: 'tv', 'tv-screen': 'tv', phases: 'phases', screens: 'screens', people: 'people', person: 'people', 'host-crates': 'crates', 'crate-edit': 'crates',
    hostrow: 'line', feature: 'crates', addsongs: 'crates', addscreen: 'screens', screen: 'screens', endnight: 'night', rmguest: 'people', rmperson: 'people', delcrate: 'crates' };
  // C-24 on a control: visible but quiet, with a lock. Tapping it says who to ask.
  function lockBtn(k, label, cls) { return '<button class="btn btn-quiet lk' + (cls ? ' ' + cls : '') + '" data-go="locked/' + k + '" aria-label="' + esc(label) + ': locked by ' + esc(hostName()) + '. Ask ' + esc(hostName()) + '">' + ic('lock') + '<span>' + label + '</span></button>'; }
  function lockPlate(k) {
    var h = esc(hostName()), q = st.quiet;
    return '<div class="lockplate" role="status">' + ic('lock') + '<span><b>' + h + ' is the host</b>' + (q ? h + '\'s phone is quiet. ' + esc(CTLN[k] || 'This') + ' opens to everyone in ' + q.left + ' min.' : h + ' locked ' + esc((CTLN[k] || 'this').toLowerCase()) + '. You can look, not change. Ask ' + h + '.') + '</span><button class="btn btn-ghost mini" data-act="askHost" data-arg="' + k + '">Ask ' + h + '</button></div>';
  }
  var col = function (slot) { return 'var(--enc-color-singer-' + slot + ')'; };
  var isMine = function (e) { return !!e && (e.mine || (e.with === 'me' && !e.pending)); };
  var nextPick = function () { for (var i = 0; i < st.picks.length; i++) if (st.picks[i].status !== 'failed') return st.picks[i]; return null; };
  var songOf = function (e) { if (!e) return null; if (e.mine) { var p = nextPick(); return p ? p.song : null; } return e.song; };
  var myIndex = function () { for (var i = 0; i < st.queue.length; i++) if (isMine(st.queue[i])) return i; return -1; };
  var inPicks = function (id) { return st.picks.some(function (p) { return p.song === id; }); };
  function etaMin(idx) {
    var t = st.now ? st.now.left : 0;
    for (var i = 0; i < idx; i++) { var s = songOf(st.queue[i]); if (s) t += secs(S[s].len); }
    return Math.max(1, Math.ceil(t / 60));
  }
  function normalize() {
    // my placeholder turn exists only while I have a song waiting
    var i = st.queue.findIndex(function (e) { return e.mine; });
    if (i >= 0 && !nextPick()) st.queue.splice(i, 1);
    // No made-up arrivals here: the line only changes as the shared night (../shared/party.js) says, so it matches the TV.
  }
  // The box's admin is a person at the party (party.js: Ruth owns the box), never the host by default (owner decision 3)
  var adminName = function () { var a = D.admin && D.everyonePeople[D.admin]; return a ? a.name : ''; };
  var adminWho = function () { var n = adminName(); return n ? n + ', the box\'s admin' : 'the box\'s admin'; };
  var adminTold = function () { var n = adminName(); return n ? n + ', the box\'s admin, was told.' : 'The box\'s admin was told.'; };
  // Owner decision 4: one failed-song rule on every surface
  var OFFWAIT = 'Changes wait until you\'re back.'; // R4C-07: the one offline consequence
  var FAILTXT = D.failRule.phone; // the owner's sentence, kept once in party.js failRule
  var hereN = function () { return st.here.length; };
  var othersN = function () { return st.here.filter(function (k) { return k !== D.me; }).length; };
  // Bigger phone text (130%): the host strip folds into the host sheet so the Now bar stays two rows
  var bigText = function () { return parseFloat(getComputedStyle(html).fontSize) > 18; };
  // R4B-11: Bigger text is the app's existing 130% mode (the Dev panel's and the viewers' switch), kept on this phone
  var BIGK = 'enc-bigtext';
  function bigPref() { try { return localStorage.getItem(BIGK) === '1'; } catch (e) { return html.style.fontSize === '130%'; } }
  function setBig(on) { html.style.fontSize = on ? '130%' : ''; try { if (on) localStorage.setItem(BIGK, '1'); else localStorage.removeItem(BIGK); } catch (e) { /* private mode: this visit only */ } var c = $('[data-devc="big"]'); if (c) c.checked = on; }

  /* ------------------------------------------------------------ bits of markup */
  function chip(pid, o) {
    o = o || {}; var p = person(pid); if (!p) return '';
    var nm = pid === 'me' ? (o.you === false ? p.name : 'You') : p.name;
    return '<span class="singer' + (o.lg ? ' lg' : '') + '" style="--c:' + col(p.slot) + '"><i aria-hidden="true">' + esc(p.name.charAt(0).toUpperCase()) + '</i><span>' + esc(nm) + '</span>' + (p.host ? '<b class="hl">HOST</b>' : '') + '</span>';
  }
  function who(e) {
    var ids = [e.mine ? 'me' : e.who]; if (e.with) ids.push(e.with);
    return '<span class="who">' + ids.map(function (id, n) {
      var p = person(id);
      return (n ? '<span aria-hidden="true">+</span>' : '') + '<i style="--c:' + col(p.slot) + '" aria-hidden="true">' + esc(p.name.charAt(0)) + '</i><span class="n">' + esc(id === 'me' ? 'You' : p.name) + '</span>';
    }).join('') + '</span>';
  }
  var names = function (e) { var a = [e.mine ? 'You' : person(e.who).name]; if (e.with) a.push(e.with === 'me' ? 'you' : person(e.with).name); return a.join(' and '); };
  function art(s, big) { return '<span class="art" style="--c:' + s.c + '" aria-hidden="true">' + (s.online ? ic('cloud') : s.duet ? ic('duet') : '') + '</span>'; }
  function tagsFor(s, max) {
    var t = [];
    if (s.ready === 'cant') t.push('<span class="tag no">' + ic('alert') + "Can't make tonight</span>");
    else if (s.ready === 'prep') t.push('<span class="tag warn">' + ic('cloud') + 'Needs ~2 min prep</span>');
    if (s.duet) t.push('<span class="tag">' + ic('duet') + 'Duet</span>');
    if (s.sung > 2) t.push('<span class="tag">Sung ' + s.sung + '× here</span>');
    return t.slice(0, max || 2).join('');
  }
  function addBtn(s) {
    var label = esc(s.t + ', ' + s.a);
    if (st.justAdded[s.id]) return '<button class="add done" data-act="addDup" data-arg="' + s.id + '" aria-label="Added ' + label + '">' + ic('check') + 'Added</button>';
    if (inPicks(s.id)) return '<button class="add mine" data-act="addDup" data-arg="' + s.id + '" aria-label="' + label + ' is in your songs">' + ic('check') + 'Added</button>';
    if (s.ready === 'cant') return '<button class="add" disabled aria-label="Can\'t add ' + label + ' tonight">' + ic('plus') + '</button>';
    return '<button class="add' + (s.ready === 'prep' ? ' outline' : '') + '" data-act="add" data-arg="' + s.id + '" aria-label="Add ' + label + (s.ready === 'prep' ? ', needs about 2 minutes to get ready' : '') + '">' + ic('plus') + '</button>';
  }
  function tile(s, dup) {
    return '<div class="tile' + (dup ? ' dup' : '') + '"><button class="open" data-go="sheet/' + s.id + '">' + art(s) + '<b>' + esc(s.t) + '</b><span class="ar">' + esc(s.a) + '</span>' + (s.ready !== 'ready' ? '<span class="tags">' + tagsFor(s, 1) + '</span>' : '') + '</button>' + addBtn(s) + '</div>';
  }
  function hl(text, q) {
    if (!q) return esc(text);
    var i = text.toLowerCase().indexOf(q.toLowerCase());
    if (i < 0) return esc(text);
    return esc(text.slice(0, i)) + '<mark>' + esc(text.slice(i, i + q.length)) + '</mark>' + esc(text.slice(i + q.length));
  }
  function row(s, q) {
    return '<div class="srow' + (s.ready === 'cant' ? ' cant' : '') + '"><button class="open" data-go="sheet/' + s.id + '">' + art(s) + '<span class="tx"><b>' + hl(s.t, q) + '</b><span class="ar">' + hl(s.a, q) + '<span class="yr"> · ' + s.y + '</span></span><span class="tags">' + tagsFor(s) + '</span></span></button>' + addBtn(s) + '</div>';
  }
  function stepper(id, k) {
    return '<div class="stepper"><button data-act="key" data-arg="' + id + '|-1" aria-label="Key down"' + (k <= -4 ? ' disabled' : '') + '>' + ic('minus') + '</button><div class="v" aria-live="polite">Key<b class="num">' + keyLabel(k) + '</b><span>' + KEYNAME[k] + '</span></div><button data-act="key" data-arg="' + id + '|1" aria-label="Key up"' + (k >= 4 ? ' disabled' : '') + '>' + ic('plus') + '</button></div>';
  }
  function guideSeg(id, g) {
    return '<div class="seg" role="group" aria-label="Guide voice">' + ['off', 'low', 'full'].map(function (v) {
      return '<button data-act="guide" data-arg="' + id + '|' + v + '" aria-pressed="' + (g === v) + '">' + (g === v ? ic('check') : '') + v.charAt(0).toUpperCase() + v.slice(1) + '</button>';
    }).join('') + '</div>';
  }
  function qrow(e, place, o) {
    o = o || {}; var s = S[o.song || songOf(e)]; if (!s) return '';
    var mine = isMine(e);
    return '<div class="qi' + (o.now ? ' now' : '') + (mine ? ' mine' : '') + '"' + (o.now ? '' : ' data-who="' + (e.mine ? D.me : e.who) + '"') + '>' +

      '<span class="pl">' + (o.now ? ic('mic') + '<span class="vh">Now singing</span>' : place) + '</span>' +
      '<div class="tx"><b>' + esc(s.t) + '</b>' + who(e) + (o.sub ? '<span class="small muted">' + o.sub + '</span>' : '') + '</div>' +
      (mine ? '<span class="you">YOU</span>' : '') + '</div>';
  }

  /* ------------------------------------------------------------ Now bar (variant C: floating pill + tab bar, prototypes/explore/nowbar) */
  // Owner picked C, 2026-12-02. Collapsed: a rounded mini-player (who's singing, your status, Cheer) with a grab handle,
  // floating above a standard tab bar (Discover, Playlists, You). Both hide while the on-screen keyboard is up.
  // Room controls, the line and host extras live one swipe away in the drawer (OV.now).
  var strip = function (h) { return h.replace(/<[^>]+>/g, ''); };
  // Where a tap on the pill opens the drawer: at The line when you're in line, otherwise at Now; the host always at Now
  var drawerAt = function () { return isHost() ? 'now' : myIndex() >= 0 ? 'line' : 'now'; }; // the host lands on Now, with Pause and Skip in view (2 taps)
  // What earns the handle dot (answer 2): a setup fix, a control newly locked by the host, you moving up 2+ places, a duet invite
  function dotReason() {
    if (st.myTurn) return null; // R4A-21: no dots during your own turn; they show once it ends
    var wc = warnCount(), inv = st.queue.find(function (x) { return x.pending; }), r = [];
    if (wc && st.role !== 'other') r.push(['setup:' + wc, wc + ' setup check' + (wc === 1 ? '' : 's') + ' to fix']);
    if (st.role === 'other' && lockN()) r.push(['lock:' + st.hostId + ':' + (st.lockAll ? 'all' : Object.keys(st.locks).filter(function (k) { return st.locks[k]; }).sort().join()), hostName() + ' locked ' + (st.lockAll ? 'every room control' : lockN() + ' room control' + (lockN() === 1 ? '' : 's'))]);
    if (st.jump != null) r.push(['up:' + st.jump, 'You moved up to ' + ordT(st.jump + 1)]);
    if (inv) r.push(['inv:' + inv.id, person(inv.who).name + ' asked you to sing']);
    return r.filter(function (x) { return !st.dotSeen[x[0]]; })[0] || null;
  }
  // The one-time hint (answer 4): once per phone; once more only if the drawer still hasn't been opened after 3 songs
  var HINTK = 'enc-nowbar-hint', HINTON = { discover: 1, browse: 1, search: 1, crates: 1 };
  function hintMem() { try { return JSON.parse(localStorage.getItem(HINTK)) || {}; } catch (e) { return {}; } }
  function hintSave(m) { try { localStorage.setItem(HINTK, JSON.stringify(m)); } catch (e) { /* private mode: the hint just shows again */ } }
  function hintCheck() {
    // R4A-06: the hint waits for the first Add, when "the line" means something, and only on Discover's places
    if (!st.picks.length && myIndex() < 0 || !HINTON[st.screen]) return;
    var m = hintMem(); if (m.opened || st.hintOn) return;
    if (!m.shown || (m.songs >= 3 && !m.again)) {
      if (m.shown) m.again = 1; m.shown = 1; m.songs = 0; hintSave(m);
      st.hintOn = true; st.peek = !RM();
      clearTimeout(hintCheck.t); hintCheck.t = setTimeout(function () { st.hintOn = false; render(); }, 8000);
    }
  }
  function hintSong() { var m = hintMem(); if (m.shown && !m.opened) { m.songs = (m.songs || 0) + 1; hintSave(m); } }
  function nowbar(o) {
    o = o || {};
    var n = st.now, idx = myIndex(), playing = n && !n.mine, pre = !st.started, wc = warnCount(), big = bigText();
    // dot: you moved up 2+ places at once (not the steady one-a-song move)
    if (st.lastIdx != null && st.lastIdx >= 0 && idx >= 0 && st.lastIdx - idx >= 2) st.jump = idx;
    if (idx < 0) st.jump = null;
    st.lastIdx = idx;
    var l1, av, cls = '', next = idx === 0 && !pre && playing;
    // F12: before the party starts nothing is playing, and the controls wait for setup
    if (pre) { l1 = 'Party not started'; av = '<span class="av" aria-hidden="true">' + ic('host') + '</span>'; cls = ' off'; playing = false; next = false; }
    else if (!n) { l1 = "Nobody's singing"; av = '<span class="av" aria-hidden="true">' + ic('mic') + '</span>'; cls = ' off'; }
    else {
      var p = person(n.mine ? 'me' : n.who);
      l1 = esc(n.mine ? 'You' : p.name) + (n.with ? ' + ' + esc(n.with === 'me' ? 'you' : person(n.with).name) : '') + ' · ' + esc(S[n.song].t);
      av = '<span class="av" style="--c:' + col(p.slot) + '" aria-hidden="true">' + esc(p.name.charAt(0)) + '</span>';
    }
    var l2;
    if (pre) l2 = wc ? '<b>Setup: ' + wc + ' to fix</b>' : '<b>Ready to start</b>';
    else if (n && n.mine) l2 = 'You\'re singing · <span class="num">' + mmss(n.left) + '</span> left';
    else if (idx === 0) l2 = "<b>You're next</b>" + (st.ready ? ' · ready' : n ? ' · after this song' : '');
    else if (idx > 0) l2 = "<b>You're " + ordT(idx + 1) + '</b> · ' + etaMin(idx) + ' min';
    else if (st.picks.length) l2 = 'Out of the line · songs kept';
    else l2 = n ? 'Not in line' : '<b>Be first:</b> add a song';
    // "You're next": the one time the bar gets loud (pink edge, the name in the sign face, a real button)
    if (next) { cls += ' next'; l1 = "You're next"; l2 = 'After ' + esc(person(n.who).name) + '\'s song' + (st.ready ? ' · ready' : ''); }
    if (n && st.paused && !pre) l1 += ' · <b>Paused</b>';
    // R4C-07: one phrase, "Reconnecting…"; the place is kept only once you're in the line
    if (st.conn === 'offline') { l2 = '<b>Reconnecting…</b>' + (idx >= 0 ? ' · you\'re still ' + ordT(idx + 1) : ''); cls += ' offline'; av = '<span class="av" aria-hidden="true">' + ic('wifi') + '</span>'; }
    else if (st.conn === 'back') l2 = '<b>Connected</b> · ' + l2;
    else if (st.tvDown && !next && !(n && n.mine)) l2 = '<b>The TV is reconnecting</b> · the line still works'; // R4C-17
    var at = drawerAt(), dot = dotReason(), act = '';
    if (next && st.screen !== 'waiting') act = '<button class="btn btn-primary ready" data-go="next" data-nodrag>' + ic('mic') + '<span>Get ready</span></button>';
    // Clap: one tap sends it (DRAWER-V2: no long-press; the other reactions are in the drawer). At 130% text it's a 48 px icon (answer 1) so the bar stays one row.
    else if (playing) act = '<button class="btn btn-ghost cheerq' + (st.cool ? ' cool' : '') + (big ? ' icon' : '') + '" data-act="cheer" data-arg="bar" data-nodrag aria-label="' + (st.cool ? 'Nice! Clap again in a moment' : 'Clap for ' + esc(person(n.who).name)) + '">' + ic('clap') + (big ? '' : '<span>' + (st.cool ? 'Nice!' : 'Clap') + '</span>') + '</button>';
    var handle = '<button class="nbh" data-act="drawer" data-arg="' + at + '" aria-expanded="false" aria-label="Pull up: now playing, the line and the room' + (dot ? '. New: ' + esc(dot[1]) : '') + '"><span class="grab" aria-hidden="true"></span>' + (dot ? '<span class="dot" aria-hidden="true"></span>' : '') + '</button>';
    // G-19: the tab bar under the pill is the navigation, one tap away. While you sing the tabs hide (flow 06).
    // WIDE.md: on a wide screen the tab bar becomes a left rail with the party's name on top; the pill becomes a docked strip
    // with its own button for the side panel (the drawer). Both extras are hidden below the wide breakpoint.
    act += '<button class="btn btn-quiet nbside" data-act="drawer" data-arg="' + at + '" aria-controls="panel" aria-expanded="' + !!(st.side && isWide()) + '" data-nodrag>' + ic('queue') + '<span>Line and controls</span></button>';
    var here = place(), nav = o.notabs ? '' : '<nav class="nbnav" aria-label="Places" data-nodrag><p class="nbbrand"><b>Encore</b><span class="small muted">' + esc(D.party) + '</span></p>' + [['disc', 'discover', 'browse', 'Discover'], ['pl', 'playlists', 'heart', 'Playlists'], ['you', 'you', 'user', 'You']].map(function (x) {
      return '<a href="#' + x[1] + '" data-go="' + x[1] + '"' + (here === x[0] ? ' aria-current="page"' : '') + '>' + ic(x[2]) + '<span>' + x[3] + '</span></a>';
    }).join('') + '</nav>';
    // a thin progress line along the pill's bottom edge
    var prog = n && !pre ? '<span class="nbprog" aria-hidden="true"><i style="--p:' + Math.max(0, Math.min(1, 1 - n.left / secs(S[n.song].len))).toFixed(3) + '"></i></span>' : '';
    // WIDE.md (R2-06): the docked strip's middle zone: the party's name (icon rail only), who's next and time left. Hidden on phones and tablets.
    var nx = !pre && st.queue[0], mid = '<span class="nbmid"><span class="nbparty">' + esc(D.party) + '</span>' + (nx && !next ? '<span>Next: <b>' + esc(nx.mine ? 'You' : person(nx.who).name) + '</b></span>' : '') + (n && !pre ? '<span class="num">' + mmss(n.left) + ' left</span>' : '') + '</span>';
    // R4A-06: the hint takes its own row above the pill (it pushes the page up, never covers it) and says what a pull opens
    var tight = bigText() || innerWidth <= 360, hintIn = st.hintOn && !o.notabs && tight && !next && st.conn === 'online';
    if (hintIn) l2 = '<span class="vh">' + l2 + '. </span>' + ic('up') + ' Pull up for ' + (at === 'line' ? 'the line' : 'what\'s playing');
    var hint = st.hintOn && !o.notabs && !tight ? '<button class="nbhint" data-act="drawer" data-arg="' + at + '" data-nodrag>' + ic('up') + (at === 'line' ? 'Pull up for the line' : 'Pull up for what\'s playing') + '</button>' : '';
    // Variant C: the pill floats above the tab bar. The tab bar is its own row and never drags.
    return '<div class="nb' + (nav ? '' : ' solo') + (hint ? ' hinted' : '') + '"><div class="nbpill">' + hint + '<div class="nowbar' + cls + (playing ? ' playing' : '') + (st.peek ? ' peek' : '') + '" data-drag>' + handle + '<div class="nbrow">' +
      '<button class="open" data-act="drawer" data-arg="' + at + '" aria-label="Pull up. ' + esc(strip(l1)) + '. ' + esc(strip(l2)) + '">' + av +
      '<span class="tx"><span class="l1">' + l1 + '</span><span class="l2' + (hintIn ? ' hintl' : '') + '">' + l2 + '</span></span></button>' + mid + act + '</div>' + prog + '</div></div>' + nav + '</div>';
  }
  var YOUPAGES = { you: 1, name: 1, account: 1, nights: 1, night: 1, phone: 1, help: 1, control: 1, setup: 1, checklist: 1, behind: 1, turns: 1, 'host-crates': 1, 'crate-edit': 1, locked: 1 };
  function place() { var b = st.screen; if (b === 'playlists' || b === 'playlist') return 'pl'; if (YOUPAGES[b]) return 'you'; return 'disc'; }
  // A box warning you hid on this phone stops counting on this phone only (owner decision 1)
  function warnCount() { return st.checks.filter(function (c) { return (c.state === 'not' || c.state === 'you') && !st.hidden[c.id]; }).length; }

  /* ------------------------------------------------------------ screens */
  var SCR = {};
  SCR['join-scan'] = function () {
    return '<div class="cam">' +
      '<button class="banner" data-act="openLink">' + '<span class="ap">' + ic('mic') + '</span><span><b>Join ' + esc(D.party) + '</b><small>encore.local · Open in Encore</small></span></button>' +
      '<div class="finder" aria-hidden="true"><div class="tvq">' + ic('qr') + '</div><i class="scanl"></i></div>' +
      '<div style="display:grid;gap:var(--enc-space-sm)"><p class="camcap">Camera · point it at the code on the TV</p>' +
      '<button class="btn btn-primary btn-block" data-act="openLink">' + ic('qr') + 'Open the party link</button>' +
      '<button class="btn btn-quiet btn-block" data-go="join-code">No camera? Type the room code</button></div></div>';
  };
  SCR['join-code'] = function () {
    return '<div class="bd"><div class="top"><button class="ibtn" data-go="join-scan" aria-label="Back">' + ic('back') + '</button><h2>Room code</h2></div>' +
      '<p class="muted">It\'s on the TV, next to the QR: 4 letters, then 2 numbers.</p>' +
      // R4A-15: the placeholder is a dim hint in the body size, never a code that looks typed. R4C-21: an old code says it expired.
      '<div class="field"><label for="code">Room code</label><input class="inp code" id="code" maxlength="7" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="4 letters, 2 numbers"' + (st.codeErr ? ' aria-invalid="true" aria-describedby="codeErr"' : '') + '>' +
      (st.codeErr === 'expired' ? '<div class="errplate" id="codeErr" role="alert">' + ic('clock') + '<span><b>That code has changed</b>Each party gets a new code. Scan the TV again, or type the code it shows now.</span></div>'
        : st.codeErr ? '<div class="errplate" id="codeErr" role="alert">' + ic('alert') + '<span><b>No party with that code</b>Check the code on the TV and try again.</span></div>' : '<span class="help">Prototype: tonight\'s code is ' + D.roomCodeShown + '. Last party\'s ' + D.oldCodes[0].slice(0, 4) + ' ' + D.oldCodes[0].slice(4) + ' has expired.</span>') + '</div>' +
      '<div class="go"><button class="btn btn-primary btn-block" data-act="code" disabled>' + ic('check') + 'Find the party</button><p class="reason" id="codeHint">Type the whole code</p></div></div>';
  };
  SCR['join-name'] = function (fresh) {
    // F28: joining is one screen. The colour is picked for you (one nobody has); "Change colour" is optional.
    return '<div class="bd">' + connBanner() +
      '<div><p class="muted">You\'re joining</p><h1><span class="neon hum' + (fresh ? ' f-on' : '') + '" data-t="' + esc(D.party) + '">' + esc(D.party) + '</span></h1>' +
      '<p class="live"><i aria-hidden="true"></i>' + othersN() + ' people here' + (st.now && !st.now.mine ? ' · ' + esc(person(st.now.who).name) + ' is singing' : '') + '</p></div>' +
      '<div class="field"><label for="nm">Your name</label><input class="inp" id="nm" maxlength="16" autocomplete="nickname" placeholder="Your name" value="' + esc(st.me.name) + '" aria-describedby="nmHelp">' +
      '<span class="help" id="nmHelp">Shows on the TV when you sing. Up to 16 letters.</span></div>' +
      '<div id="nameAux">' + nameAux() + '</div><div class="go stick" id="nameGo">' + nameGo() + '</div></div>';
  };
  // R4A-03: I'm in is pinned to the bottom of the screen (above the keyboard), so it's always in reach
  function nameGo() {
    var n = st.me.name.trim(), clash = Object.keys(P).some(function (k) { return P[k].name.toLowerCase() === n.toLowerCase(); }), ok = n && (!clash || st.clashOk);
    return '<button class="btn btn-primary btn-block" data-act="nameNext"' + (ok ? '' : ' disabled') + '>' + (st.editing ? 'Save name' : ic('mic') + 'I\'m in') + '</button>' +
      (n ? '' : '<p class="reason">Type a name to carry on.</p>');
  }
  function nameAux() {
    var n = st.me.name.trim(), clash = null;
    Object.keys(P).forEach(function (k) { if (P[k].name.toLowerCase() === n.toLowerCase()) clash = P[k]; });
    var out = '';
    if (clash && !st.clashOk) out += '<div class="clash" role="status"><b>Is that you, ' + esc(clash.name) + '?</b><span class="small">Someone called ' + esc(clash.name) + ' is already here tonight.</span><div class="twin"><button class="btn btn-ghost mini" data-act="clashMe" data-arg="' + clash.id + '">That\'s me</button><button class="btn btn-quiet mini" data-act="clashOther">I\'m someone else</button></div></div>';
    // R4A-24: before a name is typed the preview chip has an empty initial in your colour, not "Y · You"
    var pv = n ? chip('me', { lg: true, you: false }) : '<span class="singer lg blank" style="--c:' + col(st.me.slot) + '"><i aria-hidden="true"></i><span>Your name</span></span>';
    if (!st.editing) out += '<div class="preview">' + pv + '<p>How the TV and the line show you. <button class="lnk" data-go="join-colour">Change colour</button></p></div>';
    return out;
  }
  SCR['join-colour'] = function () {
    var n = st.me.name || 'You', ini = esc(n.charAt(0).toUpperCase()), taken = {};
    Object.keys(P).forEach(function (k) { taken[P[k].slot] = P[k].name; });
    var slots = D.colourNames.map(function (c, i) {
      var s = i + 1, on = st.me.slot === s;
      return '<button data-act="slot" data-arg="' + s + '" aria-pressed="' + on + '" aria-label="' + c + (taken[s] ? ', ' + taken[s] + ' has it too' : '') + '" style="--c:' + col(s) + '"><span class="sw">' + ini + (on ? '<span class="tick">' + ic('check') + '</span>' : '') + '</span><span class="nm">' + c + '</span>' + (taken[s] ? '<span class="nm hasit">' + esc(taken[s]) + '</span>' : '') + '</button>';
    }).join('');
    return '<div class="bd">' + (st.editing ? '<div class="top"><button class="ibtn" data-go="discover" aria-label="Back">' + ic('back') + '</button><h2>Your colour</h2></div>' : '<div class="top"><button class="ibtn" data-go="join-name" aria-label="Back">' + ic('back') + '</button><h2>Change colour, ' + esc(n) + '</h2></div>') +
      '<p class="muted">We picked one nobody has. Your name always shows with it, so sharing a colour is fine.</p>' +
      '<div class="slots" role="group" aria-label="Your colour">' + slots + '</div>' +
      '<div class="preview">' + chip('me', { lg: true, you: false }) + '<p>This is how the TV and the line show you.</p></div>' +
      '<div class="go stick">' + (st.editing ? '<button class="btn btn-primary btn-block" data-act="saveColour">' + ic('check') + 'Save colour</button>' : '<button class="btn btn-primary btn-block" data-act="join">' + ic('mic') + 'I\'m in</button>') + '</div></div>';
  };

  var ALL = function () { return Object.keys(S).map(function (k) { return S[k]; }).filter(function (s) { return !s.online && s.id !== 'valerie-zutons'; }); };
  var CRATE_FIRST = { warmup: 'warmup', peak: 'belters', late: 'lastcall' }; // the phase decides which crate leads
  var crateBy = P.alex; // Alex made tonight's crates (anyone can edit them now)
  // A featured crate (H-10) leads; otherwise the phase picks the lead crate. Hidden crates never reach guests.
  function crates() { var f = st.featured || CRATE_FIRST[st.phase]; return st.crates.filter(function (c) { return !c.hidden; }).sort(function (a, b) { return (b.id === f) - (a.id === f); }); }
  var readyCount = function (c) { return c.songs.filter(function (k) { return S[k] && S[k].ready !== 'cant'; }).length; };
  var hostTag = function (c) { return '<span class="tag hosttag">' + ic(c && st.featured === c.id ? 'star' : 'host') + 'Picked by ' + esc(crateBy.name) + '</span>'; };
  // Discover's crate tiles: the same tile as All crates (G-09)
  function crateTile(c, i) { return '<button class="btile" style="--c:' + TILEC[i % 4] + '" data-go="browse/crate-' + c.id + '">' + ic(st.featured === c.id ? 'star' : 'host') + '<b>' + esc(c.name) + '</b><small>' + readyCount(c) + ' ready</small></button>'; }

  var pl = function (id) { return st.playlists.find(function (x) { return x.id === id; }); };
  function historyList(kind) {
    if (kind === 'room') return ALL().filter(function (s) { return s.sung; }).sort(function (a, b) { return b.sung - a.sung; });
    if (kind === 'last') return D.lastTime.map(function (k) { return S[k]; });
    return st.sungTonight.map(function (k) { return S[k]; });
  }
  // G-05 (F3, F4): songs first. Surprise me and the lead crate's songs sit right under the heading, then the room's
  // favourites, then one row of crate tiles, then your own lists. No instruction box: the first Add's toast teaches it.
  SCR.discover = function () {
    shelf.seen = {}; // R2-11: on a wide screen a song shows once per page
    var out = '<div class="pin"><button class="door" data-go="search">' + ic('search') + '<span>Search</span></button>' +
      '<button class="singer" data-go="me" aria-label="You: ' + esc(st.me.name) + '. Change your name or colour" style="--c:' + col(st.me.slot) + '"><i aria-hidden="true">' + esc((st.me.name || 'Y').charAt(0)) + '</i><span>' + esc(st.me.name || 'You') + '</span></button></div>' +
      '<div class="bd" data-scroll="disc">' +
      // R4A-03: one heading row with Surprise me in it, so the first shelf's songs (and their +) are above the fold at 320 px and 130%
      '<div class="top"><h2 class="big">What\'ll you sing<span class="hname">, ' + esc(st.me.name || 'friend') + '</span>?</h2><button class="btn btn-quiet mini surp" data-go="surprise" aria-label="No idea? Surprise me">' + ic('star') + '<span>Surprise me</span></button></div>' +
      '<div class="chiprow dhd" style="margin-top:calc(var(--enc-space-md) * -1)"><span class="plate">' + esc(D.phaseShelf[st.phase].sign) + '</span><span class="live"><i aria-hidden="true"></i><span data-here>' + hereN() + '</span> here · ' + (st.now ? esc(st.now.mine ? 'you\'re' : person(st.now.who).name + (st.now.with ? ' and ' + person(st.now.with).name + ' are' : ' is')) + ' singing' : 'next song soon') + '</span></div>';
    if (st.turnSwap && st.myTurn) out += '<div class="warnplate" role="status">' + ic('restart') + '<span style="flex:1"><b>Your turn is waiting.</b> Pick a ready song to sing instead. You keep your spot.</span><button class="lnk" data-act="turnSwapCancel">Cancel</button></div>';
    if (st.swap) { var sw = st.picks.find(function (p) { return p.id === st.swap; }); if (sw) out += '<div class="warnplate" role="status">' + ic('restart') + '<span style="flex:1">Swapping <b>' + esc(S[sw.song].t) + '</b>. Add a song to put in its place.</span><button class="lnk" data-act="swapCancel">Cancel</button></div>'; }
    out += connBanner() + lastCallPlate();
    // S-04: grey blocks the shape of what's coming, never a blank screen. R4C-22: after 5 s it says it's slow.
    if (st.discState === 'loading' || st.loadAll) return out + slowLine('Loading song ideas') + [1, 2, 3].map(function () { return '<section class="grp" aria-hidden="true"><div class="lbl"><span class="sk sk-h"></span></div><div class="rail">' + [1, 2, 3].map(function () { return '<div class="tile"><span class="sk sk-art"></span><span class="sk sk-t"></span><span class="sk sk-s"></span></div>'; }).join('') + '</div></section>'; }).join('') + '</div>' + nowbar();
    // (Surprise me moved into the heading row)
    // 1 The lead crate (featured by the host, or the one for this phase): its songs, straight away
    var shown = crates().filter(function (c) { return readyCount(c) >= 3; }), lead = shown[0], more = shown.slice(1);
    if (lead) out += shelf(lead.name, lead.songs.map(function (k) { return S[k]; }), 'browse/crate-' + lead.id, hostTag(lead), lead);
    if (st.discState === 'error') return out + '<div class="errline" role="status">' + ic('alert') + '<span>Some ideas didn\'t load.</span><button class="btn btn-quiet mini" data-go="discover">Try again</button></div><p class="small muted">Search and the host\'s crates still work.</p></div>' + nowbar();
    // 2 History: the room's favourites, then tonight
    out += shelf('The room loves', historyList('room').slice(0, 8), 'browse/room', '<span class="tag">' + ic('clap') + 'Most sung and cheered</span>');
    if (st.sungTonight.length >= 3) out += shelf('Sung tonight', historyList('tonight'), 'browse/tonight');
    // 3 The other crates: one row of tiles, one label for the group
    if (more.length) out += '<section class="grp"><div class="lbl"><h3>More crates from ' + esc(crateBy.name) + '</h3><span class="lbla"><a href="#crates" data-go="crates">See all</a>' + shMenuBtn('more', 'More crates') + '</span></div>' + shMenu('more', more) + '<div class="rail ctiles" data-scroll="rail-crates">' + more.map(crateTile).join('') + '</div></section>';
    // 4 Your own lists, then what you sang last time. A first-timer gets one quiet line at the bottom instead.
    if (st.playlists.length && !st.firstTimer) {
      out += '<section class="grp"><div class="lbl"><h3>Your playlists</h3><span class="lbla"><a href="#playlists" data-go="playlists">See all</a><button class="lnk" data-go="newlist">New playlist</button></span></div><div class="rail" data-scroll="rail-pl">' + st.playlists.map(plCard).join('') + '</div></section>';
      out += shelf('You sang last time', historyList('last'), 'browse/last');
    } else out += '<div class="hint">' + ic('heart') + '<span>Keep songs you love for next time: open a song and tap <b>Save to playlist</b>.</span></div>';
    shelf.seen = null;
    return out + '</div>' + nowbar();
  };
  // R4A-11: at last call the phone says so, in the TV's words, wherever you pick songs
  var songsLeft = function () { return st.queue.length + (st.now ? 1 : 0); };
  function lastCallPlate() { if (!st.lastCall) return ''; var n = songsLeft(); return '<p class="lastcall small" role="status">' + ic('moon') + '<span><b>Last call:</b> about ' + n + ' song' + (n === 1 ? '' : 's') + ' left<span class="lcx"> tonight</span></span></p>'; }
  // R4C-22: a wait that runs past 5 s says so, with the same words everywhere
  var SLOWMS = 5000;
  function slowLine(label) {
    if (!st.slowSince || st.slowFor !== st.screen + (st.arg || '')) { st.slowFor = st.screen + (st.arg || ''); st.slowSince = Date.now(); clearTimeout(slowLine.t); slowLine.t = setTimeout(function () { if (st.slowFor === st.screen + (st.arg || '')) render(); }, SLOWMS + 50); }
    var slow = Date.now() - st.slowSince >= SLOWMS;
    return '<p class="vh" role="status">' + label + '</p>' + (slow ? '<p class="slow" role="status">' + ic('clock') + '<span><b>Taking longer than usual.</b> The Wi-Fi may be slow. This keeps trying.</span></p>' : '');
  }
  // S-01: one connection banner, same place and words everywhere

  function connBanner() {
    // R4C-07: one phrase everywhere ("Reconnecting…") and one consequence for the context. "Your place is kept" only once you're in the line.
    if (st.conn === 'offline') return '<div class="warnplate conn" role="status">' + ic('wifi') + '<span style="flex:1"><b>Reconnecting…</b> ' + (st.joined && (myIndex() >= 0 || st.myTurn) ? 'Your place is kept. ' : '') + OFFWAIT + '</span><button class="btn btn-quiet mini" data-act="reconnect">Try again</button></div>';
    if (st.conn === 'back') return '<div class="okplate conn" role="status">' + ic('check') + '<span><b>Connected</b></span></div>';
    return '';
  }
  function plCard(l) {
    var arts = l.songs.slice(0, 3).map(function (k) { return art(S[k]); }).join('');
    return '<div class="plcard"><button class="open" data-go="playlist/' + l.id + '"><span class="stack">' + (arts || '<span class="art" aria-hidden="true"></span>') + '</span><b>' + esc(l.name) + '</b><span class="ar">' + l.songs.length + ' song' + (l.songs.length === 1 ? '' : 's') + '</span></button>' +
      '<div class="plact"><button class="btn btn-ghost mini" data-act="plQueue" data-arg="' + l.id + '"' + (l.songs.length ? '' : ' disabled') + '>' + ic('plus') + 'Add one from this</button><button class="btn btn-quiet mini" data-go="addall/' + l.id + '"' + (l.songs.length ? '' : ' disabled') + '>' + ic('queue') + 'Add all</button></div></div>';
  }
  function shelf(title, list, more, tag, crate) {
    if (!list.length) return '';
    var seen = shelf.seen || {};
    return '<section class="grp"><div class="lbl"><h3>' + esc(title) + '</h3><span class="lbla"><a href="#' + more + '" data-go="' + more + '">See all</a>' + (crate ? shMenuBtn(crate.id, title) : '') + '</span></div>' + (tag ? '<div class="shtag">' + tag + '</div>' : '') + (crate ? shMenu(crate.id, [crate]) : '') + '<div class="rail" data-scroll="rail-' + more + '">' + list.map(function (s) { var d = seen[s.id]; seen[s.id] = 1; return tile(s, d); }).join('') + '</div></section>';
  }
  // DRAWER-V2: Feature a crate left the drawer. Each crate shelf's ⋯ has "Show on every phone" (the same rules: 3 ready songs; a lock shows its lock).
  function shMenuBtn(id, title) { return '<button class="ibtn shm" data-act="shMenu" data-arg="' + id + '" aria-haspopup="menu" aria-expanded="' + (st.menu === 'sh:' + id) + '" aria-label="More for ' + esc(title) + '">' + ic('more') + '</button>'; }
  function shMenu(id, list) {
    if (st.menu !== 'sh:' + id) return '';
    return '<div class="menu shmenu" role="menu" aria-label="Crate options">' + list.map(function (c) {
      // R3-19: the item names the crate and says "feature", as the toast does
      var on = st.featured === c.id, nm = esc(c.name);
      if (locked('crates')) return '<button role="menuitem" data-go="locked/crates">' + ic('lock') + 'Feature ' + nm + ' on every phone</button>';
      if (on) return '<button role="menuitem" data-act="feature" data-arg="">' + ic('close') + 'Stop featuring ' + nm + '</button>';
      return '<button role="menuitem" data-act="feature" data-arg="' + c.id + '"' + (readyCount(c) < 3 ? ' disabled' : '') + '>' + ic('star') + 'Feature ' + nm + ' on every phone</button>';
    }).join('') + '</div>';
  }
  function browseList(arg) {
    var c = st.crates.find(function (x) { return 'crate-' + x.id === arg; });
    if (c) return { title: c.name, id: c.id, list: c.songs.map(function (k) { return S[k]; }), crate: true };
    if (arg === 'room') return { title: 'The room loves', list: historyList('room'), sub: 'Most sung and cheered here, tonight and on past nights' };
    if (arg === 'last') return { title: 'You sang last time', list: historyList('last') };
    if (arg === 'tonight') return { title: 'Sung tonight', list: historyList('tonight'), sub: 'Newest first' };
    return { title: 'Songs', list: [] };
  }
  function skelRows(n) { return slowLine('Loading') + '<div class="rows" aria-hidden="true">' + Array(n || 5).join('.').split('.').map(function () { return '<div class="srow"><span class="sk sk-row"></span><span class="tx" style="display:grid;gap:var(--enc-space-2xs)"><span class="sk sk-t"></span><span class="sk sk-s"></span></span></div>'; }).join('') + '</div>'; }
  SCR.browse = function () {
    var b = browseList(st.arg || 'crate-belters'), list = b.list;
    if (st.loadAll) return '<div class="bd"><div class="top"><button class="ibtn" data-act="back" aria-label="Back to Discover">' + ic('back') + '</button><h2 class="big">' + esc(b.title) + '</h2></div>' + skelRows() + '</div>' + nowbar();
    var ready = list.filter(function (s) { return s.ready === 'ready'; });
    var shown = st.filter === 'ready' ? ready : list;
    var out = '<div class="bd" data-scroll="browse-' + st.arg + '"><div class="top"><button class="ibtn" data-act="back" aria-label="Back to Discover">' + ic('back') + '</button><h2 class="big">' + esc(b.title) + '</h2><button class="ibtn" data-go="search" aria-label="Search">' + ic('search') + '</button></div>';
    if (b.crate) out += '<div class="chiprow" style="margin-top:calc(var(--enc-space-md) * -1)">' + chip('alex') + '<span class="small muted">made this crate for tonight</span>' + (!locked('crates') ? '<a class="lnk" href="#crate-edit/' + b.id + '" data-go="crate-edit/' + b.id + '">Edit crate</a>' : '') + '</div>';
    else if (b.sub) out += '<p class="small muted" style="margin-top:calc(var(--enc-space-md) * -1)">' + esc(b.sub) + '</p>';
    if (!list.length) {
      return out + '<div class="empty">' + ic('music').replace('<svg', '<svg class="big"') + '<h3>Nothing here yet</h3><p>Search also looks online, so try there.</p><button class="btn btn-primary" data-go="search">' + ic('search') + 'Search for a song</button><button class="btn btn-quiet" data-act="back">Back to Discover</button></div></div>' + nowbar();
    }
    out += '<div class="chips" role="group" aria-label="Show">' +
      '<button class="chip" data-act="filter" data-arg="all" aria-pressed="' + (st.filter === 'all') + '">' + (st.filter === 'all' ? ic('check') : '') + 'All <span class="num">' + list.length + '</span></button>' +
      '<button class="chip" data-act="filter" data-arg="ready" aria-pressed="' + (st.filter === 'ready') + '">' + (st.filter === 'ready' ? ic('check') : '') + 'Ready now <span class="num">' + ready.length + '</span></button></div>';
    out += shown.length ? '<div class="rows">' + shown.map(function (s) { return row(s); }).join('') + '</div>' : '<div class="empty"><h3>None of these are ready now</h3><p>Songs that need prep take about 2 minutes. Show them all to pick one anyway.</p><button class="btn btn-ghost" data-act="filter" data-arg="all">Show all</button></div>';
    return out + '</div>' + nowbar();
  };
  SCR.playlist = function () {
    var l = pl(st.arg);
    if (!l) return '<div class="bd"><div class="top"><button class="ibtn" data-act="back" aria-label="Back to Discover">' + ic('back') + '</button><h2>Playlist</h2></div><div class="empty"><h3>That playlist is gone</h3><p>It may have been deleted.</p><button class="btn btn-ghost" data-act="back">Back to Discover</button></div></div>' + nowbar();
    var cant = l.songs.filter(function (k) { return S[k].ready === 'cant'; }).length;
    var out = '<div class="bd" data-scroll="pl-' + l.id + '"><div class="top"><button class="ibtn" data-act="back" aria-label="Back to Discover">' + ic('back') + '</button><h2 class="big">' + esc(l.name) + '</h2></div>' +
      '<p class="small muted" style="margin-top:calc(var(--enc-space-md) * -1)">' + l.songs.length + ' song' + (l.songs.length === 1 ? '' : 's') + ' · only you see this list</p>';
    if (!l.songs.length) {
      out += '<div class="empty"><h3>No songs yet</h3><p>Open any song and tap <b>Save to playlist</b>.</p><button class="btn btn-primary" data-go="search">' + ic('search') + 'Find a song</button></div>';
    } else {
      // R4A-17: the Add all detail (what can't be made) lives in its confirm only
      out += '<div class="stack-actions"><button class="btn btn-primary btn-block" data-go="addall/' + l.id + '">' + ic('queue') + 'Add all</button><p class="reason">They go in one per turn.</p></div>';
      // R4A-09: the same rows as the line (LINE-EDIT.md): ⋯ then a ≡ grip at the right edge, Space to pick up, swipe left to remove
      out += '<section class="grp"><div class="lbl"><h3>Songs</h3></div><div class="qlist pllist" data-sort="pl:' + l.id + '">' + l.songs.map(function (k, i) { return plRow(l, k, i); }).join('') + '</div></section>';
    }
    out += '<div class="twin"><button class="btn btn-quiet mini" data-go="newlist/rename:' + l.id + '">' + ic('settings') + 'Rename</button><button class="btn btn-quiet mini danger" data-go="confirm/delpl:' + l.id + '">' + ic('close') + 'Delete playlist</button></div>';
    return out + '</div>' + nowbar();
  };
  function plRow(l, k, i) {
    var s = S[k], key = l.id + ':' + k, n = l.songs.length, had = inPicks(k), cant = s.ready === 'cant';
    var menu = st.menu === key ? '<div class="menu" role="menu" aria-label="' + esc(s.t) + '">' +
      (had ? '<button role="menuitem" data-act="addDup" data-arg="' + k + '">' + ic('check') + 'In your songs · see the line</button>' : '<button role="menuitem" data-act="add" data-arg="' + k + '"' + (cant ? ' disabled' : '') + '>' + ic('plus') + (cant ? 'Can\'t add tonight' : 'Add to your songs') + '</button>') +
      '<button role="menuitem" data-act="plMove" data-arg="' + l.id + '|' + k + '|-1"' + (i === 0 ? ' disabled' : '') + '>' + ic('keyup') + 'Move up</button>' +
      '<button role="menuitem" data-act="plMove" data-arg="' + l.id + '|' + k + '|1"' + (i === n - 1 ? ' disabled' : '') + '>' + ic('keydown') + 'Move down</button>' +
      '<button role="menuitem" class="danger" data-act="plRemove" data-arg="' + l.id + '|' + k + '">' + ic('minus') + 'Remove from ' + esc(l.name) + '</button></div>' : '';
    var lab = esc(s.t + ', ' + s.a), tag = cant ? '<span class="tags">' + tagsFor(s, 1) + '</span>' : had ? '<span class="tags"><span class="tag ok">' + ic('check') + 'In your songs</span></span>' : '';
    return '<div class="qi lrow plr sortable' + (st.grab && st.grab.id === k ? ' drag' : '') + '" data-item="' + k + '" data-swipe="plRemove|' + l.id + '|' + k + '">' +
      '<button class="open" data-go="sheet/' + k + '">' + art(s) + '<span class="tx"><b>' + esc(s.t) + '</b><span class="ar">' + esc(s.a) + '</span>' + tag + '</span></button>' +
      '<div class="ctl"><button class="rmore" data-act="pmenu" data-arg="' + key + '" aria-haspopup="menu" aria-expanded="' + (st.menu === key) + '" aria-label="More for ' + lab + '">' + ic('more') + '</button>' + grip(k, lab) + '</div></div>' + menu;
  }

  SCR.search = function () {
    return '<div class="bd" data-scroll="search"><div class="top"><button class="ibtn" data-act="back" aria-label="Back to Discover">' + ic('back') + '</button>' +
      '<label class="sfield">' + ic('search') + '<input id="q" type="search" enterkeyhint="search" autocomplete="off" aria-label="Song or artist" placeholder="Song or artist" value="' + esc(st.q) + '"><button class="clr" data-act="clearQ" aria-label="Clear"' + (st.q ? '' : ' hidden') + '>' + ic('close') + '</button></label></div>' +
      '<div id="sres" style="display:grid;gap:var(--enc-space-lg)">' + searchResults() + '</div></div>' + nowbar();
  };
  var onlineTimer = null, onlineFor = null;
  function searchResults() {
    var q = st.q.trim();
    if (!q) {
      return '<section class="grp"><p class="grp-h">Your recent searches</p><div class="chips">' + D.recent.map(function (r) { return '<button class="chip" data-act="q" data-arg="' + esc(r) + '">' + ic('clock') + esc(r) + '</button>'; }).join('') + '</div></section>' +
        '<section class="grp"><p class="grp-h">People searched tonight</p><div class="chips">' + D.tonight.map(function (r) { return '<button class="chip" data-act="q" data-arg="' + esc(r) + '">' + esc(r) + '</button>'; }).join('') + '</div></section>' +
        '<p class="small muted">Or try a crate: <a href="#browse/crate-belters" data-go="browse/crate-belters">Belters</a> · <a href="#browse/crate-duets" data-go="browse/crate-duets">Duets</a> · <a href="#browse/crate-warmup" data-go="browse/crate-warmup">Warm-up</a></p>';
    }
    var ql = q.toLowerCase(), lib = Object.keys(S).map(function (k) { return S[k]; }).filter(function (s) { return !s.online && ((s.t + ' ' + s.a).toLowerCase().indexOf(ql) >= 0 || (ql === 'duets' && s.duet)); });
    var ready = lib.filter(function (s) { return s.ready !== 'cant'; }).sort(function (a, b) { return (a.ready === 'ready' ? 0 : 1) - (b.ready === 'ready' ? 0 : 1); });
    var cant = lib.filter(function (s) { return s.ready === 'cant'; });
    var onl = q.length >= 3 ? ONLINE.filter(function (o) { return (o[1] + ' ' + o[2]).toLowerCase().indexOf(ql) >= 0; }) : [];
    var off = st.conn === 'offline' && onl.length; if (off) onl = [];
    var loading = onlineFor !== ql && onl.length;
    if (loading) { clearTimeout(onlineTimer); onlineTimer = setTimeout(function () { onlineFor = ql; var r = $('#sres'); if (r) r.innerHTML = searchResults(); }, 700); }
    if (!ready.length && !cant.length && !onl.length && !off) {
      return '<div class="empty" role="status"><h3>No match for “' + esc(q) + '”</h3><p>Check the spelling, or try the artist\'s name instead. Or pick from one of tonight\'s crates.</p><div class="chips">' + st.crates.map(function (c) { return '<button class="chip" data-go="browse/crate-' + c.id + '">' + ic('host') + esc(c.name) + '</button>'; }).join('') + '</div></div>';
    }
    var out = '';
    if (ready.length) out += '<section class="grp"><p class="grp-h">Ready tonight <small>' + ready.length + ' found</small></p><div class="rows">' + ready.map(function (s) { return row(s, q); }).join('') + '</div></section>';
    if (onl.length) {
      out += '<section class="grp"><p class="grp-h">Not ready yet ' + (loading ? '<span class="spin sm" aria-hidden="true"></span><small>Looking…</small>' : '<small>about 2 min each</small>') + '</p>';
      if (!loading) out += '<div class="rows">' + onl.map(function (o) {
        if (!S[o[0]]) S[o[0]] = { id: o[0], t: o[1], a: o[2], y: o[3], len: o[4], moods: [], genre: 'Online', dec: '', duet: false, ready: 'prep', sung: 0, c: 'var(--enc-color-border-strong)', online: true };
        return row(S[o[0]], q);
      }).join('') + '</div>';
      out += '</section>';
    }
    if (off) out += '<section class="grp"><p class="grp-h">Not ready yet</p><div class="warnplate">' + ic('wifi') + '<span><b>Reconnecting…</b> Online search waits until you\'re back. Songs already here still show above.</span></div></section>';
    if (cant.length) out += '<section class="grp"><p class="grp-h">Can\'t make tonight <small>The box can\'t make these right now</small></p><div class="rows">' + cant.map(function (s) { return row(s, q); }).join('') + '</div></section>';
    return out + '<p class="small muted">Not it? Try the artist\'s name, or <a href="#discover" data-act="back">look through the crates</a>.</p>';
  }

  SCR.waiting = function (fresh) {
    var idx = myIndex(), e = st.queue[idx];
    var out = '<div class="bd" data-scroll="wait">' + connBanner();
    if (idx < 0) {
      out += '<div class="top"><button class="ibtn" data-act="back" aria-label="Back to Discover">' + ic('back') + '</button><h2>Your turn</h2></div>';
      out += st.picks.length ?
        '<div class="empty"><h3>You\'re out of the line</h3><p>Your songs are kept. Jump back in and you go to the end of the line.</p><button class="btn btn-primary" data-act="rejoin">' + ic('queue') + 'Get back in line</button></div>' :
        '<div class="empty"><h3>You\'re not in the line yet</h3><p>Add a song and you\'ll see your place here.</p><button class="btn btn-primary" data-act="back">' + ic('browse') + 'Find a song</button></div>';
      return out + '</div>' + nowbar();
    }
    var s = S[songOf(e)], pre = e.mine ? nextPick() : e;
    if (idx === 0) {
      var cur = st.now ? person(st.now.mine ? 'me' : st.now.who).name : null, mate = deckPartner(e), open = e.mine && pre && pre.open;
      // R4A-05, R4A-16: I'm ready lives in the card's footer at full width and stays pinned in view; the quiet actions are a text row
      out += '<div class="deck"><p class="muted">On deck</p><h1><span class="neon hum' + (fresh ? ' f-on' : '') + '" data-t="You\'re next" style="--glow:var(--enc-color-accent-primary)">You\'re next</span></h1>' +
        '<p class="muted">' + (cur ? 'After ' + esc(cur) + ' finishes ' + esc(S[st.now.song].t) + ' · about ' + etaMin(0) + ' min' : 'As soon as the TV is ready') + '</p>' +
        '<div class="songcard">' + art(s) + '<div><b>' + esc(s.t) + '</b><span>' + esc(s.a) + '</span></div></div>' +
        (mate ? '<div class="chiprow">' + chip('me', { you: false }) + '<span aria-hidden="true">+</span>' + chip(mate) + '<span class="small muted">sing it together</span></div>' : '') +
        // Flow 08: an open duet nobody claimed yet. Sing solo, or wait a turn for a partner.
        (open ? '<div class="warnplate" role="status">' + ic('duet') + '<span style="flex:1"><b>No partner yet.</b> Nobody has claimed your duet. Sing it solo, or wait a turn for someone to join.</span></div>' : '') +
        '<div class="ctls"><div><p class="ctlab">' + ic('keyup') + 'Key</p>' + stepper('deck', pre.key || 0) + '</div><div><p class="ctlab">' + ic('guide') + 'Guide voice</p>' + guideSeg('deck', pre.guide || 'low') + '</div></div>' +
        (st.ready ? '<p class="tag ok" style="justify-self:start;font-size:var(--enc-font-size-phone-small)">' + ic('check') + 'Ready. Waiting for ' + esc(cur || 'the TV') + '</p>' : '') +
        '<div class="go stick deckgo">' + (open ? '<button class="btn btn-primary btn-block" data-act="soloOpen">' + ic('mic') + 'Sing it solo</button>' : st.ready ? '<button class="btn btn-quiet btn-block" data-act="unready">I\'m not ready after all</button>' : '<button class="btn btn-primary btn-block" data-act="ready">' + ic('check') + 'I\'m ready</button>') +
        '<div class="textrow">' + (open ? '<button class="lnk" data-act="later">Wait a turn</button>' : '<button class="lnk" data-act="later">Let someone go first</button>') + '<button class="lnk" data-act="leave">Leave the line</button></div></div></div>';
      return out + '</div>' + nowbar();
    }
    out += '<div class="place"><p class="muted">Your song: <b style="color:var(--enc-color-text-primary)">' + esc(s.t) + '</b>' + (e.with ? ' with ' + esc(e.with === 'me' ? person(e.who).name : person(e.with).name) : '') + '</p>' +
      '<div class="n3"><span class="neon hum" data-t="' + ordT(idx + 1) + '" style="--glow:var(--enc-color-accent-add)">' + ord(idx + 1) + '</span></div>' +
      '<p class="lead">in line · about <span class="num">' + etaMin(idx) + '</span> min</p>' +
      '<p>We\'ll buzz you two songs before. The TV shows your name too, so you can put the phone down.</p></div>';
    out += '<section class="grp"><div class="lbl"><h3>Before you</h3><button class="lnk" data-go="line">See the whole line</button></div><div class="qlist">' +
      (st.now ? qrow(st.now.mine ? { mine: true, with: st.now.with } : st.now, '', { now: true, song: st.now.song }) : '') +
      st.queue.slice(0, idx).map(function (q, i) { return qrow(q, i + 1); }).join('') + '</div></section>';
    out += '<div class="go"><button class="btn btn-ghost btn-block" data-act="back">' + ic('browse') + 'Pick another song while you wait</button><button class="btn btn-quiet btn-block mini" data-act="later">Let someone go first</button></div>';
    return out + '</div>' + nowbar();
  };

  SCR.upnow = function (fresh) {
    var t = st.myTurn; if (!t) return SCR.discover();
    var s = S[t.song], ign = fresh && !t.ignited && !t.failed, mate = t.partner && !t.solo ? person(t.partner) : null;
    t.ignited = true;
    // R4A-07: a duet's headline names both singers. R4A-13: a failed song drops the celebration (no bloom, no "You're up").
    var head = t.failed ? 'Hold on, ' + st.me.name : 'You\'re up, ' + st.me.name + (mate ? ' and ' + mate.name : '') + '!';
    var out = (t.failed ? '' : '<span class="bloom" aria-hidden="true"></span>') + '<div class="bd">' + connBanner() +
      '<div class="chiprow">' + chip('me', { lg: true, you: false }) + (mate ? chip(t.partner) : '') + '</div>' +
      '<h1 class="sign"><span class="neon" data-t="' + esc(head) + '" style="--glow:var(--enc-color-accent-' + (t.failed ? 'late' : 'primary') + ')">' + esc(head) + '</span></h1>' +
      '<div class="songcard">' + art(s) + '<div><b>' + esc(s.t) + '</b><span>' + esc(s.a) + (mate ? ' · with ' + esc(mate.name) : '') + '</span></div></div>';
    if (t.failed) {
      // Owner decision 4 (one rule on every surface): keep the spot, pick another; the box's admin was told
      var other = nextPick() && t.pick ? S[nextPick().song] : null;
      out += '<div class="errplate" role="alert">' + ic('alert') + '<span><b>' + FAILTXT.split('. ')[0] + '.</b>' + FAILTXT.split('. ').slice(1).join('. ') + ' ' + esc(adminTold()) + '</span></div>' +
        '<div class="go stick">' + (other ? '<button class="btn btn-primary btn-block" data-act="singOther">' + ic('mic') + 'Sing ' + esc(other.t) + ' instead</button>' : '<button class="btn btn-primary btn-block" data-act="turnSwap">' + ic('browse') + 'Pick another song</button>') +
        '<button class="btn btn-quiet btn-block" data-act="retry">' + ic('restart') + 'Try this one again</button></div>';
      return { html: out + '</div>', go: ign };
    }
    // Flow 08: the partner isn't ready when the turn comes. Sing solo, or move the duet later. Nothing starts by itself.
    if (t.partnerMissing && mate) {
      out += '<div class="warnplate" role="alert">' + ic('clock') + '<span><b>' + esc(mate.name) + ' isn\'t ready.</b> Their phone hasn\'t answered. Sing it solo now, or move your duet later and keep it together.</span></div>' +
        '<div class="go stick"><button class="btn btn-primary btn-block" data-act="soloTurn">' + ic('mic') + 'Sing it solo</button><button class="btn btn-quiet btn-block" data-act="duetLater">Move us later</button></div>';
      return { html: out + '</div>', go: ign };
    }
    // F7: key and guide were set On deck; here they're just stated, so Start is the only thing to do.
    // R4C-05: offline, Start waits and the count stops; it starts again from 3 once the phone is back.
    var off = offline();
    out += '<p class="setnow">' + ic('keyup') + 'Key ' + keyLabel(t.key) + (t.key ? ' (' + KEYNAME[t.key] + ')' : ' (original)') + ' · guide ' + t.guide + '</p>' +
      '<div class="go stick rises">' + (off ? '<button class="btn btn-primary btn-block tall" disabled>' + ic('wifi') + 'Waiting for the connection…</button><p class="reason" aria-live="polite">Start comes back when the phone does.</p>'
        : '<button class="btn btn-primary btn-block tall" data-act="start">' + ic('mic') + 'Start</button><p class="reason" aria-live="polite">Starts by itself in <b class="num" id="cd">' + st.cd + '</b> seconds</p>') + '</div></div>';
    return { html: out, go: ign };
  };
  // Your duet partner On deck: your accepted invite, or the person who invited you
  function deckPartner(e) { if (!e) return null; if (e.mine) { var p = nextPick(); return p && p.with && p.invite === 'yes' ? p.with[0] : null; } return e.with === 'me' ? e.who : null; }
  // R4A-07: who sings each lyric line in a duet (party.js parts): the singer chip, or Both
  function partName(t, i) { var w = partOf(t, i); return w === 'both' ? 'Both' : w === D.me ? st.me.name : person(w).name; }
  function partOf(t, i) { var lead = t.pick ? D.me : t.partner, other = t.pick ? t.partner : D.me, ids = D.parts({ who: lead, with: other }); return ids[i % ids.length]; }
  function partLabel(t, i) {
    if (!t.partner || t.solo) return '';
    var w = partOf(t, i);
    return w === 'both' ? '<span class="singer part both"><span>Both</span></span>' : chip(w === D.me ? 'me' : w, { you: false });
  }


  // R4A-08, R4A-20: cheers are counted in people (party.js), and the names are the same words the TV uses
  function cheerNames(ids) {
    var n = ids.map(function (k) { return person(k).name; });
    return n.length <= 2 ? n.join(' and ') : n.slice(0, 2).join(', ') + ' and ' + (n.length - 2) + ' more';
  }
  var peopleN = function (n) { return n + (n === 1 ? ' person' : ' people'); };
  SCR.singing = function () {
    var L = st.last;
    if (L && !st.myTurn) {
      var nx = nextPick(), ni = myIndex(), k = L.cheerers.length;
      return '<div class="bd"><div class="place" style="padding-top:var(--enc-space-2xl)">' + chip('me', { lg: true, you: false }) +
        '<h1 style="margin-top:var(--enc-space-lg)"><span class="neon hum" data-t="' + (k ? 'Nice one, ' : 'Thanks for singing, ') + esc(st.me.name) + '" style="--glow:var(--enc-color-accent-cheer)">' + (k ? 'Nice one, ' : 'Thanks for singing, ') + esc(st.me.name) + '</span></h1>' +
        (k ? '<p class="lead"><span class="num">' + peopleN(k) + '</span> cheered ' + esc(S[L.song].t) + '</p><p>' + esc(cheerNames(L.cheerers.slice().reverse())) + '. The TV is showing the applause now.</p></div>' : '<p class="lead">' + esc(S[L.song].t) + (L.early ? ' ended early' : ' is done') + '</p><p>The next singer is starting.</p></div>') +
        (nx && ni >= 0 ? '<div class="songcard">' + art(S[nx.song]) + '<div><span>Your next song · you\'re ' + ordT(ni + 1) + '</span><b>' + esc(S[nx.song].t) + '</b></div></div>' : '') +
        '<div class="go"><button class="btn btn-primary btn-block" data-act="afterSong">' + ic('browse') + (nx ? 'Find another song' : 'Pick your next song') + '</button>' + (nx ? '<button class="btn btn-quiet btn-block" data-go="line">See the line</button>' : '') + '</div></div>';
    }
    var t = st.myTurn; if (!t) return SCR.discover();
    var s = S[t.song], len = secs(s.len), li = Math.floor(t.t / 6) % D.lyrics.length, duo = t.partner && !t.solo;
    // R4A-05: End song and Key and guide sit above the lyric card, so they're in view at 130% text and at 320 px.
    // R4A-07: in a duet each lyric line carries its singer (party.js parts). R4A-20: cheers are people, with the last names.
    return '<div class="bd">' + connBanner() +
      '<div class="top"><div class="chiprow" style="flex:1">' + chip('me', { you: false }) + (duo ? chip(t.partner) : '') + '</div><span class="tag ok">' + ic('mic') + 'You\'re singing</span></div>' +
      '<div class="songcard">' + art(s) + '<div><b>' + esc(s.t) + '</b><span>' + esc(s.a) + '</span></div></div>' +
      (t.askRestart ? '<div class="confirm" role="alertdialog" aria-label="Restart?"><b>Start ' + esc(s.t) + ' again from the top?</b><div class="twin"><button class="btn btn-ghost mini" data-act="restartYes">' + ic('restart') + 'Restart</button><button class="btn btn-quiet mini" data-act="restartNo">Keep going</button></div></div>' :
        '<div class="twin singctl"><button class="btn btn-quiet mini" data-go="confirm/endsong">' + ic('skip') + 'End song</button><button class="btn btn-quiet mini" data-go="sound/turn">' + ic('guide') + 'Key and guide</button><button class="btn btn-quiet mini" data-act="restart">' + ic('restart') + 'Restart</button></div>') +
      '<div class="lyr' + (st.set.biglyr ? ' big' : '') + (duo ? ' duo' : '') + '" aria-live="off"><span class="cap">' + ic('music') + 'On the TV now</span>' +
      (duo ? '<span class="partl" id="lyPart">' + partLabel(t, li) + '</span>' : '') + '<p class="cur" id="lyCur">' + esc(D.lyrics[li]) + '<span class="fill" aria-hidden="true" style="--f:' + ((t.t % 6) / 6 * 100).toFixed(0) + '%">' + esc(D.lyrics[li]) + '</span></p>' +
      '<p class="nxt" id="lyNxt">' + (duo ? '<span class="partn">' + esc(partName(t, li + 1)) + ': </span>' : '') + esc(D.lyrics[(li + 1) % D.lyrics.length]) + '</p></div>' +
      '<div class="prev"><div class="prog"><i id="sgProg" style="--p:' + (t.t / len).toFixed(3) + '"></i></div><div class="timeln"><span id="sgT">' + mmss(t.t) + '</span><span>' + s.len + '</span></div></div>' +
      '<p class="cheers" id="sgCh">' + cheerLine(t) + '</p>' +
      '<button class="btn btn-quiet btn-block mini" data-go="report/' + s.id + '">' + ic('alert') + 'Report a lyrics problem</button>' +
      '</div>' + nowbar({ notabs: true }); // while you sing: only the singer row, no places; the drawer still has Pause
  };
  function cheerLine(t) {
    var k = t.cheerers.length;
    return ic('clap') + '<span>' + (k ? '<b class="num">' + peopleN(k) + '</b> cheered' + ' · ' + esc(cheerNames(t.cheerers.slice(-2).reverse())) + ' just now' : 'Cheers show here as they come in') + '</span>';
  }


  /* ------------------------------------------------------------ overlays (sheets) */
  var OV = {};
  function sheetHTML(o) {
    return '<button class="scrim" data-act="close" aria-label="Close" tabindex="-1"></button><div class="sheet' + (o.size ? ' ' + o.size : '') + '" role="dialog" aria-modal="true" aria-label="' + esc(o.label) + '">' +
      '<button class="grabz" data-grab aria-label="Drag down to close">' + '<span class="grab" aria-hidden="true"></span></button>' +
      '<div class="sh">' + (o.lead || '') + '<div class="t"><h2>' + o.title + '</h2>' + (o.sub ? '<p class="sub">' + o.sub + '</p>' : '') + '</div><button class="ibtn" data-act="close" aria-label="Close">' + ic('close') + '</button></div>' +
      '<div class="sbody" data-scroll="sb-' + o.key + '">' + o.body + '</div>' + (o.foot ? '<div class="sfoot">' + o.foot + '</div>' : '') + '</div>';
  }
  OV.sheet = function (id) {
    var s = S[id]; if (!s) return '';
    if (!st.prev || st.prev.song !== id) { st.prev = { song: id, key: 0, guide: 'low', playing: false, t: 0 }; stopPreview(); }
    var p = st.prev, idx = myIndex(), pickI = st.picks.findIndex(function (x) { return x.song === id; });
    var saved = st.playlists.filter(function (l) { return l.songs.indexOf(id) >= 0; });
    // R4A-17: the playlist tag goes; the ✓ Saved button already says it
    var body = '<div class="tags">' + tagsFor(s, 3) + '</div>', when = '';
    if (s.ready === 'cant') {
      var home = st.crates.find(function (c) { return c.songs.indexOf(id) >= 0; }), pool = home ? home.songs.map(function (k) { return S[k]; }) : historyList('room');
      var alts = pool.filter(function (x) { return x.ready === 'ready' && x.id !== id; }).slice(0, 3);
      body += '<div class="errplate">' + ic('alert') + '<span><b>This one can\'t be made tonight</b>The box can\'t make it right now. Here are 3 ready songs from the same ' + (home ? 'crate' : 'shelf') + '.</span></div><div class="rows">' + alts.map(function (x) { return row(x); }).join('') + '</div>';
    } else {
      // F15: the place you'd get sits right by Add. The P2 preview player lives on its own stub (#later/preview).
      if (pickI >= 0) when = pickI === 0 && idx >= 0 ? 'Your next turn · ' + ordT(idx + 1) + ' · about ' + etaMin(idx) + ' min' : 'In your songs · a later round';
      else if (st.swap) when = 'Takes the place of ' + esc(S[st.picks.find(function (x) { return x.id === st.swap; }).song].t);
      // R4A-11: at last call the place line says how many songs are left, and whether this one would make it
      else if (st.lastCall) { var fits = idx < 0; when = 'Last call: about ' + songsLeft() + ' song' + (songsLeft() === 1 ? '' : 's') + ' left tonight' + (fits ? ' · you\'d be last' : ' · <b>might not make it tonight</b>'); }
      else when = idx >= 0 ? 'Goes in your songs, a later round' : 'You\'d be ' + ordT(st.queue.length + 1) + ' · about ' + etaMin(st.queue.length) + ' min';
      body += '<button class="btn btn-quiet mini rep" data-go="report/' + id + '">' + ic('alert') + 'Report a lyrics problem</button>';
    }
    var late = st.lastCall && pickI < 0 && !st.swap && idx >= 0;
    var foot, save = '<button class="btn ' + (late ? 'btn-primary' : 'btn-ghost') + ' mini" data-go="save/' + id + '"' + (saved.length ? ' aria-label="Saved to a playlist. Change"' : '') + '>' + ic(saved.length ? 'check' : 'heart') + (saved.length ? 'Saved' : 'Save to playlist') + '</button>';
    if (s.ready === 'cant') foot = '<button class="btn btn-primary btn-block" disabled>' + ic('plus') + 'Can\'t add tonight</button><p class="reason">The box can\'t make songs right now, and its admin knows. You can still save it for another night.</p><div class="twin">' + save + '</div>';
    else if (late) foot = '<p class="when" data-when>' + when + '</p><div class="twin lastc">' + save + '<button class="btn btn-ghost mini" data-act="add" data-arg="' + id + '" data-close="1">' + ic('plus') + 'Add anyway</button></div>';
    else if (pickI >= 0) foot = '<p class="when" data-when>' + when + '</p><button class="btn btn-ghost btn-block" data-go="now/songs">' + ic('queue') + 'See it in the line</button><div class="twin">' + save + '</div>';
    else foot = '<p class="when" data-when>' + when + '</p><button class="btn btn-primary btn-block" data-act="add" data-arg="' + id + '" data-close="1">' + ic(st.swap ? 'restart' : 'plus') + (st.swap ? 'Swap it in' : 'Add') + '</button>' +
      '<div class="twin">' + save + (st.swap ? '' : '<button class="btn btn-quiet mini" data-go="who/' + id + '">' + ic('duet') + 'Sing together</button>') + '</div>';
    return sheetHTML({ key: 'song', size: 'half', label: s.t + ', ' + s.a, lead: '<span class="songhd">' + art(s) + '</span>', title: esc(s.t), sub: esc(s.a) + ' · ' + s.y + ' · <span class="num">' + s.len + '</span>', body: body, foot: foot });
  };
  /* The Now drawer, v2 (DRAWER-V2.md, owner-approved mockup). Three parts, top to bottom:
     1 the song card: who and what, the reactions accordion (Clap, then › for the rest), progress, and a quieter playback row
       (Restart, Pause, Skip; a locked one shows its lock and opens C-24);
     2 The line, the primary part: Everyone · Mine (n); editing is always on (grip, swipe left, ⋯; LINE-EDIT.md);
     3 one quiet Room › row that opens the Room sheet (Room settings, host, End the night).
     arg = the part it opens at: now (and its old alias controls), line, or songs (The line on Mine). The same markup is the wide side panel. */
  var DSEC = { now: 1, controls: 1, line: 1, songs: 1 };
  // The reactions accordion remembers open or closed for the session
  var RXK = 'enc-drawer-rx';
  function rxOpen() { try { return sessionStorage.getItem(RXK) === '1'; } catch (e) { return !!st.rxOpen; } }
  function rxSet(on) { st.rxOpen = on; try { sessionStorage.setItem(RXK, on ? '1' : '0'); } catch (e) { /* private mode: st.rxOpen keeps it */ } }
  function dav(pid) { var p = person(pid); return p ? '<span class="dav" style="--c:' + col(p.slot) + '" aria-hidden="true">' + esc(p.name.charAt(0).toUpperCase()) + '</span>' : ''; }
  // The playback row: round buttons with the label underneath, quieter than the reactions
  function pbb(act, icon, label, o) {
    o = o || {};
    return '<button class="pbb' + (o.on ? ' on' : '') + (o.lk ? ' lk' : '') + '" ' + (o.go ? 'data-go="' + o.go + '"' : 'data-act="' + act + '"') + (o.dis ? ' disabled' : '') + (o.aria ? ' aria-label="' + esc(o.aria) + '"' : '') + '><span class="o">' + ic(icon) + '</span><span class="t">' + label + '</span></button>';
  }
  function pbLock(k, label) { return pbb(null, 'lock', label, { go: 'locked/' + k, lk: true, aria: label + ': locked by ' + hostName() + '. Ask ' + hostName() }); }
  function playRow(n, pre) {
    var off = offline(), dis = !n || pre || off, rs, pz, sk;
    rs = locked('pause') && !dis ? pbLock('pause', 'Restart') : pbb('hrestart', 'restart', 'Restart', { dis: dis });
    pz = locked('pause') && !dis ? pbLock('pause', 'Pause') : st.paused && !pre ? pbb('hpause', 'play', 'Resume', { on: true, dis: dis }) : pbb('hpause', 'pause', 'Pause', { dis: dis });
    // R3-02: on your own song it's End song, and it asks first ("End your song early?"), as the Singing screen does
    if (n && n.mine && !pre) sk = pbb(null, 'skip', 'End song', { go: 'confirm/endsong', dis: off, aria: 'End your song early' });
    else if (locked('skip') && !dis) sk = pbLock('skip', 'Skip');
    else if (st.set.skip === 'singer' && !isHost() && !dis && !n.mine) sk = pbb('skipRule', 'skip', 'Skip'); // Turns › Who can skip: Only the singer
    else sk = pbb('hskip', 'skip', 'Skip', { dis: dis });
    // R3-06: offline the room can't be changed, so the row waits, and says why
    return '<div class="pbrow" data-sec="controls" role="group" aria-label="Playback">' + rs + pz + sk + '</div>' + (off && n && !pre ? '<p class="pbnote">' + ic('wifi') + 'Reconnecting… ' + OFFWAIT + '</p>' : '');
  }
  function rxBtn(x, nm) { return '<button class="rx" data-act="react" data-arg="' + x[0] + '" data-rx="' + x[0] + '"' + (st.cool ? ' disabled' : '') + ' aria-label="' + esc(x[1]) + ' for ' + esc(nm) + '">' + ic(x[2]) + '<span>' + (st.cool && x[0] === 'clap' ? 'Nice!' : x[1]) + '</span></button>'; }
  // Mine: your songs keep their real places. The first goes in your turn now; each one after it goes a round later.
  // R3-14: only the first has a place number (it's the one on the line); later ones say which round they're in.
  function minePlaces() {
    var idx = myIndex(), L = Math.max(1, st.queue.length), round = 0, out = [];
    st.queue.forEach(function (e) { var s = songOf(e); if (s) round += secs(S[s].len); });
    var k = 0;
    st.picks.forEach(function (p) {
      if (p.status === 'failed' || idx < 0) { out.push({ p: p }); return; }
      out.push({ p: p, k: k, pos: idx + 1 + k * L, min: etaMin(idx) + Math.round(k * round / 60) }); k++;
    });
    return out;
  }
  /* LINE-EDIT.md: editing is always on. A row you may move has a grip at its right edge (only the grip drags; Space
     picks it up from the keyboard) and ⋯ before it. On touch, swiping the row left reveals Remove (data-swipe).
     R3-09: the grip is a ≡ handle, quieter than ⋯, so the two never read as one control. */
  function grip(id, t) { var g = st.grab && st.grab.id === id; return '<button class="grip handle" data-handle="' + id + '" aria-pressed="' + g + '" aria-label="Move ' + t + '. Press Space to pick it up, then the arrow keys">' + ic('grip') + '</button>'; }
  function lineRow(e, i) {
    var s = S[songOf(e)]; if (!s) return '';
    var mine = isMine(e), off = offline(), lk = locked('line'), sort = !lk && !off, can = mine || sort, key = 'q:' + e.id, open = st.menu === key, pid = e.mine ? 'me' : e.who;
    // R3-10: removing the person sits under a divider, in neutral text, apart from the song's own actions. Offline nobody can be told.
    var rmP = !mine && !off && !locked('people');
    var lab = esc(s.t) + ', ' + esc(names(e)), has = sort || can || rmP; // R3-07: a row with nothing left to do has no ⋯
    var menu = open && has ? '<div class="menu" role="menu" aria-label="' + lab + '">' +
      (lk && mine ? '<p class="mlk">' + ic('lock') + '<span>' + esc(hostName()) + ' locked the line. Your own song can still come out.</span></p>' : '') +
      (sort ? '<button role="menuitem" data-act="hplay" data-arg="' + e.id + '"' + (i === 0 ? ' disabled' : '') + '>' + ic('play') + 'Play next</button>' : '') +
      (can ? '<button role="menuitem" class="danger" data-act="hremove" data-arg="' + e.id + '">' + ic('minus') + 'Remove from the line</button>' : '') +
      (rmP ? '<hr class="msep"><button role="menuitem" data-go="confirm/rmperson:' + pid + '">' + ic('people') + 'Remove ' + esc(person(pid).name) + ' from the room…</button>' : '') + '</div>' : '';
    var ctl = '<div class="ctl">' + (has ? '<button class="rmore" data-act="pmenu" data-arg="' + key + '" aria-haspopup="menu" aria-expanded="' + open + '" aria-label="More for ' + lab + '">' + ic('more') + '</button>' : '') + (sort ? grip(e.id, lab) : '') + '</div>';
    return '<div class="qi lrow' + (sort ? ' sortable' : '') + (mine ? ' mine' : '') + (st.grab && st.grab.id === e.id ? ' drag' : '') + '" data-item="' + e.id + '" data-who="' + (e.mine ? D.me : e.who) + '"' + (can ? ' data-swipe="hremove|' + e.id + '"' : '') + '><span class="pl">' + (i + 1) + '</span><div class="tx"><b>' + esc(s.t) + '</b>' + who(e) + '</div>' + ctl + '</div>' + menu;
  }
  // The line's rows, shared by the drawer, the side panel and Host controls (one component, one set of gestures)
  function lineList() { return '<div class="qlist"' + (!locked('line') && !offline() ? ' data-sort="hq"' : '') + '>' + st.queue.map(function (e, i) { return lineRow(e, i); }).join('') + '</div>'; }
  function pickRow(m) {
    var p = m.p, s = S[p.song], i = st.picks.indexOf(p), n = st.picks.length, idx = myIndex(), sub, bad = p.status === 'failed';
    // R3-20: a failed song has one ⚠ (in the place slot), no strikethrough, no grip and no ⋯: Swap and Remove are its actions
    if (bad) sub = '<span class="bad">Couldn\'t get this one ready</span>';
    else if (p.status === 'prep' && cs('make') !== 'ready') sub = '<a class="prep held" href="#cantmake" data-go="cantmake">' + ic('clock') + 'Held: songs can\'t be made right now</a>';
    else if (p.status === 'prep') sub = '<span class="prep"><span class="spin sm" aria-hidden="true"></span>Getting ready… about 2 min</span>';
    else if (p.invite === 'pending') sub = '<span class="prep">' + ic('clock') + 'Waiting for ' + esc(p.with.map(function (w) { return person(w).name; }).join(', ')) + ' to answer</span>';
    else if (m.pos) sub = '<span class="small muted">' + (m.k === 0 ? (m.pos === 1 && idx === 0 ? 'You\'re next' : 'About ' + m.min + ' min') : (m.k === 1 ? 'Next round' : 'In ' + m.k + ' rounds') + ' · about ' + m.min + ' min') + (p.open ? ' · open to anyone' : '') + '</span>';
    else sub = '<span class="small muted">Waiting: you\'re out of the line</span>';
    var wth = p.with && p.invite === 'yes' ? '<span class="who"><span aria-hidden="true">+</span>' + p.with.map(function (w) { var q = person(w); return '<i style="--c:' + col(q.slot) + '" aria-hidden="true">' + esc(q.name.charAt(0)) + '</i><span class="n">' + esc(q.name) + '</span>'; }).join('') + '</span>' : '';
    var menu = st.menu === p.id && !bad ? '<div class="menu" role="menu" aria-label="' + esc(s.t) + '">' +
      '<button role="menuitem" data-act="pmove" data-arg="' + p.id + '|-1"' + (i === 0 ? ' disabled' : '') + '>' + ic('keyup') + 'Move up</button>' +
      '<button role="menuitem" data-act="pmove" data-arg="' + p.id + '|1"' + (i === n - 1 ? ' disabled' : '') + '>' + ic('keydown') + 'Move down</button>' +
      '<button role="menuitem" data-act="pswap" data-arg="' + p.id + '">' + ic('restart') + 'Swap for another song</button>' +
      '<button role="menuitem" data-go="save/' + p.song + '">' + ic('heart') + 'Save to playlist</button>' +
      (i === 0 && idx >= 0 ? '<button role="menuitem" data-act="later">' + ic('people') + 'Let others go first</button>' : '') +
      '<button role="menuitem" class="danger" data-act="premove" data-arg="' + p.id + '">' + ic('minus') + 'Remove</button></div>' : '';
    // R3-14: Mine's rows look like Everyone's (no box): the same songs look the same in both views
    return '<div class="qi lrow mrow' + (bad ? ' err' : ' sortable') + (st.grab && st.grab.id === p.id ? ' drag' : '') + '" data-pick="' + p.id + '" data-item="' + p.id + '"' + (bad ? '' : ' data-swipe="premove|' + p.id + '"') + '>' +
      '<span class="pl">' + (bad ? ic('alert').replace('<svg aria-hidden="true"', '<svg role="img" aria-label="Problem" class="bad-ic"') : m.pos && m.k === 0 ? m.pos : '') + '</span>' +
      '<div class="tx"><b>' + esc(s.t) + '</b>' + wth + sub + '</div>' +
      (bad ? '' : '<div class="ctl"><button class="rmore" data-act="pmenu" data-arg="' + p.id + '" aria-haspopup="menu" aria-expanded="' + (st.menu === p.id) + '" aria-label="More for ' + esc(s.t) + '">' + ic('more') + '</button>' + grip(p.id, esc(s.t)) + '</div>') +
      (bad ? '<div class="fix"><button class="btn btn-ghost" data-act="pswap" data-arg="' + p.id + '">Swap</button><button class="btn btn-quiet" data-act="premove" data-arg="' + p.id + '">Remove</button></div>' : '') +
      '</div>' + menu;
  }
  // R3-05: on a short or large-text screen, opening at The line keeps the song card to one row, so the line comes first
  var cardSmall = function (arg) { return (arg === 'line' || arg === 'songs') && !st.cardFull && (innerHeight < 720 || bigText()); };
  OV.now = function (arg, side) {
    var n = st.now, pre = !st.started, idx = myIndex(), wc = warnCount(), h = '', cmp = !!n && !pre && cardSmall(arg);
    // 1 The song card. R3-16: HOST isn't in the song title any more; it's on the Room row.
    h += '<section class="dsec dnow dcard' + (cmp ? ' compact' : '') + '" data-sec="now" aria-labelledby="ds-now">';
    if (pre) h += '<h2 id="ds-now" tabindex="-1">Party not started</h2><p class="muted small">Pause and Skip start working once the party does.</p><button class="btn btn-ghost" data-go="control">' + ic('settings') + (wc ? 'Setup: ' + wc + ' to fix' : 'Start the party') + '</button>';
    // R3-12: nothing playing says it once, with one way forward
    else if (!n) h += '<h2 id="ds-now" tabindex="-1">Nothing\'s on yet</h2><p class="muted small">' + (st.queue[0] ? esc(names(st.queue[0])) + ' ' + (st.queue[0].with || st.queue[0].mine ? 'are' : 'is') + ' up next.' : 'Be first.') + '</p>' + (st.queue.length ? '' : '<button class="btn btn-primary" data-act="findSong">' + ic('search') + 'Find a song</button>');
    else {
      var len = secs(S[n.song].len), pid = n.mine ? 'me' : n.who, pw = person(pid), nm = (n.mine ? 'You' : pw.name) + (n.with ? ' + ' + (n.with === 'me' ? 'you' : person(n.with).name) : '');
      var more = cmp ? (n.mine ? '' : rxBtn(REACTIONS[0], pw.name)) + '<button class="ibtn cardx" data-act="cardFull" aria-expanded="false" aria-label="Show the song\'s controls: reactions, Restart, Pause, Skip">' + ic('back') + '</button>' : '';
      h += '<div class="dhead">' + dav(pid) + (n.with ? dav(n.with) : '') + '<div class="dt"><h2 id="ds-now" tabindex="-1">' + esc(S[n.song].t) + '</h2><p>' + esc(nm) + ' · ' + esc(S[n.song].a) + '</p></div>' + more + '</div>';
      if (!cmp) {
        // While you sing: no reactions on your own phone. The room's cheers arrive as a light ripple.
        if (n.mine) h += '<p class="rip" id="rip">' + (st.myTurn ? cheerLine(st.myTurn) : '') + '</p>';
        else {
          // R3-17: Clap keeps its width; "+4" opens Love, On fire, Star and Again! as a second row under it
          var open = rxOpen();
          h += '<div class="rxrow' + (open ? ' open' : '') + '" id="burst" role="group" aria-label="Reactions for ' + esc(pw.name) + '. One tap sends it">' + rxBtn(REACTIONS[0], pw.name) +
            '<button class="rxmore" data-act="rxMore" aria-expanded="' + open + '" aria-label="' + (open ? 'Fewer reactions' : 'More reactions: Love, On fire, Star, Again!') + '">' + (open ? ic('minus') : '<span class="num" aria-hidden="true">+' + (REACTIONS.length - 1) + '</span>') + '</button>' +
            (open ? '<div class="rxmore-row">' + REACTIONS.slice(1).map(function (x) { return rxBtn(x, pw.name); }).join('') + '</div>' : '') + '</div>';
        }
        h += '<div class="prog" role="progressbar" aria-label="Song progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round((1 - n.left / len) * 100) + '"><i style="--p:' + (1 - n.left / len).toFixed(3) + '"></i></div>' +
          '<div class="timeln"><span class="num">' + (st.paused ? ic('pause') + 'Paused · ' : '') + mmss(len - n.left) + '</span><span class="num">−' + mmss(n.left) + '</span></div>';
      }
      if (!n.mine) h += '<p class="vh" id="cc" aria-live="polite">' + (st.cool ? 'Nice! Give it a second, then cheer again.' : '') + '</p>';
    }
    if (!cmp && (n || pre)) h += playRow(n, pre); // R3-12: no playback row while nothing plays
    h += '</section>';
    // 2 The line: a compact Everyone · Mine (n) beside the heading. Editing is always on (LINE-EDIT.md).
    // R3-11: the heading and the toggle stay at the top of the drawer's scroll once the song card has scrolled away.
    var view = st.lineView === 'mine' ? 'mine' : 'all', mineN = st.picks.length, inv = st.queue.find(function (x) { return x.pending; }), cta = !!n || pre;
    h += '<section class="dsec dline" data-sec="line" aria-labelledby="ds-line"><div class="lhd"><h3 id="ds-line" tabindex="-1">The line</h3>' +
      // R3-07: a locked line says so up front, once, beside the heading. It opens C-24.
      (locked('line') ? '<button class="lklock" data-go="locked/line" aria-label="' + esc(hostName()) + ' locked the line. Ask ' + esc(hostName()) + '">' + ic('lock') + '<span>' + esc(hostName()) + '\'s line</span></button>' : '') +
      '<span class="lseg" role="group" aria-label="Show"><button data-act="lineView" data-arg="all" aria-pressed="' + (view === 'all') + '">Everyone</button><button data-act="lineView" data-arg="mine" aria-pressed="' + (view === 'mine') + '">Mine <span class="num">(' + mineN + ')</span></button></span></div>';
    // R3-06: offline, the shared line waits. Your own songs can still change on this phone.
    if (offline()) h += '<p class="lnote">' + ic('wifi') + 'Reconnecting… ' + OFFWAIT + '</p>';
    else if (st.tvDown) h += '<p class="lnote">' + ic('browse') + 'The TV is reconnecting. The line still works.</p>'; // R4C-17
    if (inv) h += '<button class="ctl-next" data-go="invite">' + ic('duet') + '<span><b>' + esc(person(inv.who).name) + ' asked you to sing</b><small>' + esc(S[inv.song].t) + ' · answer the invite</small></span>' + ic('back') + '</button>';
    if (view === 'all') {
      h += st.queue.length ? lineList() : '<div class="empty"><p class="muted">No one in line yet.</p>' + (cta ? '<button class="btn btn-primary" data-act="findSong">' + ic('browse') + 'Find a song</button>' : '') + '</div>';
    } else {
      if (idx < 0 && mineN) h += '<div class="myplace"><span><b class="mini-b">Out of the line</b> <span class="muted small">Your songs are kept.</span></span><button class="btn btn-ghost mini" data-act="rejoin">Get back in</button></div>';
      h += mineN ? '<div class="qlist" id="picks" data-sort="picks">' + minePlaces().map(function (m) { return pickRow(m); }).join('') + '</div><button class="btn btn-ghost btn-block" data-act="findSong">' + ic('plus') + 'Add another song</button>' :
        '<div class="empty"><p class="muted">No songs yet. Your songs wait here and go in one per turn.</p>' + (cta ? '<button class="btn btn-primary" data-act="findSong">' + ic('browse') + 'Find a song</button>' : '') + '</div>';
    }
    h += '</section>';
    // 3 Room: one quiet row. The Room sheet has Room settings, host and End the night. R3-16: HOST shows here.
    h += '<section class="dsec droom" data-sec="room"><a class="roomrow" href="#room" data-go="room">' + ic('settings') + '<span class="tx">Room' + (isHost() ? ' <span class="hl">HOST</span><span class="vh">: you\'re the host</span>' : '') + (wc ? '<span class="dot" aria-hidden="true"></span><span class="vh">: ' + wc + ' setup ' + (wc === 1 ? 'check' : 'checks') + ' to fix</span>' : '') + '</span>' + '<svg class="chev" aria-hidden="true"><use href="#i-back"/></svg>' + '</a></section>';
    // Wide screen (WIDE.md): the same drawer as a side panel beside the page. No scrim, the page stays usable.
    // R2-02, R2-18: no second "Line and controls" title and no subtitle; the song is the panel's heading, × sits in its corner
    if (side) return '<button class="ibtn pclose" data-act="sideClose" aria-label="Close the side panel">' + ic('close') + '</button>' +
      '<div class="sbody dbody" data-scroll="sb-side">' + h + '</div>';
    return '<button class="scrim" data-act="close" aria-label="Close" tabindex="-1"></button><div class="sheet drawer" role="dialog" aria-modal="true" aria-label="Now playing, the line and the room">' +
      '<button class="grabz" data-grab data-act="close" aria-label="Close. Or drag down"><span class="grab" aria-hidden="true"></span></button>' +
      '<div class="sbody dbody" data-scroll="sb-now">' + h + '</div></div>';
  };
  // The Room sheet: what used to sit under the drawer's Controls and Host extras
  OV.room = function () {
    var wc = warnCount();
    var body = '<div class="setcard">' +
      // R3-18: say it once. With the "1 to fix" badge showing, the row has no second line saying the same thing.
      setrow({ key: 'rm-set', type: 'link', icon: wc ? 'alert' : 'settings', label: 'Room settings', hint: wc ? '' : 'Turns, TV look, phases, people, crates', go: 'control', value: wc ? '<span class="tag warn">' + wc + ' to fix</span>' : '' }) +
      hostRow() + '</div>' +
      // R4B-15: End the night is a quiet row with a red icon, a section away from Take host; the red button is the confirm's
      setgroup('Tonight', [locked('night') ? setrow({ key: 'rm-end', type: 'link', icon: 'lock', label: 'End the night', hint: 'Locked by ' + esc(hostName()), go: 'locked/night' }) : setrow({ key: 'rm-end', type: 'link', icon: 'moon', label: 'End the night', hint: 'Asks first. The TV plays the highlights.', go: 'confirm/endnight', danger: true })]);
    // R3-18: no subtitle with no host (Take host's hint says it), and no ‹ on a wide screen, where the panel is still open beside it
    return sheetHTML({ key: 'room', label: 'Room', lead: isWide() ? '' : '<button class="ibtn" data-act="drawer" data-arg="now" aria-label="Back to the drawer">' + ic('back') + '</button>', title: 'Room' + (isHost() ? ' <span class="hl">HOST</span>' : ''),
      sub: isHost() ? 'You\'re the host' : '', body: body });
  };
  OV.invite = function () {
    var e = st.queue.find(function (x) { return x.pending; });
    if (!e) return sheetHTML({ key: 'inv', label: 'Invites', title: 'No invites right now', body: '<p class="muted">When someone asks you to sing with them, it shows up here.</p>' });
    var s = S[e.song], p = person(e.who), i = st.queue.indexOf(e);
    // R4A-17, R4A-18: say it once, and "the line" only ever means the queue
    var body = '<div class="chiprow">' + chip(e.who, { lg: true }) + '</div>' +
      '<div class="songcard">' + art(s) + '<div><b>' + esc(s.t) + '</b><span>' + esc(s.a) + '</span></div></div>' +
      '<p class="when">' + esc(p.name) + '\'s turn: <b>' + ordT(i + 1) + '</b>, in about ' + etaMin(i) + ' min. The TV shows who sings which part.</p><p class="small muted">No answer in 2 minutes counts as "not this time".</p>';
    return sheetHTML({ key: 'inv', label: 'Duet invite from ' + p.name, title: esc(p.name) + ' wants to sing with you', body: body,
      foot: '<button class="btn btn-primary btn-block" data-act="inviteYes">' + ic('duet') + 'Sing it with ' + esc(p.name) + '</button><button class="btn btn-quiet btn-block" data-act="inviteNo">Not this time</button>' });
  };
  OV.who = function (id) {
    var s = S[id]; if (!s) return '';
    if (!st.who || st.who.song !== id) st.who = { song: id, sel: [], open: false };
    var w = st.who;
    // F16: the most common choice first, and one partner at a time (a duet is two people)
    var body = '<div class="whoq" role="radiogroup" aria-label="Who with">' +
      '<button class="pick open-call" role="radio" data-act="whoOpen" aria-checked="' + w.open + '"><span class="ico">' + ic('plus') + '</span><span style="flex:1"><b>Open: anyone can join</b><small style="display:block">Goes on the TV and everyone\'s Discover</small></span><span class="ck">' + ic('check') + '</span></button>' +
      // R4A-14: the person singing right now isn't offered (they're busy)
      guests().filter(function (k) { return !(st.now && (st.now.who === k || st.now.with === k)) && st.here.indexOf(k) >= 0; }).map(function (k) {
        var on = w.sel.indexOf(k) >= 0;
        return '<button class="pick" role="radio" data-act="whoPick" data-arg="' + k + '" aria-checked="' + on + '">' + chip(k) + '<span class="ck">' + ic('check') + '</span></button>';
      }).join('') + '</div>' +
      '<p class="small muted">If nobody says yes, you can still sing it solo.</p>';
    var any = w.sel.length || w.open;
    // R4A-14: the footer holds only the action that's ready: nothing until someone (or Open) is picked. × closes; solo is the Song sheet's Add.
    return sheetHTML({ key: 'who', size: 'tall', label: 'Sing it with someone', title: 'Sing it with…', sub: esc(s.t) + ' · ' + esc(s.a), body: body,
      foot: any ? '<button class="btn btn-primary btn-block" data-act="whoSend">' + ic('duet') + (w.open && !w.sel.length ? 'Post it as open' : 'Send invite to ' + esc(person(w.sel[0]).name)) + '</button>' : '' });
  };
  OV.save = function (id) {
    var s = S[id]; if (!s) return '';
    var body = st.playlists.length ? '<div class="whoq" role="group" aria-label="Your playlists">' + st.playlists.map(function (l) {
      var on = l.songs.indexOf(id) >= 0;
      return '<button class="pick" data-act="plToggle" data-arg="' + l.id + '|' + id + '" aria-pressed="' + on + '"><span style="flex:1;min-width:0"><b>' + esc(l.name) + '</b><small style="display:block">' + l.songs.length + ' song' + (l.songs.length === 1 ? '' : 's') + '</small></span><span class="ck">' + ic('check') + '</span></button>';
    }).join('') + '</div>' : '<div class="empty"><h3>No playlists yet</h3><p>Make one and ' + esc(s.t) + ' goes straight in.</p></div>';
    body += '<button class="btn btn-ghost btn-block" data-go="newlist/song:' + id + '">' + ic('plus') + 'New playlist</button><p class="small muted">Saving keeps a song for later. It doesn\'t put it in the line.</p>';
    return sheetHTML({ key: 'save', label: 'Save to playlist', title: 'Save to playlist', sub: esc(s.t) + ' · ' + esc(s.a), body: body,
      foot: '<button class="btn btn-primary btn-block" data-go="sheet/' + id + '">' + ic('check') + 'Done</button>' });
  };
  OV.newlist = function (arg) {
    var m = (arg || '').split(':'), ren = m[0] === 'rename' ? pl(m[1]) : null, song = m[0] === 'song' ? S[m[1]] : null;
    var body = '<div class="field"><label for="plname">Name</label><input class="inp" id="plname" maxlength="24" autocomplete="off" placeholder="Like Warm-ups" value="' + esc(ren ? ren.name : (st.plDraft || '')) + '"' + (st.plErr ? ' aria-invalid="true" aria-describedby="plErr"' : '') + '>' +
      (st.plErr ? '<div class="errplate" id="plErr" role="alert">' + ic('alert') + '<span><b>Give it a name</b>Something you\'ll recognise later.</span></div>' : '<span class="help">Up to 24 letters. Only you see it.</span>') + '</div>' +
      (ren ? '' : '<div><p class="ctlab">Ideas</p><div class="chips">' + ['Go-tos', 'Warm-ups', 'With Priya', 'Big nights'].map(function (x) { return '<button class="chip" data-act="plName" data-arg="' + x + '">' + x + '</button>'; }).join('') + '</div></div>') +
      (song ? '<div class="songcard">' + art(song) + '<div><span>Goes in first</span><b>' + esc(song.t) + '</b></div></div>' : '');
    return sheetHTML({ key: 'newlist', label: ren ? 'Rename playlist' : 'New playlist', title: ren ? 'Rename playlist' : 'New playlist', body: body,
      foot: '<button class="btn btn-primary btn-block" data-act="plCreate" data-arg="' + esc(arg || '') + '">' + ic('check') + (ren ? 'Save name' : 'Create playlist') + '</button>' });
  };

  /* ============================================================ complete phone app: shared parts */
  // Settings row (component 13, style guide #c-set): optional icon, label, one-line helper, one control. Whole row is the tap target.
  function setrow(o) {
    var id = 'sr-' + o.key, saved = st.saved === o.key, err = st.saveErr === o.key;
    var si = o.icon ? '<svg class="si" aria-hidden="true"><use href="#i-' + o.icon + '"/></svg>' : '';
    var small = err ? '<small role="alert">' + ic('alert') + 'Couldn\'t save<button class="lnkbtn" data-act="' + (o.act || 'set') + '" data-arg="' + esc(o.arg || o.key) + '">Try again</button></small>' :
      saved ? '<small class="saved" role="status">' + ic('check') + 'Saved</small>' : (o.hint ? '<small id="' + id + '-h">' + o.hint + '</small>' : '');
    var tx = '<span class="tx"><b id="' + id + '">' + o.label + (o.badge || '') + '</b>' + small + '</span>';
    var chev = '<svg class="chev" aria-hidden="true"><use href="#i-back"/></svg>';
    if (o.type === 'switch') {
      var tgl = '<span class="end"><span class="tgl"><i>' + ic('check') + '</i></span></span>';
      if (err) return '<div class="setr err" aria-checked="' + !!o.on + '">' + si + tx + tgl + '</div>';
      return '<button class="setr" role="switch" aria-checked="' + !!o.on + '" aria-labelledby="' + id + '"' + (o.hint && !saved ? ' aria-describedby="' + id + '-h"' : '') + ' data-act="' + (o.act || 'set') + '" data-arg="' + esc(o.arg || o.key) + '"' + (o.off ? ' disabled' : '') + '>' + si + tx + tgl + '</button>';
    }
    if (o.type === 'choice') return '<div class="setr stack' + (err ? ' err' : '') + '">' + si + tx + '<span class="end"><span class="seg" role="group" aria-labelledby="' + id + '">' + o.opts.map(function (x) {
      return '<button data-act="' + (o.act || 'setc') + '" data-arg="' + o.key + '|' + x[0] + '" aria-pressed="' + (o.value === x[0]) + '">' + (o.value === x[0] ? ic('check') : '') + x[1] + '</button>'; }).join('') + '</span></span></div>';
    if (o.type === 'info') return '<div class="setr">' + si + tx + '<span class="end"><span class="val' + (o.code ? ' code' : '') + '">' + o.value + '</span></span></div>';
    var end = o.danger ? '' : '<span class="end">' + (o.value ? '<span class="val">' + o.value + '</span>' : '') + chev + '</span>';
    var cls = 'setr' + (o.danger ? ' danger' : '');
    if (o.go && !o.dis) return '<a class="' + cls + '" href="#' + o.go + '" data-go="' + o.go + '">' + si + tx + end + '</a>';
    return '<button class="' + cls + '" ' + (o.go ? 'data-go="' + o.go + '"' : 'data-act="' + o.act + '"' + (o.arg ? ' data-arg="' + esc(o.arg) + '"' : '')) + (o.dis ? ' disabled' : '') + '>' + si + tx + end + '</button>';
  }
  function setgroup(title, rows, fn) { return '<div class="setgrp"><h3>' + title + '</h3><div class="setcard">' + rows.join('') + '</div>' + (fn ? '<p class="fn">' + fn + '</p>' : '') + '</div>'; }
  function page(title, body, o) {
    o = o || {};
    // C-24 on a page: a room page whose control the host locked stays readable, with its controls switched off
    var k = PAGECTL[st.screen];
    if (k && locked(k)) body = lockPlate(k) + '<fieldset class="lockset" disabled>' + body + '</fieldset>';
    var head = '<div class="top"><button class="ibtn" data-go="' + (o.back || 'you') + '" aria-label="Back">' + ic('back') + '</button><h2 class="big">' + title + '</h2>' + (o.badge || '') + '</div>' + connBanner();
    // Room settings pages: when the main column is wide enough (WIDE.md) the area list sits on the left and the page on the right.
    if (CRS[st.screen]) return '<div class="crsplit"><nav class="bd crnav" data-scroll="crnav" aria-label="Room settings areas"><div class="top"><h2 class="big">Room settings</h2></div>' + crAreas(st.screen, true) + '</nav>' +
      '<div class="bd crdet" data-scroll="pg-' + st.screen + '">' + head + body + '</div></div>' + (o.nonb ? '' : nowbar());
    return '<div class="bd" data-scroll="pg-' + st.screen + '">' + head + body + '</div>' + (o.nonb ? '' : nowbar());
  }
  // QR block (component 14, style guide #c-qr): ink modules on rice paper, mounted on a cyan sign plate, with the code as real text.
  function qrSvg(seed) {
    var n = 25, h = 7, cells = '';
    for (var i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
    var rnd = function () { h = (Math.imul(h, 1103515245) + 12345) >>> 0; return (h >>> 16) & 1; };
    var finder = function (x, y) { return '<path d="M' + x + ' ' + y + 'h7v7h-7zM' + (x + 1) + ' ' + (y + 1) + 'v5h5v-5z" fill-rule="evenodd"/><rect x="' + (x + 2) + '" y="' + (y + 2) + '" width="3" height="3"/>'; };
    for (var yy = 0; yy < n; yy++) for (var xx = 0; xx < n; xx++) {
      var inF = (xx < 8 && yy < 8) || (xx > n - 9 && yy < 8) || (xx < 8 && yy > n - 9);
      if (!inF && rnd()) cells += 'M' + xx + ' ' + yy + 'h1v1h-1z';
    }
    return '<svg class="qr" viewBox="-2 -2 ' + (n + 4) + ' ' + (n + 4) + '" aria-hidden="true" focusable="false">' + finder(0, 0) + finder(n - 7, 0) + finder(0, n - 7) + '<path d="' + cells + '"/></svg>';
  }
  function qrblock(o) {
    o = o || {}; var url = o.url || D.joinUrl, cut = url.indexOf('/'), stt = o.state || 'wait';
    return '<div class="qrb ph' + (stt === 'ok' ? ' ok' : '') + '"><div class="qrplate" role="img" aria-label="QR code that opens ' + esc(url) + '">' + qrSvg(url) + (stt === 'ok' ? '<span class="ovl">' + ic('check') + 'Added</span>' : '') + '</div>' +
      '<div class="qtx"><p class="lab2">' + (o.cap || 'Room code') + '</p><span class="rcode">' + esc(o.code || D.roomCodeShown) + '</span><p class="url">' + esc(cut > 0 ? url.slice(0, cut) : url) + (cut > 0 ? '<b>' + esc(url.slice(cut)) + '</b>' : '') + '</p>' +
      (stt === 'ok' ? '<p class="stat ok" role="status">' + ic('check') + esc(o.okText || 'Joined') + '</p>' : (o.copy !== false ? (st.copied ? '<button class="btn btn-ok mini" data-act="copyLink" data-arg="' + esc(url) + '" role="status">' + ic('check') + 'Link copied</button>' : '<button class="btn btn-ghost mini" data-act="copyLink" data-arg="' + esc(url) + '">Copy link</button>') : '') + (o.wait ? '<p class="stat"><span class="spin sm" aria-hidden="true"></span>' + esc(o.wait) + '</p>' : '')) + '</div></div>';
  }
  function full(o) { // full-screen moments and shared states (no Now bar)
    return '<div class="bd"><div class="fullmo">' + (o.icon ? '<span class="moic' + (o.tone ? ' ' + o.tone : '') + '">' + ic(o.icon) + '</span>' : '') + (o.sign ? '<h1><span class="neon hum" data-t="' + esc(o.sign) + '" style="--glow:' + (o.glow || 'var(--enc-phase-accent)') + '">' + esc(o.sign) + '</span></h1>' : '<h2 class="big">' + o.title + '</h2>') + (o.text ? '<p class="muted">' + o.text + '</p>' : '') + (o.extra || '') + '</div><div class="go stick">' + o.acts + '</div></div>';
  }
  var crateById = function (id) { return st.crates.find(function (c) { return c.id === id; }); };

  /* ---------- Join extras (G-01 states, G-03, G-04) */
  // R4C-22: after 5 s the wait says it's slow and offers the code. The first 5 s stay calm.
  SCR['join-finding'] = function () {
    var line = slowLine('Finding the party'), slow = line.indexOf('class="slow"') > 0;
    return full({ icon: 'wifi', title: slow ? 'Still looking…' : 'Finding the party…', text: slow ? 'The Wi-Fi may be slow. Encore keeps looking, or type the code from the TV.' : 'Looking for ' + esc(D.party) + '. This takes a second or two.', extra: '<span class="spin" aria-hidden="true"></span>' + line.replace(/<p class="slow"[\s\S]*$/, ''), acts: '<button class="btn ' + (slow ? 'btn-primary' : 'btn-quiet') + ' btn-block" data-go="join-code">Type the room code instead</button>' });
  };
  // R4C-16: say it once, then what to do
  SCR['join-ended'] = function () { return full({ icon: 'moon', tone: 'late', title: 'This party has ended', text: 'Scan the TV\'s code if there\'s a new party.', acts: '<button class="btn btn-primary btn-block" data-go="join-scan">' + ic('qr') + 'Scan the TV again</button><button class="btn btn-quiet btn-block" data-go="join-code">Type a room code</button>' }); };
  // R4C-20 (S-11): the box has room for so many phones. Joining says so, and what to do.
  SCR['join-full'] = function () { return full({ icon: 'people', tone: 'late', title: 'This party is full', text: D.box.maxPhones + ' phones are in ' + esc(D.party) + ', as many as the box takes. Ask someone to leave, or wait a minute and try again.', acts: '<button class="btn btn-primary btn-block" data-go="join-finding">' + ic('restart') + 'Try again</button><button class="btn btn-quiet btn-block" data-go="join-scan">Back to the start</button>' }); };

  SCR['join-back'] = function () {
    return '<div class="bd"><div class="fullmo"><p class="muted">Welcome back to ' + esc(D.party) + '</p>' + chip('me', { lg: true, you: false }) +
      '<h1><span class="neon hum" data-t="Hi again, ' + esc(st.me.name) + '">Hi again, ' + esc(st.me.name) + '</span></h1><p class="muted">Same name and colour as last time. Your playlists are here too.</p></div>' +
      '<div class="go"><button class="btn btn-primary btn-block" data-act="joinBack">' + ic('mic') + 'Start singing</button><button class="btn btn-quiet btn-block" data-act="someoneElse">I\'m someone else</button><button class="btn btn-quiet btn-block" data-go="login">' + ic('user') + 'Log in with a saved account</button></div></div>';
  };
  OV.login = function () {
    var body = '<p class="muted">Use the name and password you set on your other phone.</p>' +
      '<div class="field"><label for="lgname">Name</label><input class="inp" id="lgname" autocomplete="username" maxlength="16" value="' + esc(st.me.name || 'Sam') + '"></div>' +
      '<div class="field"><label for="lgpw">Password</label><input class="inp" id="lgpw" type="password" autocomplete="current-password"' + (st.loginErr ? ' aria-invalid="true" aria-describedby="lgErr"' : '') + '>' +
      (st.loginErr ? '<div class="errplate" id="lgErr" role="alert">' + ic('alert') + '<span><b>Wrong name or password</b>Check both and try again. Passwords are case-sensitive.</span></div>' : '<span class="help">Prototype: any password of 6 or more letters works.</span>') + '</div>' +
      (st.busy === 'login' ? '<p class="live" role="status"><span class="spin sm" aria-hidden="true"></span>Logging in…</p>' : '');
    return sheetHTML({ key: 'login', label: 'Log in on this phone', title: 'Log in on this phone', body: body, foot: '<button class="btn btn-primary btn-block" data-act="login"' + (st.busy === 'login' ? ' disabled' : '') + '>' + ic('check') + 'Log in</button>' });
  };

  /* ---------- Discover extras (G-09, G-11) */
  var TILEC = ['var(--enc-color-accent-cheer)', 'var(--enc-color-accent-primary)', 'var(--enc-color-accent-add)', 'var(--enc-color-accent-late)'];
  SCR.crates = function () {
    var list = crates().filter(function (c) { return readyCount(c) >= 3; });
    if (st.loadAll) return '<div class="bd"><div class="top"><button class="ibtn" data-act="back" aria-label="Back to Discover">' + ic('back') + '</button><h2 class="big">All crates</h2></div>' + slowLine('Loading') + '<div class="btiles" aria-hidden="true">' + [1, 2, 3, 4].map(function () { return '<span class="sk sk-tile"></span>'; }).join('') + '</div></div>' + nowbar();
    var body = '<p class="small muted" style="margin-top:calc(var(--enc-space-md) * -1)">Hand-picked by ' + esc(crateBy.name) + ' for tonight' + (st.featured ? '. The featured one is first.' : '.') + '</p>';
    body += list.length ? '<div class="btiles">' + list.map(function (c, i) {
      return '<button class="btile" style="--c:' + TILEC[i % 4] + '" data-go="browse/crate-' + c.id + '">' + ic(st.featured === c.id ? 'star' : 'host') + '<b>' + esc(c.name) + '</b><small>' + readyCount(c) + ' ready' + (st.featured === c.id ? ' · Featured' : '') + '</small></button>';
    }).join('') + '</div>' : '<div class="empty"><h3>No crates yet</h3><p>Nobody has made one yet. Search finds every song.</p><button class="btn btn-primary" data-go="search">' + ic('search') + 'Search</button></div>';
    return '<div class="bd" data-scroll="crates"><div class="top"><button class="ibtn" data-act="back" aria-label="Back to Discover">' + ic('back') + '</button><h2 class="big">All crates</h2></div>' + body + '</div>' + nowbar();
  };
  OV.surprise = function () {
    if (!st.surprise || !S[st.surprise]) pickSurprise();
    var s = S[st.surprise];
    var body = '<div class="surpr"><button class="open" data-go="sheet/' + s.id + '">' + art(s) + '<b>' + esc(s.t) + '</b><span class="ar">' + esc(s.a) + ' · ' + s.y + '</span></button><div class="tags">' + tagsFor(s, 2) + '</div></div>';
    return sheetHTML({ key: 'surp', label: 'Surprise me', title: 'How about this?', body: body,
      foot: inPicks(s.id) ? '<button class="btn btn-ghost btn-block" data-go="now/songs">' + ic('check') + 'Added · see the line</button><button class="btn btn-quiet btn-block" data-act="surprise">' + ic('restart') + 'Another</button>' : '<button class="btn btn-primary btn-block" data-act="add" data-arg="' + s.id + '">' + ic('plus') + 'Add</button><button class="btn btn-quiet btn-block" data-act="surprise">' + ic('restart') + 'Another</button>' });
  };
  // F14: never the song playing now, one already in the line or your songs, or one sung tonight
  function pickSurprise() {
    var busy = {}; if (st.now) busy[st.now.song] = 1;
    st.queue.forEach(function (e) { var k = songOf(e); if (k) busy[k] = 1; }); st.picks.forEach(function (p) { busy[p.song] = 1; }); st.sungTonight.forEach(function (k) { busy[k] = 1; });
    var k = Object.keys(S).filter(function (x) { return S[x].ready === 'ready' && !S[x].online && x !== st.surprise && !busy[x] && x !== 'valerie-zutons'; });
    st.surprise = k[Math.floor(Math.random() * k.length)];
  }

  /* ---------- Playlists extras (G-12, G-16) */
  SCR.playlists = function () {
    var body = '';
    if (st.loadAll) return '<div class="bd"><div class="top"><h2 class="big">Your playlists</h2></div>' + skelRows(3) + '</div>' + nowbar();
    if (!st.playlists.length || st.firstTimer) body += '<div class="empty">' + ic('heart').replace('<svg', '<svg class="big"') + '<h3>Save songs you love for next time</h3><p>Open any song and tap <b>Save to playlist</b>, or start a list here.</p><button class="btn btn-primary" data-go="newlist">' + ic('plus') + 'New playlist</button></div>';
    else body += '<div class="rows">' + st.playlists.map(function (l) {
      var arts = l.songs.slice(0, 3).map(function (k) { return art(S[k]); }).join('') || '<span class="art" aria-hidden="true"></span>';
      return '<a class="plline" href="#playlist/' + l.id + '" data-go="playlist/' + l.id + '"><span class="stack">' + arts + '</span><span class="tx"><b>' + esc(l.name) + '</b><span class="ar">' + l.songs.length + ' song' + (l.songs.length === 1 ? '' : 's') + '</span></span>' + ic('back') + '</a>';
    }).join('') + '</div><button class="btn btn-ghost btn-block" data-go="newlist">' + ic('plus') + 'New playlist</button>';
    body += '<p class="small muted">' + (st.conn === 'offline' ? 'Showing the lists saved on this phone. ' + OFFWAIT
 : st.set.keep ? 'Kept with your account, so they last for next time.' : 'These last for tonight.') + '</p>' + (st.conn !== 'offline' && !st.set.keep ? '<button class="btn btn-quiet btn-block" data-go="account">' + ic('star') + 'Keep them for next time</button>' : '');
    return '<div class="bd" data-scroll="playlists"><div class="top"><h2 class="big">Your playlists</h2></div>' + connBanner() + body + '</div>' + nowbar();
  };
  OV.addall = function (id) {
    var l = pl(id); if (!l) return '';
    var ready = 0, prep = 0, cant = 0, had = 0;
    l.songs.forEach(function (k) { var s = S[k]; if (s.ready === 'cant') cant++; else if (inPicks(k)) had++; else if (s.ready === 'prep') prep++; else ready++; });
    var n = ready + prep;
    var body = '<div class="sumrows">' +
      '<p>' + ic('check') + '<span><b>' + ready + ' ready</b> to sing now</span></p>' +
      (prep ? '<p>' + ic('cloud') + '<span><b>' + prep + ' need about 2 min</b> to get ready. Nobody waits on them.</span></p>' : '') +
      (cant ? '<p class="no">' + ic('alert') + '<span><b>' + cant + ' can\'t be made tonight</b> and will be skipped</span></p>' : '') +
      (had ? '<p>' + ic('queue') + '<span><b>' + had + ' already</b> in your songs</span></p>' : '') + '</div>' +
      '<p class="when">They go into <b>Your songs</b> and play one per turn.</p>';
    return sheetHTML({ key: 'addall', label: 'Add all to the line', title: 'Add all of ' + esc(l.name) + '?', sub: l.songs.length + ' songs in this playlist', body: body,
      foot: n ? '<button class="btn btn-primary btn-block" data-act="plAll" data-arg="' + l.id + '" data-close="1">' + ic('queue') + 'Add ' + n + ' song' + (n === 1 ? '' : 's') + '</button><button class="btn btn-quiet btn-block" data-act="close">Cancel</button>' : '<button class="btn btn-primary btn-block" disabled>' + ic('queue') + 'Nothing to add</button><p class="reason">Every song is already in your songs or can\'t be made tonight.</p>' });
  };

  /* ---------- Sound sheet (G-26) */
  OV.sound = function (which) {
    var w = which === 'turn' && st.myTurn ? 'turn' : 'deck', o = target(w);
    if (!o) return sheetHTML({ key: 'sound', label: 'Sound', title: 'Sound', body: '<div class="empty"><h3>Nothing to set yet</h3><p>Key and guide voice are set for your next song once you\'re in the line.</p></div>' });
    var s = S[w === 'turn' ? st.myTurn.song : songOf(st.queue[myIndex()])];
    var body = '<div class="songcard">' + art(s) + '<div><b>' + esc(s.t) + '</b><span>' + esc(s.a) + '</span></div></div>' +
      '<div><p class="ctlab">' + ic('keyup') + 'Key <small>higher or lower than the record</small></p>' + stepper(w, o.key || 0) + '</div>' +
      '<div><p class="ctlab">' + ic('guide') + 'Guide voice <small>the singer, quietly underneath</small></p>' + guideSeg(w, o.guide || 'low') + '</div>' +
      '<p class="small muted">We remember these for ' + esc(s.t) + ' next time you sing it.</p>';
    return sheetHTML({ key: 'sound', label: 'Sound: key and guide', title: 'Sound', sub: 'Key and guide voice', body: body, foot: '<button class="btn btn-primary btn-block" data-act="close">' + ic('check') + 'Done</button>' });
  };

  /* ---------- Shared confirm (S-06): one pattern for every risky action */
  var CONF = {
    leave: { t: 'Leave the room?', b: 'Your songs come out of the line, and the TV stops showing your name. Your playlists stay on this phone.', y: 'Leave the room', icon: 'close' },
    logout: { t: 'Log out on this phone?', b: 'This phone forgets you. Your playlists and nights stay with your account, so log in again to get them back.', y: 'Log out', icon: 'user' },
    delhist: { t: 'Delete your history?', b: 'Your past nights and “You sang last time” are deleted for good. Playlists stay. This can\'t be undone.', y: 'Delete my history', icon: 'close' },
    delpl: { t: 'Delete this playlist?', b: 'The songs stay in the library. You can undo for 5 seconds.', y: 'Delete it', icon: 'close' },
    endsong: { t: 'End your song early?', b: 'The next singer starts. Your cheers so far still count.', y: 'End my song', icon: 'skip' },
    endnight: { t: 'End the night for everyone?', b: '', y: 'End now', icon: 'moon' },
    delcrate: { t: 'Delete this crate?', b: 'Guests stop seeing it on Discover. The songs stay in the library. You can undo for 5 seconds.', y: 'Delete crate', icon: 'close' },
    rmperson: { t: 'Remove from the room?', b: '', y: 'Remove', icon: 'close' },
    signout: { t: 'Sign out your other phones?', b: 'Any other phone logged in as you has to log in again. This phone stays logged in.', y: 'Sign them out', icon: 'user' }
  };
  OV.confirm = function (arg) {
    var m = (arg || '').split(':'), c = CONF[m[0]]; if (!c) return '';
    var t = c.t, b = c.b, alt = '';
    if (m[0] === 'delpl') { var l = pl(m[1]); if (l) t = 'Delete ' + esc(l.name) + '?'; }
    if (m[0] === 'delcrate') { var cr = crateById(m[1]); if (cr) t = 'Delete ' + esc(cr.name) + '?'; }
    if (m[0] === 'endnight') { var w = st.queue.length; b = (w ? w + ' song' + (w === 1 ? ' is' : 's are') + ' still waiting. ' : '') + 'The TV plays the night\'s highlights and every phone gets its own recap. You can undo for 1 minute.'; if (w) alt = '<button class="btn btn-ghost btn-block" data-act="oneMore">' + ic('mic') + 'One more song, then end</button>'; }
    if (m[0] === 'rmperson') { var p = person(m[1]); t = 'Remove ' + esc(p.name) + ' from the room?'; b = esc(p.name) + '\'s songs come out of the line, and their phone says you took them out. They can join again. Undo for 5 seconds.'; }
    return sheetHTML({ key: 'confirm', label: t.replace(/<[^>]+>/g, ''), title: t, body: '<p class="muted">' + b + '</p>',
      foot: '<button class="btn btn-ghost btn-block danger" data-act="confirmYes" data-arg="' + esc(arg) + '">' + ic(c.icon) + c.y + '</button>' + alt + '<button class="btn btn-quiet btn-block" data-act="close">Cancel</button>' });
  };

  /* ---------- You and guest settings (G-29 to G-37) */
  SCR.you = function () {
    var acct = st.set.login ? 'Login set' : st.set.keep ? 'Kept' : 'Tonight';
    // R4B-14: one short line under your chip
    var body = '<div class="mehead">' + chip('me', { lg: true, you: false }) + '<p class="small muted">At ' + esc(D.party) + '</p></div>';
    // Room settings (C-01) is everyone's, not only the host's
    body += setgroup('Tonight\'s room', [setrow({ key: 'cr', type: 'link', icon: 'settings', label: 'Room settings', hint: st.role === 'other' ? esc(hostName()) + ' is the host' + (lockN() ? ' · ' + lockN() + ' locked' : '') : isHost() ? 'You\'re the host' : 'Turns, the TV, phases, people, crates', go: 'control', value: warnCount() ? '<span class="tag warn">' + warnCount() + ' to fix</span>' : '' })]);
    body += setgroup('About you', [
      setrow({ key: 'nm', type: 'link', icon: 'user', label: 'Name and colour', hint: 'Shows on the TV when you sing', go: 'name', value: esc(st.me.name) }),
      setrow({ key: 'ac', type: 'link', icon: 'star', label: 'Account', hint: 'Keep your playlists and nights for next time', go: 'account', value: acct }),
      setrow({ key: 'ni', type: 'link', icon: 'moon', label: 'Your nights', hint: 'Recaps of parties you kept', go: 'nights', value: String(st.set.nights ? st.nights.length : 0) }),
      setrow({ key: 'pl', type: 'link', icon: 'heart', label: 'Your playlists', hint: 'Lists of songs you saved', go: 'playlists', value: String(st.playlists.length) })
    ]);
    body += setgroup('This phone', [
      // R4B-11: the app's own 130% text, one tap from You. It's kept on this phone and works on every screen.
      setrow({ key: 'bigtext', type: 'switch', act: 'bigText', icon: 'info', label: 'Bigger text', hint: 'Every screen at 130%', on: bigPref() }),
      setrow({ key: 'ph', type: 'link', icon: 'settings', label: 'Phone settings', hint: 'Buzz when you\'re next, motion, lyric size', go: 'phone' }),
      setrow({ key: 'hp', type: 'link', icon: 'info', label: 'Help and about', hint: 'How Encore works, privacy, credits', go: 'help' })
    ]);
    body += setgroup('Leave', [
      setrow({ key: 'lv', type: 'link', icon: 'close', label: 'Leave the room', hint: 'Your songs come out of the line', go: 'confirm/leave', danger: true }),
      st.set.keep || st.set.login ? setrow({ key: 'lo', type: 'link', icon: 'user', label: 'Log out on this phone', hint: 'Your account stays; this phone forgets you', go: 'confirm/logout', danger: true }) : '',
      setrow({ key: 'dh', type: 'link', icon: 'close', label: 'Delete your history', hint: 'Past nights and “You sang last time”', go: 'confirm/delhist', danger: true, dis: !st.nights.length && !st.hadHist })
    ]);
    return '<div class="bd" data-scroll="pg-you"><div class="top"><h2 class="big">You</h2></div>' + connBanner() + body + '</div>' + nowbar();
  };
  SCR.name = function () {
    var taken = {};
    Object.keys(P).forEach(function (k) { taken[P[k].slot] = P[k].name; });
    var d = st.edit || (st.edit = { name: st.me.name, slot: st.me.slot });
    var slots = D.colourNames.map(function (c, i) {
      var s = i + 1, on = d.slot === s;
      return '<button data-act="nmSlot" data-arg="' + s + '" aria-pressed="' + on + '" aria-label="' + c + (taken[s] ? ', ' + taken[s] + ' has it too' : '') + '" style="--c:' + col(s) + '"><span class="sw">' + esc((d.name || 'Y').charAt(0).toUpperCase()) + (on ? '<span class="tick">' + ic('check') + '</span>' : '') + '</span><span class="nm">' + (taken[s] ? esc(taken[s]) + ' too' : c) + '</span></button>';
    }).join('');
    var body = '<div class="field"><label for="nm2">Your name</label><input class="inp" id="nm2" maxlength="16" autocomplete="nickname" value="' + esc(d.name) + '"' + (st.nameErr ? ' aria-invalid="true" aria-describedby="nmErr"' : ' aria-describedby="nmH"') + '>' +
      (st.nameErr ? '<div class="errplate" id="nmErr" role="alert">' + ic('alert') + '<span><b>' + esc(st.nameErr) + '\'s taken</b>Someone called ' + esc(st.nameErr) + ' is here tonight. Try another, like ' + esc(st.nameErr) + ' B.</span></div>' : '<span class="help" id="nmH">Up to 16 letters. The TV and the line update straight away.</span>') + '</div>' +
      '<div><p class="ctlab">Your colour <small>your name always shows with it, so sharing is fine</small></p><div class="slots" role="group" aria-label="Your colour">' + slots + '</div></div>' +
      '<div class="preview"><span class="singer lg" style="--c:' + col(d.slot) + '"><i aria-hidden="true">' + esc((d.name || 'Y').charAt(0).toUpperCase()) + '</i><span>' + esc(d.name || 'You') + '</span></span><p>Preview: how you\'ll show on the TV.</p></div>' +
      '<div class="go stick"><button class="btn btn-primary btn-block" data-act="nmSave">' + ic('check') + 'Save</button></div>';
    return page('Name and colour', body);
  };
  SCR.account = function () {
    var state = st.set.login ? 'You can log in on other phones with your name and password.' : st.set.keep ? 'This phone keeps you. Set a password to use another phone.' : 'You\'re here for tonight only. Playlists and your night go when you leave.';
    var body = '<div class="' + (st.set.keep ? 'okplate' : 'hint') + '">' + ic(st.set.keep ? 'check' : 'info') + '<span>' + state + '</span></div>' +
      setgroup('Keep', [
        setrow({ key: 'keep', type: 'switch', label: 'Keep me on this phone', hint: 'Playlists and nights last for next time', on: st.set.keep }),
        setrow({ key: 'pw', type: 'link', label: st.set.login ? 'Change password' : 'Log in on other phones', hint: st.set.login ? 'Signs out your other phones' : 'Set a password for your name', go: 'password', dis: !st.set.keep, value: st.set.login ? 'Set' : '' }),
        st.set.login ? setrow({ key: 'so', type: 'link', label: 'Sign out other phones', hint: 'This phone stays logged in', go: 'confirm/signout' }) : ''
      ]) + (!st.set.keep ? '<p class="small muted">Turn on <b>Keep me on this phone</b> first, then you can add a password.</p>' : '');
    return page('Account', body);
  };
  OV.password = function () {
    var e = st.pwErr, body = '<p class="muted">Pick a password so you can log in as ' + esc(st.me.name) + ' on another phone.</p>' +
      '<div class="field"><label for="pw1">Password</label><input class="inp" id="pw1" type="password" autocomplete="new-password" aria-describedby="pwH"' + (e === 'short' ? ' aria-invalid="true"' : '') + '><span class="help" id="pwH">6 letters or more.</span></div>' +
      '<div class="field"><label for="pw2">Type it again</label><input class="inp" id="pw2" type="password" autocomplete="new-password"' + (e === 'match' ? ' aria-invalid="true"' : '') + '></div>' +
      (e ? '<div class="errplate" role="alert">' + ic('alert') + '<span><b>' + (e === 'short' ? 'That password is too short' : 'The two don\'t match') + '</b>' + (e === 'short' ? 'Use 6 letters or more.' : 'Type the same password in both boxes.') + '</span></div>' : '');
    return sheetHTML({ key: 'pw', label: 'Set a password', title: st.set.login ? 'Change password' : 'Set a password', body: body, foot: '<button class="btn btn-primary btn-block" data-act="pwSave">' + ic('check') + 'Save password</button>' });
  };
  SCR.nights = function () {
    var list = st.set.nights ? st.nights : [];
    var body = setgroup('History', [setrow({ key: 'nights', type: 'switch', label: 'Keep my nights', hint: 'Save a recap after each party', on: st.set.nights })]);
    body += list.length ? '<div class="rows">' + list.map(function (n) {
      var s = S[n.best];
      return '<a class="plline" href="#night/' + n.id + '" data-go="night/' + n.id + '">' + art(s) + '<span class="tx"><b>' + esc(n.date) + '</b><span class="ar">' + esc(n.place) + ' · ' + n.songs.length + ' song' + (n.songs.length === 1 ? '' : 's') + ' · ' + n.cheers + ' cheers</span></span>' + ic('back') + '</a>';
    }).join('') + '</div>' : '<div class="empty">' + ic('moon').replace('<svg', '<svg class="big"') + '<h3>Your nights show here after a party</h3><p>' + (st.set.nights ? 'When the night ends, your recap lands here.' : 'Turn on Keep my nights to save a recap after each party.') + '</p></div>';
    return page('Your nights', body);
  };
  // R4A-08, R4C-14: tonight's numbers come from the shared night (party.js recap) plus the songs you sang on this phone.
  // shortcut: the phone's own Advance the line isn't in the shared story, so those turns don't count; upgrade when the
  // phone and the TV share live state.
  function tonight() {
    var r = D.recap(st.moment), m = D.at(st.moment), mine = st.myNight || [], who = {};
    // The finale's own song (Sam's Valerie) ends the night: it counts with party.js's final number (finale.now.cheers),
    // the same the TV's T-12 and Admin use, whether or not this phone played it through
    var fin = st.moment === 'finale' && m.now && m.now.who === D.me ? m.now : null;
    if (fin) mine = mine.filter(function (x) { return x.song !== fin.song; }).concat([{ song: fin.song, cheers: fin.cheers, with: fin.with || null }]);
    m.sung.forEach(function (e) { who[e.who] = 1; if (e.with) who[e.with] = 1; });
    var songs = r.songs, cheers = r.cheers, loud = r.loud ? { song: r.loud.song, cheers: r.loud.cheers, who: r.loud.who } : null;
    mine.forEach(function (x) { songs++; cheers += x.cheers; who[D.me] = 1; if (x.with) who[x.with] = 1; if (!loud || x.cheers > loud.cheers) loud = { song: x.song, cheers: x.cheers, who: D.me }; });
    var best = mine.reduce(function (b, x) { return !b || x.cheers > b.cheers ? x : b; }, null);
    return { songs: songs, singers: Object.keys(who).length, people: st.here.length, cheers: cheers, loud: loud, mine: mine, best: best, duet: mine.filter(function (x) { return x.with; })[0] || null };
  }
  SCR.night = function () {
    if (st.loadAll) return page('Your night', slowLine('Loading your night') + '<div aria-hidden="true" class="scard" style="--c:var(--enc-color-border-strong)"><span class="sk sk-h"></span><span class="sk sk-t"></span><span class="sk sk-s"></span></div>', { back: 'nights' });
    var cards;
    if (st.arg === 'tonight') {
      var f = tonight(), lw = f.loud ? (f.loud.who === D.me ? 'you' : person(f.loud.who).name) : '';
      cards = [['Your night', 'Tonight', esc(D.party), 'var(--enc-color-accent-primary)']];
      cards.push(f.mine.length ? ['You sang', f.mine.length + ' song' + (f.mine.length === 1 ? '' : 's'), f.mine.map(function (x) { return esc(S[x.song].t); }).join(' · '), 'var(--enc-color-accent-add)'] : ['You sang', 'Not this time', 'You cheered the room on instead', 'var(--enc-color-accent-add)']);
      if (f.best) cards.push(f.best.cheers ? ['The room cheered', peopleN(f.best.cheers), 'for ' + esc(S[f.best.song].t), 'var(--enc-color-accent-cheer)'] : ['The room heard you', 'Thanks for singing', esc(S[f.best.song].t), 'var(--enc-color-accent-cheer)']);
      if (f.duet) cards.push(['You sang with', esc(person(f.duet.with).name), esc(S[f.duet.song].t), 'var(--enc-color-accent-late)']); // only when there was a duet
      if (f.loud) cards.push(['The night\'s loudest', esc(S[f.loud.song].t), esc(lw.replace(/^./, function (c) { return c.toUpperCase(); })) + ' · ' + peopleN(f.loud.cheers) + ' cheered · ' + f.singers + ' singers, ' + f.people + ' here', 'var(--enc-color-accent-primary)']);
      return recapPage('Tonight', cards, 'you');
    }
    var n = st.nights.find(function (x) { return x.id === st.arg; });
    if (!n) return SCR.notfound();
    cards = [
      ['Your night', esc(n.date), esc(n.place), 'var(--enc-color-accent-primary)'],
      ['You sang', n.songs.length + ' song' + (n.songs.length === 1 ? '' : 's'), n.songs.map(function (k) { return esc(S[k].t); }).join(' · '), 'var(--enc-color-accent-add)'],
      ['The room cheered', n.cheers + ' times', 'Most for ' + esc(S[n.best].t), 'var(--enc-color-accent-cheer)']
    ];
    if (n.with) cards.push(['You sang with', esc(person(n.with).name), 'A duet that night', 'var(--enc-color-accent-late)']);
    cards.push(['The room\'s top song', esc(n.top), n.singers + ' singers that night', 'var(--enc-color-accent-primary)']);
    return recapPage(esc(n.date), cards, 'nights');
  };
  function recapPage(title, cards, back) {
    var body = '<div class="story rail" data-scroll="story" aria-label="Recap cards, swipe for more">' + cards.map(function (c, i) {
      return '<article class="scard" style="--c:' + c[3] + '" aria-label="Card ' + (i + 1) + ' of ' + cards.length + '"><span class="small">' + c[0] + '</span><b><span class="neon" data-t="' + c[1].replace(/"/g, '') + '" style="--glow:' + c[3] + '">' + c[1] + '</span></b><span class="muted">' + c[2] + '</span><span class="dots" aria-hidden="true">' + cards.map(function (x, j) { return '<i' + (j === i ? ' class="on"' : '') + '></i>'; }).join('') + '</span></article>';
    }).join('') + '</div><p class="small muted">Swipe for more cards.</p>' +
      '<div class="go stick"><button class="btn btn-primary btn-block" data-act="savePic">' + ic('check') + 'Save picture</button></div>';
    return page(title, body, { back: back });
  }
  SCR.phone = function () {
    var canBuzz = !!navigator.vibrate;
    var body = setgroup('Your turn', [setrow({ key: 'buzz', type: 'switch', label: 'Buzz when I\'m next', hint: canBuzz ? 'A soft buzz two songs before, a strong one when you\'re next' : 'This phone can\'t buzz, so we light up the screen instead', on: st.set.buzz && canBuzz, off: !canBuzz })]) +
      setgroup('Seeing', [
        setrow({ key: 'bigtext', type: 'switch', act: 'bigText', label: 'Bigger text', hint: 'Every screen at 130%. Also on You.', on: bigPref() }),
        setrow({ key: 'rm', type: 'switch', label: 'Reduce motion', hint: 'No flicker, glow pulses or sliding. Colours still change with the night.', on: st.set.rm }),
        setrow({ key: 'biglyr', type: 'switch', label: 'Bigger lyrics on my phone', hint: 'The line you\'re singing gets much larger', on: st.set.biglyr })
      ]) + '<div class="lyr' + (st.set.biglyr ? ' big' : '') + '" aria-hidden="true"><span class="cap">' + ic('music') + 'Preview</span><p class="cur">' + esc(D.lyrics[0]) + '</p></div>';
    return page('Phone settings', body);
  };
  SCR.help = function () {
    var sec = function (k, ico, t, h, inner) { return '<details class="detr"><summary class="setr"><svg class="si" aria-hidden="true"><use href="#i-' + ico + '"/></svg><span class="tx"><b>' + t + '</b><small>' + h + '</small></span><span class="end"><svg class="chev" aria-hidden="true"><use href="#i-back"/></svg></span></summary><div class="detb">' + inner + '</div></details>'; };
    var body = '<div class="setgrp"><h3>Help</h3><div class="setcard">' +
      sec('how', 'info', 'How Encore works', 'Three steps', '<ol class="steps3"><li><b>Pick a song.</b> It goes in your songs.</li><li><b>Wait your turn.</b> Turns go round fairly, one song each. We buzz you.</li><li><b>Sing.</b> The words are on the TV. Everyone else cheers.</li></ol>') +
      sec('priv', 'user', 'Privacy', 'What we keep', '<p>Your name, colour and songs are only on the box this party plays from, in this room. If you keep your account, your playlists and nights are kept there too. Nothing goes to the internet except online song searches.</p>') +
      sec('cred', 'heart', 'Credits', 'Who made what', '<ul>' + D.credits.map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('') + '</ul>') + '</div></div>' +
      setgroup('About', [setrow({ key: 'ver', type: 'info', icon: 'settings', label: 'Version', value: esc(D.version) }), setrow({ key: 'room', type: 'info', icon: 'qr', label: 'Room code', value: D.roomCodeShown, code: true }), adminRow()]);
    return page('Help and about', body);
  };

  /* ---------- Later (P2 stubs: G-38, G-39) */
  SCR.later = function () {
    var w = st.arg === 'wishlist';
    if (st.arg === 'preview') return '<div class="bd"><div class="top"><button class="ibtn" data-act="back" aria-label="Back to Discover">' + ic('back') + '</button><h2 class="big">Song preview</h2></div><div class="later"><span class="plate">Later</span><h3>Hear 10 seconds first</h3><p class="muted">A short clip on your phone only, higher or lower and with or without the guide voice, before you add a song. It needs audio clips on the box, so it comes later. It was in the Song sheet; it moved here so the sheet stays about adding.</p></div></div>' + nowbar();
    var body = '<div class="later"><span class="plate">Later</span><h3>' + (w ? 'Ask the room for a song' : 'Browse by mood, decade or genre') + '</h3>' +
      '<p class="muted">' + (w ? '“Someone sing this”: you suggest a song and anyone can take it. This needs a shared wishlist on the box, so it comes later.' : 'Rows like Feel-good, Big ballads, the 80s or Country. Encore\'s songs don\'t carry enough tags yet, so the host would tag them by hand first. Until then, tonight\'s crates do this job.') + '</p>' +
      (w ? '<div class="songcard ghost" aria-hidden="true">' + art(S['purple-rain']) + '<div><b>Purple Rain</b><span>Wished by Ruth · Anyone?</span></div></div>' : '<div class="btiles ghost" aria-hidden="true">' + D.moods.slice(0, 4).map(function (m) { return '<span class="btile" style="--c:' + m.c + '">' + ic(m.icon) + '<b>' + m.label + '</b></span>'; }).join('') + '</div>') + '</div>' +
      '<button class="btn btn-ghost btn-block" data-go="crates">' + ic('host') + 'See tonight\'s crates</button>';
    return '<div class="bd"><div class="top"><button class="ibtn" data-act="back" aria-label="Back to Discover">' + ic('back') + '</button><h2 class="big">' + (w ? 'Song wishlist' : 'Moods and decades') + '</h2></div>' + body + '</div>' + nowbar();
  };

  /* ---------- Host on the phone: opt-in host (C-22 to C-25), the admin door, lyric reports */
  var nowHM = function () { var d = new Date(); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); };
  // C-22 Take host: becoming host locks nothing by itself (owner decision 2)
  OV.takehost = function () {
    var close = '<button class="btn btn-quiet btn-block" data-act="close">Not now</button>';
    if (st.role === 'other') {
      var h = esc(hostName()), n = lockN();
      return sheetHTML({ key: 'th', label: h + ' is the host', title: h + ' is the host', sub: 'One host per room', body: '<div class="lockplate">' + ic('lock') + '<span><b>' + (n ? h + ' locked ' + n + ' room control' + (n === 1 ? '' : 's') : 'Nothing is locked') + '</b>Everything else is open to everyone. ' + h + ' can hand host to you, or stop being host.</span></div>',
        foot: '<button class="btn btn-primary btn-block" data-act="askHost" data-arg="host">' + ic('people') + 'Ask ' + h + '</button>' + close });
    }
    if (isHost()) return sheetHTML({ key: 'th', label: 'You\'re the host', title: 'You\'re the host', body: '<p class="muted">You\'ve been the host since ' + st.hostSince + '. Lock controls, hand over or stop on Host controls.</p>', foot: '<button class="btn btn-primary btn-block" data-go="host">' + ic('host') + 'Open Host controls</button>' + close });
    var body = '<p class="muted">Being the host locks nothing by itself. On Host controls you lock room controls one at a time, or all at once, so only you can change them.</p>' +
      '<div class="sumrows"><p>' + ic('check') + '<span><b>Everyone can still</b> pick songs, sing, cheer, and move or skip their own songs.</span></p>' +
      '<p>' + ic('lock') + '<span><b>You choose what to lock:</b> skip, the line, the TV look and more.</span></p>' +
      '<p>' + ic('people') + '<span><b>Hand it over</b> or stop being host any time.</span></p></div>' +
      '<p class="small muted">If your phone goes quiet for ' + st.set.grace + ' min, your locks lift and everyone can change things again.</p>';
    return sheetHTML({ key: 'th', label: 'Take host', title: 'Take host?', body: body, foot: '<button class="btn btn-primary btn-block" data-act="takeHost">' + ic('host') + 'Take host</button>' + close });
  };
  // C-23 Host controls: one lock switch per room control, plus Lock everything; hand over; stop being host
  SCR.host = function () {
    if (st.role === 'other') { var h = esc(hostName()); return page('Host controls', '<div class="lockplate" role="status">' + ic('lock') + '<span><b>' + h + ' is the host</b>Only the host sees these switches. ' + h + ' can hand host to you.</span><button class="btn btn-ghost mini" data-act="askHost" data-arg="host">Ask ' + h + '</button></div>', { back: 'control' }); }
    if (!isHost()) return page('Host controls', '<div class="hint">' + ic('info') + '<span><b>Nobody is the host.</b> Everyone can change every room control. Take host to lock some of them.</span></div><button class="btn btn-primary btn-block" data-go="takehost">' + ic('host') + 'Take host</button>', { back: 'control' });
    var n = lockN(), ho = st.handTo;
    var body = '<div class="okplate" role="status">' + ic('host') + '<span><b>You\'re the host.</b> Since ' + st.hostSince + '. ' + (n ? n + ' of ' + CTL.length + ' room controls locked: only you can change ' + (n === 1 ? 'it' : 'them') + '.' : 'Nothing is locked: everyone can change everything.') + '</span></div>';
    if (ho) body += '<div class="warnplate" role="status">' + ic('clock') + '<span style="flex:1"><b>Waiting for ' + esc(person(ho.id).name) + ' to accept.</b> The invite expires in 2 min. You stay the host until they say yes.</span><button class="btn btn-quiet mini" data-act="handCancel">Cancel</button></div>';
    // R4B-16: Hand over and Stop being host sit right under the card. The line lives in the drawer, so it isn't repeated here.
    body += setgroup('Host', [
      setrow({ key: 'h-hand', type: 'link', icon: 'people', label: 'Hand over host', hint: ho ? 'An invite is waiting for an answer' : 'They get an invite to accept or decline', go: 'handto', dis: !!ho }),
      setrow({ key: 'h-stop', type: 'link', icon: 'close', label: 'Stop being host', hint: 'Every lock lifts and room controls open to everyone', go: 'confirm/stophost', danger: true })
    ]);
    body += setgroup('Lock room controls', [setrow({ key: 'lk-all', type: 'switch', act: 'lockAll', label: 'Lock everything', hint: 'Every room control below, in one go', on: st.lockAll })].concat(CTL.map(function (c) {
      return setrow({ key: 'lk-' + c[0], type: 'switch', act: 'lock', arg: c[0], label: c[1], hint: st.lockAll ? 'Locked by Lock everything' : c[2], on: st.lockAll || !!st.locks[c[0]], off: st.lockAll });
    })), 'Guests still see a locked control, with a lock and “Ask ' + esc(st.me.name) + '”. It\'s a friendly “please don\'t touch”, not a password.');
    body += setgroup('The line', [setrow({ key: 'h-line', type: 'link', icon: 'queue', label: 'The line', hint: 'Move, play next or remove songs', go: 'now/line', value: st.queue.length + ' waiting' })]);
    return page('Host controls', body, { back: 'control', badge: HOSTB });
  };
  // C-25 from the host's side: pick who gets the invite
  OV.handto = function () {
    var list = pplList('here').filter(function (k) { return k !== 'me'; });
    var body = '<p class="muted">They get an invite on their phone. Nothing changes until they accept, and it expires after 2 min.</p><div class="whoq" role="group" aria-label="New host">' + list.map(function (k) { return '<button class="pick" data-act="handTo" data-arg="' + k + '">' + pchip(k) + '<small style="margin-left:auto">here</small></button>'; }).join('') + '</div>';
    return sheetHTML({ key: 'hand', size: 'tall', label: 'Hand over host', title: 'Hand over host', sub: 'Your locks stay as they are', body: body });
  };
  // C-25 Become host? The person being handed host accepts or declines; it expires after 2 min.
  OV.becomehost = function () {
    var v = st.invite, ok = '<button class="btn btn-primary btn-block" data-act="close">' + ic('check') + 'OK</button>';
    if (!v) return sheetHTML({ key: 'bh', label: 'No host invite', title: 'No host invite right now', body: '<p class="muted">When the host hands host to you, the invite shows up here.</p>', foot: ok });
    var f = esc(person(v.from).name);
    if (v.left <= 0) return sheetHTML({ key: 'bh', label: 'Invite expired', title: 'This invite expired', body: '<div class="warnplate">' + ic('clock') + '<span><b>2 minutes passed.</b> ' + f + ' is still the host and has been told you didn\'t answer.</span></div>', foot: ok });
    var n = lockN();
    var body = '<div class="chiprow">' + chip(v.from, { lg: true }) + '</div><p class="bigq">' + f + ' wants to make you the host</p>' +
      '<div class="sumrows"><p>' + ic('lock') + '<span><b>' + (n ? f + ' locked ' + n + ' control' + (n === 1 ? '' : 's') : 'Nothing is locked') + '</b> right now. You can change that on Host controls.</span></p>' +
      '<p>' + ic('mic') + '<span>You still pick, sing and cheer like everyone else.</span></p></div>' +
      '<p class="small muted">Expires in <b class="num" id="bhT">' + mmss(v.left) + '</b>. No answer counts as no thanks.</p>';
    return sheetHTML({ key: 'bh', label: 'Become host?', title: 'Become the host?', sub: 'An invite from ' + f, body: body,
      foot: '<button class="btn btn-primary btn-block" data-act="hostYes">' + ic('host') + 'Accept</button><button class="btn btn-quiet btn-block" data-act="hostNo">No thanks</button>' });
  };
  // C-24 on a control: who to ask. Your own songs still work.
  OV.locked = function (k) {
    k = k === 'quiet' ? 'skip' : PAGECTL[k] || k; var lab = CTLN[k] || 'This', ok = '<button class="btn btn-quiet btn-block" data-act="close">OK</button>';
    if (!locked(k)) return sheetHTML({ key: 'lk', label: lab + ' is open', title: lab + ' is open', body: '<div class="okplate" role="status">' + ic('check') + '<span><b>Anyone can change this now.</b> ' + (st.role === 'other' ? esc(hostName()) + ' hasn\'t locked it.' : 'Nobody is the host.') + '</span></div>', foot: ok });
    var h = esc(hostName()), q = st.quiet;
    // R2-17: say it once. The title names the lock, one line says who and what still works, then Ask.
    var body = '<p>' + h + ' locked it. Your own songs still work.</p>' +
      (q ? '<div class="warnplate" role="status">' + ic('clock') + '<span><b>' + h + '\'s phone is quiet.</b> If it stays quiet, this opens to everyone in <b class="num">' + q.left + ' min</b>.</span></div>' : '');
    return sheetHTML({ key: 'lk', label: lab + ' is locked', title: lab + ' is locked', body: body, foot: '<button class="btn btn-primary btn-block" data-act="askHost" data-arg="' + k + '">' + ic('people') + 'Ask ' + h + '</button>' + ok });
  };
  // The admin door (A-04's guest-facing panel). Admin isn't reachable through the room any more.
  var MOVED = { library: ['The library', 'A-11'], songfix: ['Fixing a song', 'A-12'], storage: ['Storage', 'A-13'], joining: ['Joining and network', 'A-14'], making: ['Song making', 'A-07 to A-10'], access: ['The host key', 'A-05'], tags: ['Tagging songs', 'A-22'], merge: ['Accounts', 'A-17'], 'host-door': ['The host link', 'A-04'] };
  function adminRow() { return setrow({ key: 'adm', type: 'link', icon: 'info', label: 'Server admin', hint: 'For ' + esc(adminWho()) + ': song makers, library, storage', go: 'admin' }); }
  OV.admin = function (arg) {
    var mv = MOVED[arg];
    var body = (mv ? '<div class="hint">' + ic('info') + '<span><b>' + mv[0] + ' moved to the admin area.</b> It changes the box for every room, so it lives with the admin now.</span></div>' : '') +
      '<div class="lockp">' + ic('host').replace('<svg', '<svg class="big"') + '<h3>This is for ' + esc(adminWho()) + '</h3><p class="muted">It runs the box for every room: song makers, the library, storage, the network and accounts. It needs the admin key. You don\'t need it to sing.</p></div>' +
      '<details class="how"><summary>Where\'s my admin key?</summary><ol><li>Each time Encore starts, its log prints an <b>Admin link</b>. Open it on this phone and you\'re in.</li><li>Lost it? On the box, run <code>docker compose logs core | grep "Admin link"</code>.</li><li>Logs gone? Restart Encore. It prints a new link, and phones already signed in stay signed in.</li></ol></details>';
    return sheetHTML({ key: 'adm', label: 'Server admin', title: 'Server admin', body: body, foot: '<a class="btn btn-primary btn-block" href="../admin/?guest">' + ic('host') + 'Open the admin area</a><button class="btn btn-quiet btn-block" data-act="close">Back to the party</button>' });
  };
  // Report a lyrics problem (owner decision 3: fixing lyrics is admin-only)
  var REASONS = [['words', 'The words are wrong'], ['timing', 'The words come early or late'], ['version', 'Wrong song or version'], ['other', 'Something else']];
  OV.report = function (id) {
    var s = S[id] || S.valerie; if (!st.rep || st.rep.song !== s.id) st.rep = { song: s.id, reason: null, note: '', sent: false, err: false };
    var r = st.rep;
    if (r.sent) return sheetHTML({ key: 'rep', label: 'Sent to the admin', title: 'Sent to the admin', sub: esc(s.t) + ' · ' + esc(s.a), body: '<div class="okplate" role="status">' + ic('check') + '<span><b>Thanks. It\'s on the admin\'s list.</b> The box\'s admin fixes lyrics in the library, so the song is right in every room.</span></div><p class="small muted">Tonight it plays as it is.</p>', foot: '<button class="btn btn-primary btn-block" data-act="close">' + ic('check') + 'Done</button>' });
    var body = '<p class="muted">The box\'s admin fixes lyrics, for every room. Say what\'s off.</p><div class="whoq" role="radiogroup" aria-label="What\'s wrong">' + REASONS.map(function (x) {
      return '<button class="pick" role="radio" data-act="repWhy" data-arg="' + x[0] + '" aria-checked="' + (r.reason === x[0]) + '"><span style="flex:1;min-width:0"><b>' + x[1] + '</b></span><span class="ck">' + ic('check') + '</span></button>';
    }).join('') + '</div>' +
      '<div class="field"><label for="repnote">A note for the admin <small>if you like</small></label><textarea class="inp" id="repnote" maxlength="140" rows="2" placeholder="Like: line 2 says hole, not whole" aria-describedby="repH">' + esc(r.note) + '</textarea><span class="help" id="repH">Up to 140 letters. The admin sees your name with it.</span></div>' +
      (r.err ? '<div class="errplate" role="alert">' + ic('alert') + '<span><b>Couldn\'t send</b>Your note is still here. Try again.</span></div>' : '');
    return sheetHTML({ key: 'rep', size: 'tall', label: 'Report a lyrics problem', title: 'Report a lyrics problem', sub: esc(s.t) + ' · ' + esc(s.a), body: body,
      foot: '<button class="btn btn-primary btn-block" data-act="repSend"' + (r.reason ? '' : ' disabled') + '>' + ic('check') + (r.err ? 'Try again' : 'Send to the admin') + '</button>' + (r.reason ? '' : '<p class="reason">Pick what\'s wrong first.</p>') });
  };
  function chkMeta(id) { return D.checks.find(function (d) { return d.id === id; }); }
  function chkRow(c, o) {
    var m = chkMeta(c.id), s = c.state;
    var pill = { ready: '<span class="tag ok">' + ic('check') + 'Ready</span>', not: '<span class="tag no">' + ic('alert') + 'Not ready</span>', you: '<span class="tag warn">' + ic('info') + 'Needs you</span>', checking: '<span class="tag info"><span class="spin sm" aria-hidden="true"></span>Checking…</span>', skip: '<span class="tag">' + ic('clock') + 'Skipped tonight</span>' }[s];
    var line = s === 'ready' ? m.ok : s === 'skip' ? 'Skipped for tonight. ' + m.not : m.not;
    if (c.id === 'tv' && st.tvDown) line = m.down; // R4C-17
    if (st.asked[c.id] && s === 'not') line += ' Asked ' + esc(adminName() || 'the box\'s admin') + ' at ' + st.asked[c.id] + '.'; // R4B-08: asking doesn't fix it
    if (st.hidden[c.id] && s === 'not') line = 'Hidden on your phone. ' + line;
    if (offline() && st.checkedAt) line += ' Last checked ' + st.checkedAt + '.'; // R4C-07: while reconnecting, the checks are as they were
    var acts = '';
    if (s === 'you') acts = '<button class="btn btn-ok mini" data-act="chk" data-arg="' + c.id + '|ready">' + ic('check') + 'Yes, I heard it</button><button class="btn btn-quiet mini" data-act="chk" data-arg="' + c.id + '|fix">No, play it again</button>';
    // Owner decision 1: a box warning can be hidden on this phone by anyone; hiding it for the room takes the host
    // (or the box's admin, in Admin), whatever the locks say. The room's state stays Not ready until the box is fixed.
    else if (s === 'not' && m.box) acts = (st.asked[c.id] ? '' : '<button class="btn btn-ghost mini" data-act="askAdmin" data-arg="' + c.id + '">' + ic('people') + 'Ask ' + esc(adminName() || 'the box\'s admin') + '</button>') +
      (m.hard ? '' : isHost() ? '<button class="btn btn-quiet mini" data-act="chk" data-arg="' + c.id + '|skip">Skip for tonight</button>' : st.hidden[c.id] ? '<button class="btn btn-quiet mini" data-act="unhide" data-arg="' + c.id + '">Show it again</button>' : '<button class="btn btn-quiet mini" data-act="hideMine" data-arg="' + c.id + '">Hide on my phone</button>');
    else if (s === 'not') acts = '<button class="btn btn-ghost mini" data-act="chk" data-arg="' + c.id + '|fix">' + m.fix + '</button>' + (m.hard ? '' : '<button class="btn btn-quiet mini" data-act="chk" data-arg="' + c.id + '|skip">Skip for tonight</button>');
    var more = o && o.area && m.area && (s === 'not' || s === 'you' || s === 'skip') ? '<a class="chkmore" href="#' + m.area + '" data-go="' + m.area + '">Open ' + m.areaName + '</a>' : '';
    // F13: the outcome leads; the technical reason waits under Details
    var why = m.box && s !== 'ready' ? '<p class="small muted boxjob">' + ic('info') + '<span>This is the box\'s job, so ' + esc(adminWho()) + ' fixes it.</span></p>' : m.detail && s !== 'ready' ? '<details class="how chkd"><summary>Details</summary><p class="small muted">' + m.detail + '</p></details>' : '';
    return '<div class="chk ' + s + (offline() ? ' stale' : '') + (st.hidden[c.id] && s === 'not' ? ' mute' : '') + '" data-chk="' + c.id + '"><div class="chkh">' + pill + '<b>' + m.name + '</b></div><p class="small muted">' + line + '</p>' + (acts ? '<div class="twin">' + acts + '</div>' : '') + why + more + '</div>';
  }
  var hardOk = function () { return st.checks.every(function (c) { return !chkMeta(c.id).hard || c.state === 'ready'; }); };
  // H-03 and H-04 (F11): no separate wizard or checklist page. #setup and #checklist open Room settings (C-01).
  // C-05 Behind the lyrics
  SCR.behind = function () {
    var opts = [['beat', 'Song colours', 'The song\'s colours, pulsing on the beat'], ['one', 'One colour', 'A calm wash in the night\'s colour'], ['viz', 'Visualizer', 'Bars that move with the music']];
    var body = '<p class="muted">Pick by picture. The TV changes as you tap.</p><div class="pics" role="group" aria-label="Behind the lyrics">' + opts.map(function (o) {
      var on = st.set.behind === o[0];
      return '<button class="pic" data-act="setc" data-arg="behind|' + o[0] + '" aria-pressed="' + on + '"><span class="tvp ' + o[0] + '" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><span class="lyl"><b></b><b></b></span></span><span class="pict"><b>' + (on ? ic('check') : '') + o[1] + '</b><small>' + o[2] + '</small></span></button>';
    }).join('') + '</div>' + (st.saved === 'behind' ? '<p class="saved" role="status">' + ic('check') + 'Saved · on the TV now</p>' : '') +
      setgroup('With the night', [setrow({ key: 'dimlate', type: 'switch', label: 'Dim at late night', hint: 'Softer and slower after the switch to late night', on: st.set.dimlate })]);
    return page('Behind the lyrics', body, { back: 'control' });
  };
  // C-02 Turns: "Who can skip" lives here
  SCR.turns = function () {
    var body = setgroup('Skipping', [setrow({ key: 'skip', type: 'choice', label: 'Who can skip a song', hint: { singer: 'Only the singer can end their own song', all: 'Anyone can skip from their Now bar, with Undo' }[st.set.skip], value: st.set.skip, opts: [['all', 'Anyone'], ['singer', 'Only the singer']] })]) +
      setgroup('Fair turns', [setrow({ key: 'limit', type: 'choice', label: 'Songs per guest', hint: 'How many songs each guest can line up', value: st.set.limit, opts: [['3', '3'], ['5', '5'], ['none', 'No limit']] })]) +
      setgroup('Quiet phones', [setrow({ key: 'grace', type: 'choice', label: 'Skip a quiet phone after', hint: 'A guest whose phone is quiet this long moves later. A quiet host\'s locks lift too.', value: st.set.grace, opts: [['2', '2 min'], ['5', '5 min'], ['10', '10 min']] })]);
    return page('Turns', body, { back: 'control' });
  };
  // H-05's sheet: Room controls, open to everyone. A locked control keeps its place with a lock (C-24).
  function gate(k, html, label, icon) { return locked(k) ? '<button class="btn btn-quiet btn-block lk" data-go="locked/' + k + '">' + ic('lock') + '<span>' + label + '</span><span class="lkn">Locked</span></button>' : html; }
  function hostRow() {
    if (isHost()) return setrow({ key: 'hc', type: 'link', icon: 'host', label: 'Host controls', hint: lockN() ? lockN() + ' locked · hand over, stop being host' : 'Nothing locked yet · lock controls, hand over', go: 'host', value: HOSTB });
    if (st.role === 'other') return setrow({ key: 'hc', type: 'link', icon: 'lock', label: esc(hostName()) + ' is the host', hint: (lockN() ? lockN() + ' room control' + (lockN() === 1 ? '' : 's') + ' locked' : 'Nothing locked') + (st.quiet ? ' · phone quiet' : ''), go: 'takehost' });
    return setrow({ key: 'hc', type: 'link', icon: 'host', label: 'Take host', hint: 'Nobody is the host: everyone can change everything', go: 'takehost' });
  }
  OV.hostrow = function (id) {
    var i = st.queue.findIndex(function (e) { return e.id === id; }), e = st.queue[i];
    if (!e) return sheetHTML({ key: 'hr', label: 'Gone', title: 'That song has left the line', body: '<p class="muted">It may have just been sung or removed.</p>', foot: '<button class="btn btn-ghost btn-block" data-go="line">Back to the line</button>' });
    var s = S[songOf(e)], mine = isMine(e), pid = e.mine ? 'me' : e.who;
    var body = '<div class="chiprow">' + chip(pid) + (e.with ? chip(e.with) : '') + '<span class="small muted">' + ordT(i + 1) + ' in line</span></div><div class="hacts">' +
      '<button class="btn btn-ghost btn-block" data-act="hplay" data-arg="' + id + '"' + (i === 0 ? ' disabled' : '') + '>' + ic('play') + 'Play next</button>' +
      '<button class="btn btn-ghost btn-block danger" data-act="hremove" data-arg="' + id + '">' + ic('close') + 'Remove from line</button>' +
      (mine ? '' : gate('people', '<button class="btn btn-quiet btn-block danger" data-go="confirm/rmperson:' + pid + '">' + ic('people') + 'Remove ' + esc(person(pid).name) + ' from the room</button>', 'Remove ' + esc(person(pid).name) + ' from the room')) + '</div>' +
      '<p class="small muted">' + (mine ? 'This is your own song.' : esc(person(pid).name) + '\'s phone is told, and the TV names who did it. Each one has Undo.') + '</p>';
    return sheetHTML({ key: 'hr', label: 'Options for ' + s.t, title: esc(s.t), sub: esc(names(e)), body: body });
  };
  OV.feature = function () {
    var body = st.crates.length ? '<div class="btiles">' + st.crates.map(function (c, i) {
      var r = readyCount(c), on = st.featured === c.id, few = r < 3;
      return '<button class="btile" style="--c:' + TILEC[i % 4] + '" data-act="feature" data-arg="' + c.id + '" aria-pressed="' + on + '"' + (few ? ' disabled' : '') + '>' + ic(on ? 'check' : 'host') + '<b>' + esc(c.name) + '</b><small>' + (on ? 'Featured · on every phone now' : few ? 'Needs 3 ready songs' : r + ' ready') + '</small></button>';
    }).join('') + '</div>' : '<div class="empty"><h3>No crates yet</h3><p>Make one in a minute: start from Duets, Warm-up, Belters or Last call.</p><button class="btn btn-primary" data-go="host-crates">' + ic('plus') + 'Make a crate</button></div>';
    body += '<p class="small muted">First on every phone and on the TV.</p>';
    return sheetHTML({ key: 'feat', label: 'Feature a crate', title: 'Feature a crate', sub: st.featured ? 'Now: ' + esc(crateById(st.featured).name) : 'None featured', body: body,
      foot: '<button class="btn btn-quiet btn-block" data-go="host-crates">' + ic('settings') + 'Edit crates</button>' + (st.featured ? '<button class="btn btn-quiet btn-block" data-act="feature" data-arg="">Stop featuring</button>' : '') });
  };
  // C-12 to C-14: crates, on anyone's phone (flow 14)
  SCR['host-crates'] = function () {
    var body = st.crates.length ? '<div class="btiles">' + st.crates.map(function (c, i) {
      return '<button class="btile" style="--c:' + TILEC[i % 4] + '" data-go="crate-edit/' + c.id + '">' + ic(st.featured === c.id ? 'star' : 'host') + '<b>' + esc(c.name) + '</b><small>' + c.songs.length + ' songs' + (st.featured === c.id ? ' · Featured' : c.hidden ? ' · Hidden' : readyCount(c) < 3 ? ' · Guests can\'t see it yet' : '') + '</small></button>';
    }).join('') + '</div>' : '<div class="empty"><h3>Start from a starter</h3><p>Pick one and add songs. Guests see it once it has 3 ready songs.</p><div class="chips">' + ['Duets', 'Warm-up', 'Belters', 'Last call'].map(function (x) { return '<button class="chip" data-act="newCrate" data-arg="' + x + '">' + ic('plus') + x + '</button>'; }).join('') + '</div></div>';
    body += '<button class="btn btn-ghost btn-block" data-act="newCrate" data-arg="">' + ic('plus') + 'New crate</button>';
    return page('Crates', body, { back: 'control' });
  };
  SCR['crate-edit'] = function () {
    var c = crateById(st.arg); if (!c) return SCR.notfound();
    var r = readyCount(c);
    var body = '<div class="field"><label for="crname">Name</label><input class="inp" id="crname" maxlength="24" value="' + esc(c.name) + '"></div>' +
      (r < 3 ? '<div class="warnplate">' + ic('info') + '<span><b>Add at least 3 ready songs.</b> Guests don\'t see this crate yet (' + r + ' ready).</span></div>' : '') +
      '<button class="btn btn-primary btn-block" data-go="addsongs/' + c.id + '">' + ic('plus') + 'Add songs</button>' +
      '<section class="grp"><div class="lbl"><h3>Songs</h3><span class="small muted">Drag to reorder</span></div><div class="rows" data-sort="cr:' + c.id + '">' + (c.songs.length ? c.songs.map(function (k, i) {
        var s = S[k];
        return '<div class="plrow sortable" data-item="' + k + '"><button class="hdl" data-handle="' + k + '" aria-label="Reorder ' + esc(s.t) + '. Use the arrow keys, or drag">' + ic('drag') + '</button><div class="srow' + (s.ready === 'cant' ? ' cant' : '') + '"><span class="open" style="cursor:default">' + art(s) + '<span class="tx"><b>' + esc(s.t) + '</b><span class="ar">' + esc(s.a) + '</span><span class="tags">' + tagsFor(s, 1) + '</span></span></span></div><button class="hdl" data-act="crRemove" data-arg="' + c.id + '|' + k + '" aria-label="Remove ' + esc(s.t) + ' from ' + esc(c.name) + '">' + ic('close') + '</button></div>';
      }).join('') : '<div class="empty"><p>No songs yet. Add from search or the history shelves.</p></div>') + '</div></section>' +
      setgroup('Show it', [
        setrow({ key: 'cr-f', type: 'switch', act: 'crFeat', arg: c.id, label: 'Feature it', hint: 'First on every phone and on the TV', on: st.featured === c.id, off: r < 3 }),
        setrow({ key: 'cr-h', type: 'switch', act: 'crHide', arg: c.id, label: 'Hide from guests', hint: 'Keep it for later without deleting it', on: !!c.hidden }),
        setrow({ key: 'cr-p', type: 'choice', act: 'crPhase', label: 'Feature by itself at', hint: 'When the night reaches this phase', value: c.id + '~' + (c.phase || 'none'), opts: [['none', 'Never'], ['warmup', 'Warm-up'], ['peak', 'Peak'], ['late', 'Late']].map(function (x) { return [c.id + '~' + x[0], x[1]]; }) })
      ]) +
      '<button class="btn btn-quiet btn-block danger" data-go="confirm/delcrate:' + c.id + '">' + ic('close') + 'Delete crate</button>';
    return page(esc(c.name), body, { back: 'host-crates' });
  };
  OV.addsongs = function (id) {
    var c = crateById(id); if (!c) return '';
    var sel = st.pick && st.pick.id === id ? st.pick : (st.pick = { id: id, sel: [], q: '' });
    var q = sel.q.trim().toLowerCase();
    var pool = q ? ALL().filter(function (s) { return (s.t + ' ' + s.a).toLowerCase().indexOf(q) >= 0; }) : historyList('room').concat(historyList('tonight').filter(function (s) { return !s.sung; }));
    pool = pool.filter(function (s, i, a) { return a.indexOf(s) === i && c.songs.indexOf(s.id) < 0; });
    var body = '<label class="sfield">' + ic('search') + '<input id="crq" type="search" autocomplete="off" aria-label="Search songs to add" placeholder="Song or artist" value="' + esc(sel.q) + '"></label>' +
      '<p class="grp-h">' + (q ? 'Matches' : 'The room loves and sung tonight') + '</p><div class="whoq" id="crres" role="group" aria-label="Songs to add">' + pool.slice(0, 12).map(function (s) {
        var on = sel.sel.indexOf(s.id) >= 0;
        return '<button class="pick" data-act="crTick" data-arg="' + s.id + '" aria-pressed="' + on + '">' + art(s) + '<span style="flex:1;min-width:0"><b>' + esc(s.t) + '</b><small style="display:block">' + esc(s.a) + (s.ready !== 'ready' ? ' · ' + (s.ready === 'prep' ? 'needs prep' : 'can\'t make tonight') : '') + '</small></span><span class="ck">' + ic('check') + '</span></button>';
      }).join('') + (pool.length ? '' : '<p class="muted">No songs match. Try the artist\'s name.</p>') + '</div>';
    var n = sel.sel.length;
    return sheetHTML({ key: 'as', size: 'tall', label: 'Add songs to ' + c.name, title: 'Add songs to ' + esc(c.name), body: body, foot: '<button class="btn btn-primary btn-block" data-act="crAdd" data-arg="' + id + '"' + (n ? '' : ' disabled') + '>' + ic('plus') + (n ? 'Add ' + n + ' song' + (n === 1 ? '' : 's') : 'Tick songs to add') + '</button>' });
  };
  // C-09 Add a screen: uses the QR block
  OV.addscreen = function () {
    var ok = st.scrState === 'ok';
    var body = '<p class="muted">Scan this on the other TV or tablet.</p>' + qrblock({ cap: 'Screen code', code: 'TV-2', url: 'encore.local/PINE42/tv', wait: 'Waiting for the screen…', state: ok ? 'ok' : 'wait', okText: 'Kitchen tablet is on' }) +
      (ok ? '<p class="small muted">Choose what it shows in Screens.</p>' : '');
    return sheetHTML({ key: 'scr', label: 'Add a screen', title: 'Add a screen', body: body, foot: '<button class="btn btn-primary btn-block" data-act="close">' + ic('check') + 'Done</button>' });
  };

  /* ============================================================ Room settings (C-01 to C-14, C-22 to C-25) and S-10
   * Open to everyone (roles-and-admin §4.1). Every page uses the same shell (page), the Settings row (component 13) and the shared confirm (S-06).
   * The setup checks (st.checks) are the one source of truth. Box checks (joining, song making, space) are the admin's: guests see Ready / Not ready and "Ask the box's admin".
   * C-15 to C-21 moved to the admin area (../admin/); their old routes open the "This is for the box's admin" panel. */
  var CRS = { control: 1, checklist: 1, turns: 1, behind: 1, 'host-crates': 1, 'crate-edit': 1, output: 1, 'tv-lyrics': 1, 'tv-screen': 1, phases: 1, screens: 1, people: 1, person: 1, host: 1 };
  var CRUP = { 'crate-edit': 'host-crates', person: 'people', checklist: 'control' };
  var HOSTB = '<span class="hl">HOST</span>';
  var PHN = { warmup: 'Warm-up', peak: 'Peak', late: 'Late night' };
  var OUTN = { tv: 'TV speakers', bar: 'soundbar', box: 'box\'s speaker' }; // R4C-08: "the box", never "the machine"
  function crFresh() {
    return {
      out: 'tv', guide: 'low', intro: 'short', test: null,
      lyr: { style: 'fill', size: 'bigger', font: 'sign', caps: 'as', lines: '1', nudge: 0 },
      ons: { progress: true, next: 'end', cheers: true, qr: 'between', code: true },
      peakAt: 22 * 60, lateAt: 24 * 60 + 30, phaseSince: '22:05',
      screens: [{ id: 'tv', name: 'Living room TV', shows: 'all', sync: true, main: true }, { id: 'kit', name: 'Kitchen tablet', shows: 'next', sync: false, behind: 0.8 }], fixing: null,
      ppl: { alex: { here: true, kept: true, joined: '20:41', sung: 3 }, sam: { here: true, kept: false, joined: '22:02', sung: 0 }, theo:
 { here: true, kept: true, joined: '20:55', sung: 2 }, jo: { here: true, kept: false, joined: '21:02', sung: 1 }, priya: { here: true, kept: true, joined: '21:10', sung: 2, phones: 2 }, mina: { here: true, kept: false, joined: '21:31', sung: 0 }, kai: { here: true, kept: true, joined: '21:48', sung: 1 }, ruth: { here: true, kept: true, joined: '20:58', sung: 1, away: 12 } },
      secure: false
    };
  }
  var cs = function (id) { var c = st.checks.find(function (x) { return x.id === id; }); return c ? c.state : 'ready'; };
  var isBad = function (c) { return c.state === 'not' || c.state === 'you'; };
  var stTag = function (id, okText) {
    var s = cs(id);
    return s === 'not' ? '<span class="tag no">' + ic('alert') + 'Not ready</span>' : s === 'you' ? '<span class="tag warn">' + ic('info') + 'Needs you</span>' : s === 'skip' ? '<span class="tag">' + ic('clock') + 'Skipped</span>' : s === 'checking' ? '<span class="tag info">Checking…</span>' : (okText || '');
  };
  function crGet(k) { var p = k.slice(3).split('.'), o = st.cr; for (var i = 0; i < p.length - 1; i++) o = o[p[i]]; return [o, p[p.length - 1]]; }
  var crv = function (k) { var r = crGet(k); return r[0][r[1]]; };
  // Settings rows bound to st.cr ('cr-<path>')
  var crCh = function (k, label, hint, opts) { return setrow({ key: k, type: 'choice', act: 'crset', label: label, hint: hint, value: String(crv(k)), opts: opts }); };
  var crSw = function (k, label, hint, off) { return setrow({ key: k, type: 'switch', act: 'crtog', arg: k, label: label, hint: hint, on: !!crv(k), off: off }); };
  var hm = function (m) { m = ((m % 1440) + 1440) % 1440; return ('0' + Math.floor(m / 60)).slice(-2) + ':' + ('0' + (m % 60)).slice(-2); };
  var hostPage = function (title, body, back) { return page(title, body, { back: back || 'control' }); };

  // The list of every Room settings area. In the hub (phone, tablet) and in the left column (wide). A locked area says so.
  function crAreas(cur, nav) {
    var top = CRUP[cur] || cur, c = st.cr, left = warnCount();
    var R = function (o, k) { o.type = 'link'; if (k && locked(k)) o.value = '<span class="tag">' + ic('lock') + 'Locked</span>'; var h = setrow(o); return o.go.split('/')[0] === top ? h.replace('<a class="setr', '<a aria-current="page" class="setr cur') : h; };
    var off = c.screens.filter(function (x) { return !x.sync; }).length, here = pplList('here').length;
    var out = '';
    if (nav) out += setgroup('Tonight', [R({ key: 'a-hub', icon: 'check', label: 'Ready for tonight', hint: left ? 'Each check with its fix' : 'Every check is ready', go: 'control', value: left ? '<span class="tag warn">' + left + ' to fix</span>' : '<span class="tag ok">' + ic('check') + 'Ready</span>' })]);
    out += setgroup('Host', [hostRow().replace('class="setr', 'class="setr' + (top === 'host' ? ' cur" aria-current="page' : ''))]);
    out += setgroup('The party', [
      R({ key: 'a-turns', icon: 'queue', label: 'Turns', hint: 'Who can skip, songs per guest, quiet phones', go: 'turns', value: { singer: 'Only the singer', all: 'Anyone' }[st.set.skip] }, 'turns'),
      R({ key: 'a-ph', icon: 'moon', label: 'Night phases', hint: st.set.auto ? 'Switch on their own, with a prompt first' : 'Auto paused: pick one', go: 'phases', value: PHN[st.phase] }, 'phases'),
      R({ key: 'a-ppl', icon: 'people', label: 'People in the room', hint: 'Who\'s here and away; remove someone', go: 'people', value: here + ' here' + (pplList('away').length ? ', ' + pplList('away').length + ' away' : '') }, 'people'),
      R({ key: 'a-cr', icon: 'host', label: 'Crates', hint: 'Make, edit and feature collections', go: 'host-crates', value: String(st.crates.length) }, 'crates')
    ]);
    out += setgroup('The TV', [
      R({ key: 'a-lyr', icon: 'mic', label: 'TV look: lyrics', hint: 'Size, style and timing of the words', go: 'tv-lyrics' }, 'tv'),
      R({ key: 'a-beh', icon: 'bolt', label: 'Behind the lyrics', hint: 'What the TV shows behind the words', go: 'behind', value: { beat: 'Song colours', one: 'One colour', viz: 'Visualizer' }[st.set.behind] }, 'tv'),
      R({ key: 'a-ons', icon: 'qr', label: 'On screen', hint: 'Progress, who\'s next, cheers, join QR', go: 'tv-screen' }, 'tv'),
      R({ key: 'a-snd', icon: 'guide', label: 'Sound and output', hint: 'Where sound plays, test sound', go: 'output', value: stTag('sound', esc(OUTN[c.out].replace(/^./, function (x) { return x.toUpperCase(); }))) }, 'tv'),
      R({ key: 'a-scr', icon: 'browse', label: 'Screens', hint: 'The TV and extra screens', go: 'screens', value: stTag('tv', off ? '<span class="tag warn">' + ic('alert') + off + ' out of sync</span>' : String(c.screens.length)) }, 'screens')
    ]);
    out += setgroup('Tonight\'s moments', [
      R({ key: 'a-feat', icon: 'star', label: 'Feature a crate', hint: 'Top of every phone and on the TV', go: 'feature', value: st.featured ? esc(crateById(st.featured).name) : 'None' }, 'crates'),
      R({ key: 'a-end', icon: 'moon', label: 'End the night', hint: 'TV finale, then everyone gets their night', go: 'confirm/endnight', danger: true }, 'night')
    ]);
    out += setgroup('The box', [adminRow()], 'The song library, fixing lyrics, storage, network and song making are the box\'s admin\'s, in their own area.');
    return '<div class="crareas">' + out + '</div>';
  }

  // C-01 Room settings: who can change things, the room's setup checklist, one clear next step, and a door to every area
  function hostCard() {
    if (st.role === 'other') { var h = esc(hostName()), n = lockN(); return '<div class="lockplate hcard" role="status">' + ic('lock') + '<span><b>' + h + ' is the host</b>' + (st.quiet ? h + '\'s phone is quiet: locks lift in ' + st.quiet.left + ' min. ' : '') + (n ? (st.lockAll ? h + ' locked every room control. Ready for tonight stays open: anyone can run its checks or ask the box\'s admin.' : 'Locked: ' + CTL.filter(function (c) { return st.locks[c[0]]; }).map(function (c) { return c[1].toLowerCase(); }).join(', ') + '. Everything else is open.') : 'Nothing is locked: everyone can still change everything.') + '</span><button class="btn btn-ghost mini" data-act="askHost" data-arg="host">Ask ' + h + '</button></div>'; }
    if (isHost()) return '<a class="ctl-next hcard" href="#host" data-go="host">' + ic('host') + '<span><b>You\'re the host</b><small>' + (lockN() ? lockN() + ' locked · open Host controls' : 'Nothing locked yet · open Host controls') + '</small></span>' + ic('back') + '</a>';
    return '<div class="hint hcard">' + ic('people') + '<span style="flex:1"><b>No host: everyone can change these.</b> Every change has Undo, and the TV says who did it.</span><button class="btn btn-ghost mini" data-go="takehost">Take host</button></div>';
  }
  SCR.control = function () {
    var left = warnCount(), body = hostCard();
    if (!st.started) {
      body += left ? '<div class="nextstep"><button class="btn btn-primary btn-block tall" data-act="toFix">' + ic('alert') + 'Ready for tonight: ' + left + ' to fix</button>' +
        (hardOk() ? '<button class="btn btn-quiet btn-block" data-act="startParty">' + ic('mic') + 'Start the party anyway</button><p class="reason">The TV and joining are ready, so guests can come in. The rest can wait.</p>' : '<p class="reason">The TV and <b>Phones can join</b> must be ready before guests can come in.</p>') + '</div>'
        : '<div class="nextstep"><button class="btn btn-primary btn-block tall" data-act="startParty">' + ic('mic') + 'Start the party</button><p class="reason">Every check is ready. The TV will show the join QR.</p></div>';
    } else {
      body += left ? '<button class="ctl-next warn" data-act="toFix">' + ic('alert') + '<span><b>Ready for tonight: ' + left + ' to fix</b><small>The party is on. Fix these when you can.</small></span>' + ic('back') + '</button>'
        : '<div class="okplate" role="status">' + ic('check') + '<span><b>The party\'s on.</b> Every check is ready.</span></div>';
    }
    // F11: the one setup list. Before the party, the problems come first and the ready checks fold away.
    var bad = st.checks.filter(function (c) { return c.state !== 'ready'; }), ok = st.checks.filter(function (c) { return c.state === 'ready'; });
    var rows = !st.started && bad.length ? bad.map(function (c) { return chkRow(c, { area: true }); }).join('') + (ok.length ? '<details class="okfold"><summary>' + ic('check') + ok.length + ' ready</summary><div class="chks compact">' + ok.map(function (c) { return chkRow(c, { area: true }); }).join('') + '</div></details>' : '')
      : st.checks.map(function (c) { return chkRow(c, { area: true }); }).join('');
    var okw = (st.started || !bad.length) && ok.length ? '<details class="okfold okw"><summary>' + ic('check') + ok.length + ' ready</summary></details>' : '';
    body += '<section class="grp" aria-labelledby="chkh"><div class="lbl"><h3 id="chkh">Ready for tonight</h3><span class="small muted">' + (st.started ? 'Checks keep running all night' : 'Only the TV and joining must be ready') + '</span></div><div class="chks compact">' + rows + '</div>' + okw + '</section>';
    body += '<div class="hub-areas">' + crAreas('control', false) + '</div>';
    // With the area list on the left (wide), this page is "Ready for tonight"; on its own (phone, tablet) it's the hub. CSS picks one.
    return hostPage('<span class="t-hub">Room settings</span><span class="t-split">Ready for tonight</span>', body, 'you');

  };

  // C-03 Sound and output
  SCR.output = function () {
    var c = st.cr, s = cs('sound'), where = OUTN[c.out], test;
    if (c.test === 'playing') test = '<div class="chk checking"><p class="live" role="status"><span class="spin sm" aria-hidden="true"></span>Playing a short chime on the ' + where + '…</p></div>';
    else if (c.test === 'ask') test = '<div class="chk you" role="group" aria-labelledby="hearq"><div class="chkh"><span class="tag warn">' + ic('info') + 'Needs you</span><b id="hearq">Did you hear it?</b></div><p class="small muted">A short chime just played on the ' + where + '.</p><div class="twin"><button class="btn btn-ok mini" data-act="sndYes">' + ic('check') + 'Yes, I heard it</button><button class="btn btn-quiet mini" data-act="sndNo">No sound</button></div></div>';
    else if (c.test === 'no') test = '<div class="errplate" role="alert">' + ic('alert') + '<span><b>No sound on the ' + where + '</b>Check the TV isn\'t muted and its volume is up. If the TV uses a soundbar, pick Soundbar below. Then play it again.</span></div><button class="btn btn-primary btn-block" data-act="sndPlay">' + ic('play') + 'Play the test sound again</button>';
    else if (s === 'ready') test = '<div class="okplate">' + ic('check') + '<span><b>Sound works.</b> You heard the test chime on the ' + where + '.</span></div><button class="btn btn-ghost btn-block" data-act="sndPlay">' + ic('play') + 'Play a test sound</button>';
    else test = '<div class="warnplate">' + ic('info') + '<span><b>Not checked yet.</b> Play a short chime and say if you heard it. This is the only check that needs you.</span></div><button class="btn btn-primary btn-block" data-act="sndPlay">' + ic('play') + 'Play a test sound</button>';
    var body = '<section class="grp" aria-labelledby="sndt"><div class="lbl"><h3 id="sndt">Test sound</h3>' + stTag('sound', '<span class="tag ok">' + ic('check') + 'Ready</span>') + '</div>' + test + '</section>' +
      setgroup('Output', [crCh('cr-out', 'Where sound plays', 'Pick the one plugged into the box', [['tv', 'TV'], ['bar', 'Soundbar'], ['box', 'The box']])]) +
      setgroup('Every song', [
        crCh('cr-guide', 'Guide voice to start with', 'The singer\'s voice, quietly under theirs. Each singer can change it.', [['off', 'Off'], ['low', 'Low'], ['high', 'High']]),
        crCh('cr-intro', 'Song intro', 'How long the music plays before the first words', [['short', 'Short'], ['full', 'Full']])
      ]);
    return hostPage('Sound and output', body);
  };

  // A small picture of the TV: the lyric stage with the current settings (C-04, C-16)
  function tvLyrics(o) {
    o = o || {}; var L = st.cr.lyr, lines = o.lines || D.lyrics.slice(0, 4), n = +L.lines, sung = o.sung || 0.55;
    var cur = lines[1] || lines[0], cut = Math.round(cur.length * sung), sp = cur.lastIndexOf(' ', cut); cut = sp > 0 ? sp : cut;
    var cap = function (t) { return esc(L.caps === 'caps' ? t.toUpperCase() : t); };
    var curH = L.style === 'line' ? '<span class="sg">' + cap(cur) + '</span>' : L.style === 'bounce' ? cap(cur.slice(0, cut)) + '<span class="dot" aria-hidden="true"></span>' + cap(cur.slice(cut)) : '<span class="sg">' + cap(cur.slice(0, cut)) + '</span>' + cap(cur.slice(cut));
    return '<figure class="tvbig sz-' + L.size + ' ft-' + L.font + ' st-' + L.style + '" style="--c:' + col(5) + '"><figcaption class="vh">Preview of the TV</figcaption>' +
      '<span class="tvwho">' + chip('priya') + '</span><div class="tvlines">' + (n >= 1 ? '<p class="dim">' + cap(lines[0]) + '</p>' : '') + '<p class="now">' + curH + '</p>' + (n >= 1 ? '<p class="dim">' + cap(lines[2]) + '</p>' : '') + (n >= 2 ? '<p class="dim">' + cap(lines[3]) + '</p>' : '') + '</div>' +
      (o.nudge != null ? '<span class="tvnote">' + nudgeText(o.nudge) + '</span>' : '') + '</figure>';
  }
  var nudgeText = function (n) { n = Math.round(n * 10) / 10; return n === 0 ? 'Words right on time' : 'Words ' + Math.abs(n).toFixed(1) + ' s ' + (n > 0 ? 'later' : 'earlier'); };
  // C-04 TV look: lyrics
  SCR['tv-lyrics'] = function () {
    var L = st.cr.lyr;
    var styles = [['fill', 'Fill in colour', 'Sung words fill with the singer\'s colour'], ['bounce', 'Bouncing dot', 'A dot hops over each word'], ['line', 'Whole line', 'The line lights up at once']];
    var body = '<p class="muted">Pick by picture. The preview is the TV, and the TV changes as you tap.</p><div class="tvstick">' + tvLyrics() + '</div>' +
      (st.saved && /^cr-lyr/.test(st.saved) ? '<p class="saved" role="status">' + ic('check') + 'Saved · on the TV now</p>' : '') +
      '<section class="grp" aria-labelledby="lyst"><div class="lbl"><h3 id="lyst">How the words light up</h3></div><div class="pics" role="group" aria-labelledby="lyst">' + styles.map(function (x) {
        var on = L.style === x[0];
        return '<button class="pic" data-act="crset" data-arg="cr-lyr.style|' + x[0] + '" aria-pressed="' + on + '"><span class="lpic ' + x[0] + '" aria-hidden="true"><b></b><b></b><b></b></span><span class="pict"><b>' + (on ? ic('check') : '') + x[1] + '</b><small>' + x[2] + '</small></span></button>';
      }).join('') + '</div></section>' +
      setgroup('The words', [
        crCh('cr-lyr.size', 'Size', 'Bigger reads from the back of the room', [['big', 'Big'], ['bigger', 'Bigger'], ['huge', 'Huge']]),
        crCh('cr-lyr.font', 'Letters', 'Sign is the night\'s neon lettering', [['sign', 'Sign'], ['plain', 'Plain']]),
        crCh('cr-lyr.caps', 'Letter case', 'Capitals are easier to read but shout a little', [['as', 'As written'], ['caps', 'CAPITALS']]),
        crCh('cr-lyr.lines', 'Lines around the one you sing', 'More lines help people who don\'t know the song', [['0', 'None'], ['1', 'One each side'], ['2', 'One before, two after']])
      ]) +
      '<section class="grp" aria-labelledby="lytm"><div class="lbl"><h3 id="lytm">Timing for every song</h3></div><div class="stepper"><button data-act="lyrNudge" data-arg="-1" aria-label="Words earlier"' + (L.nudge <= -1 ? ' disabled' : '') + '>' + ic('minus') + '</button><div class="v" aria-live="polite">Timing<b class="num">' + (L.nudge > 0 ? '+' : L.nudge < 0 ? '−' : '') + Math.abs(L.nudge).toFixed(1) + ' s</b><span>' + nudgeText(L.nudge) + '</span></div><button data-act="lyrNudge" data-arg="1" aria-label="Words later"' + (L.nudge >= 1 ? ' disabled' : '') + '>' + ic('plus') + '</button></div><p class="small muted">If one song is off, report it from its Song sheet.</p></section>';
    return hostPage('TV look: lyrics', body);
  };

  // C-06 TV look: on screen
  SCR['tv-screen'] = function () {
    var O = st.cr.ons;
    var prev = '<figure class="tvbig tvons sz-big" style="--c:' + col(5) + '"><figcaption class="vh">Preview of the TV</figcaption><span class="tvwho">' + chip('priya') + '</span><div class="tvlines"><p class="now"><span class="sg">Every light in the room</span> is on you now</p></div>' +
      (O.next !== 'off' ? '<span class="tvnext">Next: ' + chip('jo') + '</span>' : '') + (O.cheers ? '<span class="tvcheer">' + ic('clap') + '12 cheers</span>' : '') +
      (O.qr !== 'off' ? '<span class="tvqr">' + ic('qr') + (O.code ? '<b>' + D.roomCodeShown + '</b>' : '') + '</span>' : O.code ? '<span class="tvqr"><b>' + D.roomCodeShown + '</b></span>' : '') + (O.progress ? '<span class="tvprog" aria-hidden="true"><i></i></span>' : '') + '</figure>';
    var body = '<p class="muted">What the TV shows around the words. Fewer things on screen keeps the lyrics first.</p><div class="tvstick">' + prev + '</div>' +
      setgroup('During a song', [
        crSw('cr-ons.progress', 'Progress bar', 'A thin line along the bottom shows how long is left'),
        crCh('cr-ons.next', 'Who sings next', 'Near the end keeps the screen calm until it matters', [['end', 'Near the end'], ['always', 'Always'], ['off', 'Off']]),
        crSw('cr-ons.cheers', 'Cheers on the TV', 'Cheers float up in the sender\'s colour')
      ]) +
      setgroup('Joining', [
        crCh('cr-ons.qr', 'Join QR', 'Between songs it shows big; during a song it hides', [['between', 'Between songs'], ['always', 'Always'], ['off', 'Off']]),
        crSw('cr-ons.code', 'Room code', 'For phones that can\'t scan: ' + D.roomCodeShown)
      ]);
    return hostPage('TV look: on screen', body);
  };

  // C-07 Night phases
  SCR.phases = function () {
    var auto = st.set.auto, c = st.cr, nxt = st.phase === 'warmup' ? 'Peak around ' + hm(c.peakAt) : st.phase === 'peak' ? 'Late night around ' + hm(c.lateAt) : 'Late night is the last one';
    var body = '<div class="phnow"><span class="lab2">Right now</span><b class="neon" data-t="' + PHN[st.phase] + '">' + PHN[st.phase] + '</b><small>Since ' + c.phaseSince + ' · ' + (auto ? 'next: ' + nxt : 'stays until you pick another') + '</small></div>' +
      setgroup('How phases change', [setrow({ key: 'phmode', type: 'choice', act: 'phMode', label: 'Switch phases', hint: auto ? 'On their own: you\'re asked first, and no answer in 1 min switches anyway' : 'Only when you choose', value: auto ? 'auto' : 'manual', opts: [['auto', 'On their own'], ['manual', 'When I choose']] })]) +
      (auto ? '' : '<div class="warnplate" role="status">' + ic('clock') + '<span style="flex:1"><b>Auto paused.</b> The night stays in ' + PHN[st.phase] + ' until you pick another.</span><button class="btn btn-quiet mini" data-act="phMode" data-arg="phmode|auto">Turn auto back on</button></div>') +
      '<section class="grp" aria-labelledby="phpk"><div class="lbl"><h3 id="phpk">Pick a phase now</h3><span class="small muted">Changes between songs</span></div><div class="phpick" role="group" aria-labelledby="phpk">' + [['warmup', 'star', 'Gentle, big join QR'], ['peak', 'flame', 'Bold, anthems first'], ['late', 'moon', 'Softer, dimmer TV']].map(function (x) {
        var on = st.phase === x[0];
        return '<button class="phb ' + x[0] + '" data-act="phPick" data-arg="' + x[0] + '" aria-pressed="' + on + '">' + ic(on ? 'check' : x[1]) + '<b>' + PHN[x[0]] + '</b><small>' + x[2] + '</small></button>';
      }).join('') + '</div><p class="small muted">Picking one turns the automatic switch off.</p></section>' +
      '<section class="grp" aria-labelledby="phtm"><div class="lbl"><h3 id="phtm">Times</h3><span class="small muted">' + (auto ? 'Rough times; the room\'s energy decides' : 'Used when auto is on') + '</span></div><div class="setcard">' +
      [['peakAt', 'Peak from'], ['lateAt', 'Late night from']].map(function (x) {
        return '<div class="setr"><span class="tx"><b id="lb-' + x[0] + '">' + x[1] + '</b><small>About ' + hm(c[x[0]]) + '</small></span><span class="end"><span class="tstep" role="group" aria-labelledby="lb-' + x[0] + '"><button class="ibtn" data-act="phTime" data-arg="' + x[0] + '|-30" aria-label="' + x[1] + ' 30 minutes earlier">' + ic('minus') + '</button><b class="num">' + hm(c[x[0]]) + '</b><button class="ibtn" data-act="phTime" data-arg="' + x[0] + '|30" aria-label="' + x[1] + ' 30 minutes later">' + ic('plus') + '</button></span></span></div>';
      }).join('') + '</div></section>';
    return hostPage('Night phases', body);
  };

  // C-08 Screens
  var SHOWN = { all: 'Everything', next: 'Up next board', words: 'Words only' };
  SCR.screens = function () {
    var c = st.cr, tvBad = cs('tv') === 'not';
    var cards = c.screens.map(function (x) {
      var fixing = c.fixing === x.id, bad = x.main ? tvBad : !x.sync, down = x.main && st.tvDown;
      var tag = down ? '<span class="tag warn">' + ic('wifi') + 'Reconnecting</span>' : x.main && tvBad ? '<span class="tag no">' + ic('alert') + 'Not connected</span>' : fixing ? '<span class="tag info">Syncing…</span>' : x.sync ? '<span class="tag ok">' + ic('check') + 'In sync</span>' : '<span class="tag warn">' + ic('alert') + 'Out of sync</span>';
      // R4C-17, R4C-18: the TV has no pointer, so its fixes live here. A dropped TV is reloaded from a phone.
      var fix = down ? '<div class="setfix"><p class="small">The TV lost its connection. The line still works. Reload it from here; it comes back on the same screen.</p><button class="btn btn-ghost mini" data-act="tvReload">' + ic('restart') + 'Reload the TV</button></div>'
        : x.main && tvBad ? '<div class="setfix"><p class="small">Open encore.local/tv on the TV. It shows a 4-digit code to type here.</p><button class="btn btn-ghost mini" data-act="chk" data-arg="tv|fix">Pair the TV</button></div>'
        : !x.sync && !fixing ? '<div class="setfix"><p class="small">' + x.behind.toFixed(1) + ' s behind the TV, so words land late. Fix lines it up again.</p><button class="btn btn-ghost mini" data-act="scrFix" data-arg="' + x.id + '">' + ic('restart') + 'Fix</button></div>' : '';
      return '<div class="setcard' + (bad ? ' bad' : '') + '">' + setrow({ key: 'scr-' + x.id, type: 'link', icon: x.main ? 'browse' : 'qr', label: esc(x.name) + (x.main ? ' <span class="tag">Main</span>' : ''), hint: 'Shows: ' + SHOWN[x.shows], go: 'screen/' + x.id, value: tag }) + fix + '</div>';
    }).join('');
    var body = '<p class="muted">Every screen showing the party. Tap one to rename it or pick what it shows.</p><div class="scrlist">' + cards + '</div>' +
      (c.screens.length === 1 ? '<div class="empty"><h3>Only the TV</h3><p>Add a tablet in the kitchen for the Up next board, or a second TV for the words.</p></div>' : '') +
      // R4C-18: a screen taken out tonight can be let back in from a phone (the TV's "Open again" isn't pressable)
      (c.gone && c.gone.length ? setgroup('Taken out tonight', c.gone.map(function (x) { return '<div class="setr"><span class="tx"><b>' + esc(x.name) + '</b><small>It shows the join page until someone lets it back in</small></span><span class="end"><button class="btn btn-ghost mini" data-act="scrBack" data-arg="' + x.id + '">Let it back in</button></span></div>'; })) : '') +
      '<div class="go stick"><button class="btn btn-primary btn-block" data-go="addscreen">' + ic('plus') + 'Add a screen</button></div>';
    return hostPage('Screens', body);
  };
  OV.screen = function (id) {
    var x = st.cr.screens.find(function (s) { return s.id === id; });
    if (!x) return sheetHTML({ key: 'scr1', label: 'Screen gone', title: 'That screen was removed', body: '<p class="muted">It may have just been taken off.</p>', foot: '<button class="btn btn-ghost btn-block" data-go="screens">Back to screens</button>' });
    var body = '<div class="field"><label for="scrnm">Name</label><input class="inp" id="scrnm" maxlength="24" autocomplete="off" value="' + esc(x.name) + '"><span class="help">The name you see here. Guests don\'t see it.</span></div>' +
      '<div class="setcard">' + setrow({ key: 'scr-shows', type: 'choice', act: 'scrShows', label: 'What it shows', hint: { all: 'Lyrics, who\'s singing and the join QR', next: 'The line and who\'s next, big', words: 'Only the lyrics, for a second room' }[x.shows], value: id + '~' + x.shows, opts: [['all', 'Everything'], ['next', 'Up next'], ['words', 'Words only']].map(function (o) { return [id + '~' + o[0], o[1]]; }) }) + '</div>' +
      (x.main ? '<p class="small muted">The main TV plays the sound. It can\'t be removed; pair another TV to replace it.</p>' : '<button class="btn btn-quiet btn-block danger" data-act="scrRemove" data-arg="' + id + '">' + ic('close') + 'Remove this screen</button>');
    return sheetHTML({ key: 'scr1', label: x.name, title: esc(x.name), sub: SHOWN[x.shows], body: body, foot: '<button class="btn btn-primary btn-block" data-act="scrSave" data-arg="' + id + '">' + ic('check') + 'Save name</button>' });
  };

  // C-10 People and C-11 Person: the room part only. Kept accounts, resets and merges moved to Admin (A-17, A-18).
  function pinfo(id) { if (id === 'me') return { id: 'me', name: st.me.name || 'You', slot: st.me.slot, me: true, here: true, joined: '22:02', sung: st.mySung.length }; var p = person(id), k = st.cr.ppl[id]; return p && k ? Object.assign({ id: id, name: p.name, slot: p.slot }, k) : null; }
  function pplList(kind) {
    var p = st.cr.ppl;
    // Sam is "me" here: 7 here and 1 away, the TV's 8
    if (kind === 'here') return ['me'].concat(Object.keys(p).filter(function (k) { return p[k].here && !p[k].away && k !== D.me; }));
    return Object.keys(p).filter(function (k) { return p[k].here && p[k].away; });
  }
  var pchip = function (id, lg) { var x = pinfo(id), h = id === 'me' ? isHost() : st.role === 'other' && id === st.hostId; return '<span class="singer' + (lg ? ' lg' : '') + '" style="--c:' + col(x.slot) + '"><i aria-hidden="true">' + esc(x.name.charAt(0).toUpperCase()) + '</i><span>' + esc(x.me ? x.name + ' (you)' : x.name) + '</span>' + (h ? '<b class="hl">HOST</b>' : '') + '</span>'; };
  function personRow(id) {
    var x = pinfo(id), where = x.me ? 'You' + (isHost() ? ' · the host' : '') : x.away ? 'Away · phone quiet ' + x.away + ' min' : 'Here since ' + x.joined;
    return setrow({ key: 'p-' + id, type: 'link', label: pchip(id), hint: where + ' · ' + x.sung + ' song' + (x.sung === 1 ? '' : 's') + ' tonight', go: 'person/' + id });
  }
  SCR.people = function () {
    var here = pplList('here'), away = pplList('away');
    if (st.arg === 'empty') here = ['me'], away = [];
    var body = '<p class="muted">Everyone in the room tonight. Open a person to remove them' + (isHost() ? ' or make them the host' : '') + '. Each removal has Undo.</p>';
    body += here.length === 1 && !away.length ? '<div class="empty"><h3>Only you so far</h3><p>Guests appear here as they join. The TV shows the join QR between songs.</p><button class="btn btn-ghost" data-go="addscreen">' + ic('qr') + 'Show the join code</button></div>' : '';
    body += setgroup('Here (' + here.length + ')', here.map(personRow));
    if (away.length) body += setgroup('Away (' + away.length + ')', away.map(personRow), 'Their songs wait. They\'re moved later if they\'re not back when it\'s their turn.');
    return hostPage('People in the room', body);
  };
  SCR.person = function () {
    var id = st.arg, x = pinfo(id); if (!x) return SCR.notfound();
    var facts = [
      setrow({ key: 'pf-w', type: 'info', label: 'Tonight', value: x.me ? (isHost() ? 'Hosting' : 'Here') : x.away ? 'Away ' + x.away + ' min' : 'Here since ' + x.joined }),
      setrow({ key: 'pf-s', type: 'info', label: 'Songs tonight', value: String(x.sung) })
    ];
    var acts = [];
    if (x.me) acts.push(hostRow());
    else {
      if (isHost()) acts.push(setrow({ key: 'pa-h', type: 'link', icon: 'host', label: 'Make host', hint: 'They get an invite to accept or decline', act: 'handTo', arg: id, dis: !!st.handTo }));
      acts.push(setrow({ key: 'pa-r', type: 'link', icon: 'close', label: 'Remove from the room', hint: 'Their songs come out of the line. They can join again. Undo for 5 seconds.', go: 'confirm/rmguest:' + id, danger: true }));
    }
    var body = '<div class="mehead">' + pchip(id, true) + '</div>' + setgroup('About', facts) + setgroup(x.me ? 'You' : 'Actions', acts, x.me ? '' : 'The TV names who removed them. Accounts are the box\'s admin\'s.');
    return hostPage(esc(x.name), body, 'people');
  };
  function heldSongs() { var out = st.picks.filter(function (p) { return p.status === 'prep'; }).map(function (p) { return { s: S[p.song], who: 'me' }; }); st.queue.forEach(function (e) { if (!e.mine && e.song && S[e.song].ready === 'prep') out.push({ s: S[e.song], who: e.who }); }); if (!out.length) out.push({ s: S.superstition, who: 'kai' }); return out; }

  // S-10 Can't make songs right now (everyone; starting the song maker is the box's admin's)
  SCR.cantmake = function () {
    var on = cs('make') === 'ready', held = heldSongs();
    var body = on ? '<div class="okplate" role="status">' + ic('check') + '<span><b>Songs can be made again.</b> The held songs are being made now. About 2 min each.</span></div>'
      : '<div class="warnplate" role="status">' + ic('info') + '<span><b>New songs can\'t be made right now.</b> Ready songs still play, and the line keeps moving.</span></div>';
    body += '<section class="grp" aria-labelledby="hld"><div class="lbl"><h3 id="hld">' + (on ? 'Being made' : 'Held until it\'s back') + '</h3></div><div class="rows">' + held.map(function (h) {
      return '<div class="librow">' + art(h.s) + '<span class="tx"><b>' + esc(h.s.t) + '</b><span class="ar">' + (h.who === 'me' ? 'Your song' : esc(person(h.who).name) + '\'s song') + '</span><span class="tags"><span class="tag ' + (on ? 'info' : 'warn') + '">' + (on ? 'Being made' : 'Held: keeps its place') + '</span></span></span></div>';
    }).join('') + '</div></section>' +
      (on ? '' : '<p class="small muted">' + esc(adminTold()) + ' They can start it again.</p>') +
      '<div class="go stick"><button class="btn btn-primary btn-block" data-act="seeReady">' + ic('music') + 'See songs that are ready</button></div>';
    return page('Can\'t make songs right now', body, { back: 'discover' });
  };

  /* Shared confirm (S-06) for Room settings' risky actions */
  Object.assign(CONF, {
    rmguest: { t: 'Remove from the room?', b: '', y: 'Remove', icon: 'close' },
    stophost: { t: 'Stop being host?', b: 'Every lock lifts and room controls open to everyone again. The TV says so. Undo for 5 seconds.', y: 'Stop being host', icon: 'close' }
  });
  var confirmBase = OV.confirm;
  OV.confirm = function (arg) {
    var m = (arg || '').split(':'), x = m[1] && pinfo(m[1]);
    if (m[0] !== 'rmguest' || !x) return confirmBase(arg);
    var t = 'Remove ' + esc(x.name) + ' from the room?';
    return sheetHTML({ key: 'confirm', label: t, title: t, body: '<p class="muted">' + esc(x.name) + '\'s songs come out of the line and their phone says you took them out. They can join again. The TV says you did it. Undo for 5 seconds.</p>',
      foot: '<button class="btn btn-ghost btn-block danger" data-act="confirmYes" data-arg="' + esc(arg) + '">' + ic('close') + 'Remove</button><button class="btn btn-quiet btn-block" data-act="close">Cancel</button>' });
  };

  /* ---------- Shared states on the phone (S-02, S-03, S-07, S-08, S-09) */
  SCR.error = function () { return full({ icon: 'alert', tone: 'err', title: 'Something broke', text: 'Encore hit a problem on this page. Your place in the line is safe.', acts: '<button class="btn btn-primary btn-block" data-go="discover">' + ic('back') + 'Back to the room</button>' }); };
  SCR.notfound = function () { return full({ icon: 'search', title: 'That doesn\'t exist', text: 'That night, song or link isn\'t here any more. It may have been deleted.', acts: '<button class="btn btn-primary btn-block" data-go="discover">' + ic('back') + 'Back to the room</button>' }); };
  // R4C-14: the night's numbers are the shared recap's (party.js), the same the TV's T-12 shows
  function nightLine(f) { return f.songs + ' song' + (f.songs === 1 ? '' : 's') + ', ' + f.singers + ' singer' + (f.singers === 1 ? '' : 's') + ', ' + f.cheers + ' cheers from ' + f.people + ' people'; }
  function endFacts(f) {
    var you = f.mine.length ? 'You sang ' + f.mine.map(function (x) { return esc(S[x.song].t); }).join(' and ') + (f.best && f.best.cheers ? ' · ' + peopleN(f.best.cheers) + ' cheered' : '') : 'You cheered everyone on';
    return '<div class="sumrows endfacts"><p>' + ic('mic') + '<span>' + you + '</span></p><p>' + ic('people') + '<span>' + nightLine(f) + '</span></p>' +
      (f.loud ? '<p>' + ic('star') + '<span>Loudest: <b>' + esc(S[f.loud.song].t) + '</b> · ' + peopleN(f.loud.cheers) + '</span></p>' : '') + '</div>';
  }
  var nameOf = function (id) { return id === 'me' ? st.me.name : person(id) ? person(id).name : 'Someone'; };
  function actor() { return st.role === 'other' && st.hostId ? st.hostId : 'alex'; } // the Dev panel's "someone": the host if there is one
  SCR.ended = function () {
    var f = tonight();
    if (st.endedByMe) return full({ sign: 'Night saved', glow: 'var(--enc-color-accent-late)', text: nightLine(f) + '. The TV is playing the highlights, and every phone has its own night.', acts: '<button class="btn btn-primary btn-block" data-go="night/tonight">' + ic('moon') + 'See your night</button><button class="btn btn-quiet btn-block" data-act="undoEnd">Undo: keep the party going</button><p class="reason">Undo works for 1 minute.</p>' });
    // R4A-12: the end of the night shows your night inline, with one main button. R4C-15: it names who ended it.
    var by = st.endedBy || actor();
    return full({ sign: 'Party\'s over', glow: 'var(--enc-color-accent-late)', text: esc(nameOf(by)) + ' ended the night. Thanks for singing, ' + esc(st.me.name) + '.', extra: endFacts(f),
      acts: (st.set.keep ? '<button class="btn btn-primary btn-block" data-go="night/tonight">' + ic('moon') + 'See your night</button>' : '<button class="btn btn-primary btn-block" data-act="keepSongs">' + ic('heart') + 'Keep my songs</button><button class="lnk endlnk" data-go="night/tonight">See your night</button>') });
  };
  // R4C-16: name who did it (the TV names them to the room); going back to the start is the main way out
  SCR.removed = function () { return full({ icon: 'people', title: esc(nameOf(st.removedBy || actor())) + ' took you out of the room', text: 'Your songs came out of the line. Your playlists are still on this phone.', acts: '<button class="btn btn-primary btn-block" data-go="join-scan">' + ic('back') + 'Back to the start</button><button class="btn btn-quiet btn-block" data-act="joinAgain">Join again</button>' }); };
  // R4C-08: the server is "the box" in every guest string
  SCR.waking = function () { return '<div class="bd"><div class="fullmo"><span class="spin" aria-hidden="true"></span><h2 class="big">The box is starting</h2><p class="muted">The party opens in a moment. This page tries again by itself.</p><p class="vh" role="status">Waiting for the box</p></div><div aria-hidden="true">' + [1, 2].map(function () { return '<section class="grp"><div class="lbl"><span class="sk sk-h"></span></div><div class="rail">' + [1, 2, 3].map(function () { return '<div class="tile"><span class="sk sk-art"></span><span class="sk sk-t"></span></div>'; }).join('') + '</div></section>'; }).join('') + '</div></div>'; };

  /* ------------------------------------------------------------ render */
  var view, layer, panel, lastScreen = null, lastOverlay = null, lastSide = null;
  // Breakpoints come from the tokens (breakpoint.tablet, breakpoint.wide), so CSS and JS agree. WIDE.md.
  var bp = function (n) { return getComputedStyle(document.documentElement).getPropertyValue('--enc-breakpoint-' + n).trim(); };
  var WIDE = matchMedia('(min-width: ' + (bp('wide') || '64em') + ')'), PHONEW = matchMedia('(max-width: ' + (bp('tablet') || '37.5em') + ')'), COARSE = matchMedia('(pointer: coarse)');
  function isWide() { return WIDE.matches; }
  // Where the drawer lives right now: the side panel on a wide screen, the bottom sheet otherwise
  function drawerEl() { return st.side && isWide() && !panel.hidden ? panel : layer; }
  var NONB = { 'join-full': 1, 'join-scan': 1, 'join-code': 1, 'join-name': 1, 'join-colour': 1, 'join-finding': 1, 'join-ended': 1, 'join-back': 1, upnow: 1, singing: 1, error: 1, notfound: 1, ended: 1, removed: 1, waking: 1 };
  function render() {
    if (dragging || barDrag || (swipe && swipe.on)) { pendingRender = true; return; }
    if (st.joined && !st.overlay && !NONB[st.screen]) hintCheck();
    var keep = {};
    $$('[data-scroll]').forEach(function (el) { keep[el.dataset.scroll] = [el.scrollTop, el.scrollLeft]; });
    var fx = document.activeElement, fkey = fx && (fx.id || (fx.dataset && fx.dataset.act ? fx.dataset.act + '|' + (fx.dataset.arg || '') : null));
    var freshScr = st.screen !== lastScreen;
    html.classList.toggle('bigtext', bigText());
    var out = SCR[st.screen] ? SCR[st.screen](freshScr) : SCR.discover(freshScr);
    var sec = document.createElement('section');
    sec.className = 'scr on' + (st.screen === 'upnow' ? ' yu' : '') + (freshScr && lastScreen && DEEP[st.screen] ? ' push' : '');
    sec.setAttribute('aria-label', TITLES[st.screen] || st.screen);
    sec.dataset.id = st.screen;
    if (typeof out === 'object') { sec.innerHTML = out.html; if (out.go && !RM()) sec.classList.add('go'); } else sec.innerHTML = out;
    view.replaceChildren(sec);
    $('#ph').classList.toggle('nonb', !!NONB[st.screen] && !sec.querySelector('.nb'));
    pubDock();
    // overlay
    var ovKey = st.overlay ? st.overlay.type + '/' + (st.overlay.arg || '') : null;
    if (st.overlay && OV[st.overlay.type]) {
      layer.innerHTML = OV[st.overlay.type](st.overlay.arg);
      layer.hidden = false;
      layer.classList.toggle('noanim', ovKey === lastOverlay || !!st.ovSettled); st.ovSettled = false;
      sec.setAttribute('aria-hidden', 'true'); sec.inert = true;
    } else { layer.hidden = true; layer.innerHTML = ''; }
    // Wide screen: the drawer is a side panel beside the page (WIDE.md). Only on screens with the Now bar.
    var sideOn = !!st.side && isWide() && !!sec.querySelector('.nb'), sideKey = sideOn ? st.side : null;
    $('#ph').classList.toggle('sided', sideOn);
    if (sideOn) { panel.innerHTML = OV.now(st.side, true); panel.hidden = false; panel.inert = !!st.overlay; }
    else { panel.hidden = true; panel.innerHTML = ''; }
    pubDock();
    $$('[data-scroll]').forEach(function (el) { var k = keep[el.dataset.scroll]; if (k && (!freshScr || el.closest('.layer,#panel'))) { el.scrollTop = k[0]; el.scrollLeft = k[1]; } });
    if (ovKey !== lastOverlay && st.overlay) $('#toasts').replaceChildren(); // a new sheet starts clean, so no toast covers its buttons
    if (ovKey !== lastOverlay && st.overlay && st.overlay.type === 'now') {
      // the drawer opens at a section: scroll it to the top of the drawer and put focus on its heading
      var db = layer.querySelector('.dbody'), sx = layer.querySelector('[data-sec="' + st.overlay.arg + '"]'), hx = sx && sx.querySelector('h2,h3');
      if (db && sx && (!lastOverlay || lastOverlay.indexOf('now/') !== 0)) scrollPart(db, st.overlay.arg);
      if (st.overlay.arg === 'line' || st.overlay.arg === 'songs') swipePeek(layer);
      if (hx) hx.focus({ preventScroll: true });
    }
    // R4A-23: a sheet opens with focus on its title, not on the ×; the ring shows for keyboard focus only
    else if (ovKey !== lastOverlay && st.overlay) { var f = layer.querySelector('.sheet .sh h2') || layer.querySelector('.sheet .ibtn'); if (f) { if (f.tagName === 'H2') f.tabIndex = -1; f.focus({ preventScroll: true }); } }
    else if (!st.overlay && lastOverlay && lastOverlay.indexOf('now/') === 0) { var nh = sec.querySelector('.nbh'); if (nh) nh.focus({ preventScroll: true }); }
    else if (fkey) { var t = document.getElementById(fkey) || $('[data-act="' + fkey.split('|')[0] + '"][data-arg="' + (fkey.split('|')[1] || '') + '"]') || null; if (t && t.focus && !freshScr) { t.focus({ preventScroll: true }); if (t.tagName === 'INPUT' && t.setSelectionRange) { try { t.setSelectionRange(t.value.length, t.value.length); } catch (er) { /* not a text input */ } } } }
    if (freshScr && !st.overlay) { var h = sec.querySelector('h1,h2'); if (h && lastScreen) { h.tabIndex = -1; h.focus({ preventScroll: true }); } }
    // The side panel opened, or moved to another section: scroll it there and put focus on its heading. Closed: back to its button.
    if (sideKey && sideKey !== lastSide && !st.overlay) {
      var pb = panel.querySelector('.dbody'), px = panel.querySelector('[data-sec="' + sideKey + '"]'), ph2 = px && px.querySelector('h2,h3');
      if (pb && px) scrollPart(pb, sideKey);
      if (ph2) ph2.focus({ preventScroll: true });
    } else if (!sideKey && lastSide && !st.overlay) { var tg = sec.querySelector('.nbside'); if (tg) tg.focus({ preventScroll: true }); }
    lastSide = sideKey;
    if (freshScr && !st.overlay && st.screen === 'control' && !st.started) setTimeout(function () { if (st.screen === 'control') ACT.toFix(); }, 0); // first-time host: the first problem is focused
    lastScreen = st.screen; lastOverlay = ovKey;
    oneRow();
    staleToasts();
    syncDev();
    $$('.jump a').forEach(function (a) { a.setAttribute('aria-current', a.getAttribute('href') === '#' + curRoute() ? 'true' : 'false'); });
    if (st.screen === 'join-name') bindName();
  }
  // DRAWER-V2: the song card opens at the top. The line opens with your song in view ("You're 3rd" on the pill), scrolling only if it isn't.
  function scrollPart(db, arg) {
    db.scrollTop = 0;
    if (arg !== 'line' && arg !== 'songs') return;
    var r = db.querySelector('.dline .qi.mine') || db.querySelector('.dline'); if (!r) return;
    var top = r.getBoundingClientRect().top - db.getBoundingClientRect().top, bot = top + r.offsetHeight;
    if (bot > db.clientHeight - r.offsetHeight) db.scrollTop = Math.max(0, top - db.clientHeight / 2);
  }
  // R2-11: on a wide screen each shelf on Discover shows one row (as many as fit); See all has the rest. No-op below the wide breakpoint.
  function oneRow() {
    $$('.rail .over').forEach(function (el) { el.classList.remove('over'); });
    if (!isWide()) return;
    $$('#view .scr[data-id=discover] .rail:not(.story)').forEach(function (r) {
      var kids = [].filter.call(r.children, function (k) { return k.offsetParent; }), top = kids[0] && kids[0].offsetTop;
      kids.forEach(function (k) { if (k.offsetTop > top + 1) k.classList.add('over'); });
    });
  }
  var DEEP = { browse: 1, search: 1, playlist: 1, waiting: 1, 'join-code': 1, 'join-name': 1, 'join-colour': 1, crates: 1, name: 1, account: 1, nights: 1, night: 1, phone: 1, help: 1, later: 1, control: 1, setup: 1, checklist: 1, behind: 1, turns: 1, 'host-crates': 1, 'crate-edit': 1, locked: 1 };
  var TITLES = { 'join-full': 'Join: this party is full', 'join-scan': 'Join: scan the code', 'join-code': 'Join: room code', 'join-name': 'Join: your name', 'join-colour': 'Join: your colour', 'join-finding': 'Join: finding the party', 'join-ended': 'Join: that room has ended', 'join-back': 'Join: welcome back', discover: 'Discover', browse: 'Browse', playlist: 'Playlist', playlists: 'Your playlists', crates: 'All crates', search: 'Search', waiting: 'Your turn', upnow: "You're up", singing: 'Singing',
    you: 'You', name: 'Name and colour', account: 'Account', nights: 'Your nights', night: 'Your night', phone: 'Phone settings', help: 'Help and about', later: 'Later', setup: 'Set up the party', checklist: 'Ready for tonight', control: 'Room settings', host: 'Host controls', behind: 'Behind the lyrics', turns: 'Turns', 'host-crates': 'Crates', 'crate-edit': 'Crate editor', error: 'Error', notfound: 'Not found', ended: "Party's over", removed: 'Removed from the room', waking: 'Room is waking up' };
  var ARGSCR = { browse: 1, playlist: 1, night: 1, later: 1, 'crate-edit': 1, discover: 1 };
  function screenRoute() { return st.screen + (ARGSCR[st.screen] && st.arg ? '/' + st.arg : ''); }
  function curRoute() { return st.overlay ? st.overlay.type + (st.overlay.arg ? '/' + st.overlay.arg : '') : st.screen === 'search' && st.q ? 'search/' + st.q : screenRoute(); }

  /* ------------------------------------------------------------ routing */
  var OVERLAYS = { sheet: 1, now: 1, invite: 1, who: 1, save: 1, newlist: 1, login: 1, surprise: 1, addall: 1, sound: 1, confirm: 1, password: 1, takehost: 1, handto: 1, becomehost: 1, locked: 1, admin: 1, report: 1, hostrow: 1, feature: 1, addsongs: 1, addscreen: 1, room: 1 };
  var UNDER = { sound: 1, confirm: 1, login: 1, report: 1, now: 1, room: 1 }; // these sheets can sit over a full-screen moment and go back to it
  var internal = false;
  // R4A-02: a finished moment (joining, a song you sang, leaving) replaces its history entry, so Back never reopens it
  function go(r, replace) { internal = true; if (location.hash.slice(1) === r) { internal = false; route(r); return; } if (replace) location.replace('#' + r); else location.hash = r; }
  function route(h, seed, back) {
    var parts = decodeURIComponent(h || '').split('/'), name = parts[0] || (st.joined ? 'discover' : 'join-scan'), arg = parts.slice(1).join('/') || null;
    if (name === 'me') name = 'you';
    st.slowSince = null; // R4C-22: each wait starts its own 5 s
    // R4A-02 route guard: Back (or Forward) into a moment that's over goes to the screen it belongs to
    if (back) {
      var to = null;
      if (st.left && !st.joined && !/^join/.test(name) && !FULLST[name]) to = 'join-scan'; // you left: the room's screens are gone
      else if (st.joined && /^join-(scan|code|name|colour|finding|back|full)$/.test(name)) to = st.baseRoute || 'discover'; // you're in: no join form again
      else if ((name === 'upnow' || name === 'next') && st.myTurn && st.myTurn.started) to = 'singing';
      else if (name === 'confirm' && /^(endsong|leave|endnight)$/.test(arg || '') && !(arg === 'endsong' ? st.myTurn && st.myTurn.started : st.joined && !FULLST[st.screen])) to = st.last ? 'singing' : st.baseRoute || 'discover';
      if (to) { internal = true; location.replace('#' + to); return; }
    }
    if (name === 'confirm' && arg === 'endsong' && !seed && !(st.myTurn && st.myTurn.started)) { name = st.last ? 'singing' : 'discover'; arg = null; }
    // The Now bar drawer replaced the line sheet, the Cheer sheet and the ⋯ Room controls sheet: old routes open its sections
    if (name === 'line') { name = 'now'; arg = 'line'; }
    if (name === 'cheer') { name = 'now'; arg = 'now'; }
    if (name === 'roomctl' || name === 'hostmenu') { name = 'now'; arg = 'controls'; }
    if (name === 'now' && (arg === 'room' || arg === 'host')) { name = 'room'; arg = null; } // DRAWER-V2: host extras live in the Room sheet
    if (name === 'now' && !DSEC[arg]) arg = drawerAt();
    // F11: one setup list. First-run setup (H-03) and the checklist (H-04) are states of the Control room (C-01).
    if (name === 'setup' || name === 'checklist') { arg = name === 'setup' || arg === 'first' ? 'first' : null; name = 'control'; }
    if (seed) seedFor(name, arg);
    if (!st.joined && !/^join/.test(name) && !FULLST[name]) autoJoin();
    if (name === 'next') { name = 'waiting'; }
    if (MOVED[name]) { arg = name; name = 'admin'; } // C-15 to C-21 and the host door moved to the admin area
    // C-24: a sheet whose control the host locked opens the locked state instead (pages show it in place)
    var ctl = OVERLAYS[name] && (PAGECTL[name] || name === 'confirm' && PAGECTL[(arg || '').split(':')[0]]);
    if (ctl && locked(ctl)) { arg = ctl; name = 'locked'; }
    st.menu = null;
    if (name === 'phaseask') { startPhaseAsk(arg === 'peak' ? 'peak' : 'late'); st.overlay = null; name = st.base || 'discover'; arg = st.baseArg; }
    // Wide screen (WIDE.md): the drawer is a side panel that stays open while you browse. The page underneath doesn't change.
    if (name === 'now' && isWide() && st.screen !== 'upnow') {
      if (/^join/.test(st.screen) || FULLST[st.screen]) { st.screen = st.base || 'discover'; st.arg = st.baseArg; }
      if (st.overlay && st.overlay.type === 'sheet') stopPreview();
      if (arg === 'songs') st.lineView = 'mine'; if (!st.side) st.cardFull = false; st.overlay = null; st.side = arg;
      var hm0 = hintMem(); if (!hm0.opened) { hm0.opened = 1; hintSave(hm0); } st.hintOn = false; st.peek = false; var dr0 = dotReason(); while (dr0) { st.dotSeen[dr0[0]] = 1; dr0 = dotReason(); }
      render(); return;
    }
    if (OVERLAYS[name]) {
      if (name === 'sheet' && !S[arg]) arg = 'valerie';
      if (st.overlay && st.overlay.type === 'sheet' && (name !== 'sheet' || arg !== st.overlay.arg)) stopPreview();
      if (name === 'now' && !(st.overlay && st.overlay.type === 'now')) st.cardFull = false; // a fresh drawer starts with the card compact again (R3-05)
      st.overlay = { type: name, arg: arg };
      if (name === 'now') { if (arg === 'songs') st.lineView = 'mine'; var hm = hintMem(); if (!hm.opened) { hm.opened = 1; hintSave(hm); } st.hintOn = false; st.peek = false; var dr = dotReason(); while (dr) { st.dotSeen[dr[0]] = 1; dr = dotReason(); } }
      var stay = UNDER[name] && (st.screen === 'upnow' || st.screen === 'singing' || st.screen === 'join-back' || !/^join/.test(st.screen));
      if (!stay && (/^join/.test(st.screen) || FULLST[st.screen] || st.screen === 'upnow' || st.screen === 'singing' && !st.last)) { st.screen = st.base; st.arg = st.baseArg; }

      if (name === 'addscreen') { st.scrState = 'wait'; st.copied = false; clearTimeout(route.scrT); route.scrT = setTimeout(function () { if (st.overlay && st.overlay.type === 'addscreen') { st.scrState = 'ok'; render(); } }, 6000); }
    } else {
      if (st.overlay && st.overlay.type === 'sheet') stopPreview();
      st.overlay = null;
      if (!SCR[name]) name = 'discover';
      if (name === 'upnow' && !st.myTurn) name = st.last ? 'singing' : 'discover';
      if (name === 'singing' && !st.myTurn && !st.last) name = 'discover';
      if (name === 'browse' || name === 'playlist') { var dflt = name === 'browse' ? 'crate-belters' : (st.playlists[0] || {}).id; if (st.arg !== (arg || dflt)) st.filter = 'all'; st.arg = arg || dflt; }
      else if (name === 'search') { st.arg = null; if (arg != null) st.q = arg; }
      else if (ARGSCR[name]) st.arg = arg;
      if (name === 'discover') st.discState = arg;
      if (name === 'name' && st.screen !== 'name') { st.edit = null; st.nameErr = false; }
      st.screen = name;
      if (!/^join/.test(name) && !FULLST[name] && name !== 'upnow' && name !== 'singing') { st.base = name; st.baseArg = st.arg; st.baseRoute = screenRoute(); }
    }
    if (st.screen === 'upnow') startCountdown(); else stopCountdown();
    render();
  }
  var FULLST = { error: 1, notfound: 1, ended: 1, removed: 1, waking: 1 };
  // An entry the app has seen before carries an index in history.state, so Back and Forward are told apart from a new
  // link: a new link (the jump list, a pasted URL) seeds the state its screen needs; Back never seeds a moment again.
  var navI = 0;
  addEventListener('hashchange', function () {
    var back = !!(history.state && history.state.encI != null), s = !internal && !back; internal = false;
    if (!back) { try { history.replaceState({ encI: ++navI }, ''); } catch (e) { /* no history API: Back seeds as before */ } }
    route(location.hash.slice(1), s, back);
  });

  function closeOverlay() {
    if (st.overlay && st.overlay.type === 'sheet') stopPreview();
    var sh = layer.querySelector('.sheet');
    var back = st.overlay && UNDER[st.overlay.type] ? screenRoute() : st.baseRoute || 'discover';
    var done = function () { go(back); };
    if (sh && !RM()) { sh.classList.add('closing'); var sc = layer.querySelector('.scrim'); if (sc) sc.style.opacity = '0'; setTimeout(done, 200); } else done();
  }

  // Deep links (jump list, screenshots) set up the state a screen needs.
  function seedFor(name, arg) {
    if (/^join/.test(name)) { if ((name === 'join-colour' || name === 'join-back') && !st.me.name) st.me.name = 'Sam'; return; }
    if (FULLST[name] && name !== 'ended') return;
    if (!st.joined) autoJoin();
    if (name === 'ended' && arg === 'host') st.endedByMe = true;
    // Role seeds for the jump list: C-23 as the host, C-24 and C-25 with Alex as the host
    if (name === 'host' && st.role !== 'me') setRole('me');
    if (name === 'host' && arg === 'pending' && !st.handTo) st.handTo = { id: 'priya' };
    if ((name === 'takehost' && arg === 'taken' || name === 'locked' || name === 'control' && arg === 'locked') && st.role !== 'other') setRole('other', name === 'control' ? 'all' : 'some');
    if (name === 'locked' && arg === 'quiet' && !st.quiet) startQuiet();
    if (name === 'becomehost') { if (st.role !== 'other') setRole('other', 'some'); if (!st.invite) startInvite(); if (arg === 'expired') st.invite.left = 0; }
    if (name === 'login') { st.screen = 'join-back'; st.joined = false; }
    if (name === 'now' && (arg === 'line' || arg === 'songs') && !st.picks.length) { addPick('valerie', { quiet: true }); addPick('total-eclipse', { quiet: true }); addPick('superstition', { quiet: true }); addPick('zombie', { quiet: true }); }
    if ((name === 'waiting' || name === 'next' || name === 'sound' && arg !== 'turn') && myIndex() < 0 && !st.myTurn) { if (!nextPick()) addPick('valerie', { quiet: true }); else rejoin(true); }
    if (name === 'next') { var i = myIndex(); if (i > 0) { var e = st.queue.splice(i, 1)[0]; st.queue.unshift(e); } st.deckFor = st.queue[0].id; }
    if ((name === 'upnow' || name === 'singing' || name === 'sound' && arg === 'turn' || name === 'confirm' && arg === 'endsong') && !st.myTurn) { if (!nextPick() && myIndex() < 0) addPick('valerie', { quiet: true }); startMyTurn(null, true); }
    if ((name === 'singing' || name === 'sound' && arg === 'turn' || name === 'confirm' && arg === 'endsong') && st.myTurn) { st.myTurn.started = true; st.screen = 'singing'; startSingTimer(); }
    if (name === 'upnow' && arg === 'failed' && st.myTurn) { st.failNext = false; st.myTurn.failed = true; }
    if (name === 'upnow' && arg === 'partner' && st.myTurn) { if (!st.myTurn.partner) { st.myTurn.partner = 'priya'; st.now.with = 'priya'; } st.myTurn.partnerMissing = true; }
    if (name === 'next' && arg === 'open') { var op = nextPick(); if (op) { op.open = true; delete op.with; op.invite = null; op.song = 'islands'; } }
    if (name === 'join-code' && arg === 'expired') st.codeErr = 'expired';
    if (name === 'now' && arg === 'now' && (!st.now || st.now.mine) && !st.myTurn) { st.now = clone(D.line.now); }
    if (name === 'invite') makeInvite(true);
    if (name === 'newlist' || name === 'save') st.plErr = false;
    if (name === 'addall' && !pl(arg)) st.overlay = null;
    if (name === 'password') { st.set.keep = true; st.pwErr = null; }
    if (name === 'account' && arg === 'kept') st.set.keep = true;
    var under = { 'confirm/leave': 'you', 'confirm/logout': 'you', 'confirm/delhist': 'you', password: 'account', 'confirm/signout': 'account', 'confirm/endnight': 'control', 'confirm/stophost': 'host', addscreen: 'control', feature: 'control', takehost: 'control', handto: 'host', admin: 'control', locked: 'discover', becomehost: 'discover' }[name + (arg && name === 'confirm' ? '/' + arg : '')];
    if (name === 'report' && st.screen !== 'singing') under = 'discover';
    if (name === 'addsongs') under = 'crate-edit/' + arg;
    if (name === 'confirm' && /^delpl:/.test(arg)) under = 'playlist/' + arg.slice(6);
    if (name === 'confirm' && /^delcrate:/.test(arg)) under = 'crate-edit/' + arg.slice(9);
    if (name === 'addall') under = 'playlist/' + arg;
    if (under) { var up = under.split('/'); st.screen = st.base = up[0]; st.arg = st.baseArg = up[1] || null; st.baseRoute = under; }
  }
  function autoJoin() { st.joined = true; if (!st.me.name) st.me.name = 'Sam'; }
  // F12: before the party starts, nobody is singing and no guest is in yet; the party's line comes back on Start
  function enterPreParty() {
    if (!st.preParty) st.preParty = { now: st.now, queue: st.queue, here: st.here };
    st.started = false; st.now = null; st.queue = st.queue.filter(function (e) { return e.mine; }); st.here = [D.me]; st.paused = false;
  }
  function leavePreParty() { var p = st.preParty; if (!p) return; st.now = p.now; st.queue = p.queue.filter(function (e) { return !e.mine; }).concat(st.queue.filter(function (e) { return e.mine; })); st.here = p.here; st.preParty = null; normalize(); }
  // ?at=<moment>: open the phone at one moment of the shared night (../shared/party.js), to compare with the TV's ?at=
  function applyMoment(id) {
    var m = D.moment(id); autoJoin();
    st.moment = m.id; st.phase = m.phase; html.dataset.phase = m.phase; st.here = m.here; st.lastCall = m.lastCall;
    st.now = m.now && !m.now.mine ? m.now : null; st.myTurn = null;
    // A moment where Sam sings (finale): this phone is mid-turn, as startMyTurn() leaves it once the song has started,
    // so the phone, the TV and Admin all say Sam is singing (cross-surface check)
    if (m.now && m.now.mine) { st.myTurn = { song: m.now.song, key: 0, guide: 'low', partner: m.now.with || null, pick: false, t: 0, cheers: 0, cheerers: [], ignited: true, started: true }; st.now = { mine: true, who: 'me', with: m.now.with || null, song: m.now.song, left: m.now.left }; }
    st.queue = m.queue; st.pool = m.pool; st.sungTonight = m.sungTonight; st.picks = [];
    m.picks.forEach(function (k) { st.picks.push({ id: 'p' + (++pid), song: k, key: 0, guide: 'low', status: 'ready' }); });
    // The shared night's host at this moment (party.js: Alex takes host at 22:35 and locks Skip). Nobody, by default.
    if (m.host && m.host !== D.me) { st.role = 'other'; st.hostId = m.host; st.hostSince = m.hostSince || '22:35'; st.lockAll = false; st.locks = {}; (m.locks || []).forEach(function (n) { CTL.forEach(function (c) { if (c[1] === n) st.locks[c[0]] = true; }); }); }
    normalize();
  }

  /* ------------------------------------------------------------ actions */
  function toast(msg, o) {
    o = o || {};
    var box = $('#toasts'), t = document.createElement('div');
    t.className = 'toast'; t.setAttribute('role', 'status');
    // o.tv: the notice the TV shows for a room action, naming who did it (previewed here; the TV prototype doesn't draw it yet).
    // R3-15: at 130% text a guest's toast stays one line, so the TV line shows only for the host there.
    var tv = o.tv && (isHost() || !bigText()) ? o.tv : null;
    t.innerHTML = '<span>' + (o.icon ? ic(o.icon) : '') + (tv ? '<span class="tt">' + msg + '<small class="tvn">' + ic('browse') + 'On the TV: ' + esc(tv) + '</small></span>' : msg) + '</span>' + (o.label ? '<button type="button">' + esc(o.label) + '</button>' : '');
    var timer, kill = function () { clearTimeout(timer); t.classList.add('out'); setTimeout(function () { t.remove(); }, 320); };
    var arm = function () { clearTimeout(timer); timer = setTimeout(kill, o.ms || 5000); };
    t._stale = o.stale; t._kill = kill;
    if (o.label) t.querySelector('button').onclick = function () { var why = t._stale && t._stale(); if (why) { expireToast(t, why); return; } kill(); o.fn(); };
    t.addEventListener('pointerenter', function () { clearTimeout(timer); });
    t.addEventListener('pointerleave', arm);
    t.addEventListener('focusin', function () { clearTimeout(timer); });
    // R4A-10: one toast at a time. A new one replaces the old.
    while (box.children.length) box.firstChild.remove();
    box.appendChild(t); arm();
  }
  /* R3-01: Undo on the line reverses the one change, on the line as it is now. It never restores a saved copy of the
     whole line. It expires once the song changes, or the song it touches has played or left: the toast then says so. */
  function expireToast(t, why) {
    t._stale = null; var b = t.querySelector('button'); if (b) b.remove();
    t.querySelector('span').innerHTML = ic('info') + 'Too late to undo: ' + why + '.';
    setTimeout(t._kill, 2500);
  }
  function staleToasts() { $$('#toasts .toast').forEach(function (t) { var why = t._stale && t._stale(); if (why) expireToast(t, why); }); }
  var offline = function () { return st.conn === 'offline'; };
  var nowKey = function () { var n = st.now; return n ? (n.mine ? 'me' : n.id || n.who) + ':' + n.song : '-'; };
  // Lists hold entries with an id (the line, your songs) or plain song ids (a playlist)
  var idOf = function (x) { return x && typeof x === 'object' ? x.id : x; };
  var byId = function (L, id) { return L.findIndex(function (x) { return idOf(x) === id; }); };
  // Where an entry sat: the ids beside it, so it can go back next to the same neighbour even if the line has moved
  var spot = function (L, i) { return { next: idOf(L[i + 1]), prev: idOf(L[i - 1]), at: i }; };
  function putBack(L, e, s) {
    var j = s.next ? byId(L, s.next) : -1;
    if (j < 0 && s.prev) { j = byId(L, s.prev); if (j >= 0) j++; }
    if (j < 0) j = Math.min(s.at, L.length);
    L.splice(j, 0, e);
  }
  function unmove(L, id, s) { var i = byId(L, id); if (i < 0) return; putBack(L, L.splice(i, 1)[0], s); }
  // Take every entry that matches out of a list, remembering where each sat
  function takeOut(L, pred) { var out = []; L.forEach(function (e, i) { if (pred(e)) out.push({ e: e, s: spot(L, i) }); }); out.forEach(function (x) { L.splice(L.indexOf(x.e), 1); }); return out; }
  // Toast options for a line Undo. gone(): a reason the entry it touches has played or left, if it has.
  function lineUndo(fn, gone, o) {
    var k = nowKey(); o = o || {}; o.label = 'Undo'; o.fn = fn;
    o.stale = function () { return nowKey() !== k ? 'the song has changed' : gone ? gone() : ''; };
    return o;
  }
  var leftLine = function (L, id) { return function () { return byId(L(), id) < 0 ? 'that song has left the line' : ''; }; };
  // After a line edit: stay where it was made (the drawer, the side panel, Host controls), otherwise open the drawer at The line
  function lineHome() {
    if ((st.overlay && st.overlay.type === 'now') || (st.side && isWide() && !st.overlay)) { render(); return; }
    if (st.screen === 'host' && isHost()) { if (st.overlay) closeOverlay(); else render(); return; }
    go('line');
  }
  var OFFMSG = 'Reconnecting… ' + OFFWAIT;
  // Quiet confirmations (reorder) go to screen readers only; the list itself shows the change.
  function announce(m) { var r = $('#sr'); if (!r) { r = document.createElement('p'); r.id = 'sr'; r.className = 'vh'; r.setAttribute('aria-live', 'polite'); document.body.appendChild(r); } r.textContent = m; }
  // S-10: a song waiting to be made is held while the song maker is off, then made once it's back
  function whenMaker(fn, ms) { setTimeout(function wait() { if (cs('make') === 'ready') fn(); else setTimeout(wait, 1000); }, ms); }
  var pid = 0;
  function addPick(id, o) {
    o = o || {}; var s = S[id]; if (!s || s.ready === 'cant') return;
    var p = { id: 'p' + (++pid), song: id, key: o.key || 0, guide: o.guide || 'low', status: s.ready === 'prep' ? 'prep' : 'ready' };
    if (o.with) { p.with = o.with; p.invite = 'pending'; }
    if (o.open) p.open = true;
    var wasIn = myIndex() >= 0;
    st.picks.push(p);
    if (!wasIn && st.picks.length === 1 && !st.myTurn) {
      st.queue.push({ id: 'me', mine: true });
      // The shared night: the next guest adds a song right after you (Kai, as the TV shows), unless it's last call
      if (st.pool.length && !st.lastCall) { var nx = st.pool.shift(); nx.id = 't' + (++st.seq); st.queue.push(nx); }
    }
    if (p.status === 'prep') whenMaker(function () { p.status = FAILS[id] ? 'failed' : 'ready'; if (p.status === 'failed' && !o.quiet) toast('Couldn\'t get ' + esc(s.t) + ' ready. Swap it?', { icon: 'alert', label: 'Swap', fn: function () { swapStart(p.id); } }); normalize(); render(); }, o.quiet ? (FAILS[id] ? 10 : 400) : 8000);
    normalize();
    return p;
  }
  function doAdd(id, btn) {
    var s = S[id];
    if (inPicks(id)) { toast('Already in your songs', { icon: 'check', label: 'See the line', fn: function () { go('now/songs'); } }); return; }
    if (st.swap) {
      var i = st.picks.findIndex(function (p) { return p.id === st.swap; }); var old = st.picks[i];
      var np = { id: 'p' + (++pid), song: id, key: 0, guide: 'low', status: s.ready === 'prep' ? 'prep' : 'ready' };
      if (st.prev && st.prev.song === id) { np.key = st.prev.key; np.guide = st.prev.guide; }
      st.picks.splice(i, 1, np); st.swap = null;
      if (np.status === 'prep') whenMaker(function () { np.status = 'ready'; render(); }, 8000);
      normalize();
      toast('Swapped in ' + esc(s.t), { icon: 'check', label: 'Undo', fn: function () { var j = st.picks.indexOf(np); if (j >= 0) st.picks.splice(j, 1, old); normalize(); render(); } });
      flashAdded(id); go('line'); return;
    }
    var p = addPick(id, st.prev && st.prev.song === id ? { key: st.prev.key, guide: st.prev.guide } : {});
    var idx = myIndex(), top = nextPick() === p;
    var msg = st.conn === 'offline' ? 'Saved on this phone. ' + OFFWAIT : s.ready === 'prep' ? 'Added. Getting ' + esc(s.t) + ' ready, about 2 min.' : top && idx >= 0 ? 'Added ' + esc(s.t) + '. You\'re ' + ordT(idx + 1) + ', about ' + etaMin(idx) + ' min.' : 'Added ' + esc(s.t) + ' to your songs.';
    toast(msg, { icon: 'check', label: 'Undo', fn: function () { var j = st.picks.indexOf(p); if (j >= 0) st.picks.splice(j, 1); normalize(); render(); } });
    buzz(15);
    flashAdded(id);
  }
  function flashAdded(id) { st.justAdded[id] = 1; setTimeout(function () { delete st.justAdded[id]; render(); }, 2000); }
  function turnSwapTo(id) {
    var s = S[id], t = st.myTurn; if (!t || !s) { st.turnSwap = false; return; }
    if (s.ready !== 'ready') { toast(esc(s.t) + ' isn\'t ready yet. Pick a ready one; you keep your spot.', { icon: 'clock' }); return; }
    st.turnSwap = false; t.song = id; t.key = 0; t.guide = 'low'; t.failed = false; t.ignited = true; st.now.song = id; st.now.left = secs(s.len); st.cd = 5;
    toast('Swapped in ' + esc(s.t) + '. Same spot.', { icon: 'check' }); go('upnow', true);
  }
  function swapStart(id) { st.swap = id; st.menu = null; toast('Pick a song to swap in', { icon: 'restart' }); go('discover'); }
  function rejoin(quiet) { if (myIndex() < 0 && nextPick()) st.queue.push({ id: 'me', mine: true }); normalize(); if (!quiet) { var i = myIndex(); toast('Back in the line. You\'re ' + ordT(i + 1) + '.', { icon: 'check' }); render(); } }
  function letOthers() {
    var i = myIndex(); if (i < 0) return;
    if (i >= st.queue.length - 1) { toast('Nobody is behind you yet. You keep your place.', { icon: 'info' }); return; }
    var s0 = spot(st.queue, i), e = st.queue.splice(i, 1)[0]; st.queue.splice(i + 1, 0, e); st.ready = false; st.deckFor = null;
    toast('Moved back one turn. You\'re ' + ordT(i + 2) + '.', lineUndo(function () { unmove(st.queue, e.id, s0); render(); }, leftLine(function () { return st.queue; }, e.id), { icon: 'check' }));
    render();
  }
  function leaveLine() {
    var i = myIndex(); if (i < 0) return; var s0 = spot(st.queue, i), e = st.queue.splice(i, 1)[0]; st.ready = false; st.deckFor = null;
    toast('You left the line. Your songs are kept.', lineUndo(function () { putBack(st.queue, e, s0); render(); }, function () { return myIndex() >= 0 ? 'you\'re back in the line' : ''; }, { icon: 'info' }));
    render();
  }
  function makeInvite(quiet) {
    if (st.queue.some(function (x) { return x.pending; })) { if (!quiet) go('invite'); return; }
    var at = Math.min(st.queue.length, Math.max(myIndex() + 1, 1));
    st.queue.splice(at, 0, { id: 't' + (++st.seq), who: 'priya', song: 'islands', with: 'me', pending: true });
    buzz([20, 60, 20]);
    if (!quiet) go('invite');
  }

  /* turns */
  function afterQueueChange() {
    normalize();
    var i = myIndex();
    if (i === 0 && st.deckFor !== st.queue[0].id) {
      st.deckFor = st.queue[0].id; st.ready = false; buzz([40, 80, 40]);
      // The Now bar pill lights pink with Get ready: it doesn't pull you off what you're doing. R4A-10: no toast says it again.
    } else if (i === 1 && st.twoFor !== st.queue[1].id) {
      st.twoFor = st.queue[1].id; buzz(20); // R4A-10, R4A-18: the pill already says "You're 2nd"; the buzz is the nudge
    }
    render();
  }
  function nextTurn() {
    hintSong();
    var nx = st.queue.shift(); normalize();
    if (!nx) { st.now = null; render(); return; }
    if (st.now && st.sungTonight[0] !== st.now.song) st.sungTonight.unshift(st.now.song);
    if (isMine(nx)) { st.queue.unshift(nx); startMyTurn(nx); return; }
    var s = S[songOf(nx)];
    st.now = { id: nx.id, who: nx.who, with: nx.with, song: s.id, left: secs(s.len) }; st.cheers = 3 + Math.floor(Math.random() * 6);
    afterQueueChange();
  }
  function startMyTurn(entry, quiet) {
    var i = entry ? st.queue.indexOf(entry) : myIndex();
    if (i < 0) { if (!nextPick()) { toast('Add a song first, then your turn can come up.', { icon: 'info' }); return; } st.queue.unshift({ id: 'me', mine: true }); i = 0; }
    var e = st.queue.splice(i, 1)[0], t;
    if (e.mine) { var p = nextPick(); st.picks.splice(st.picks.indexOf(p), 1); t = { song: p.song, key: p.key, guide: p.guide, partner: p.with && p.invite === 'yes' ? p.with[0] : null, pick: true }; }
    else t = { song: e.song, key: 0, guide: 'low', partner: e.who, pick: false };
    t.t = 0; t.cheers = 0; t.cheerers = []; t.ignited = false;
    st.myTurn = t; st.now = { mine: true, who: 'me', with: t.partner, song: t.song, left: secs(S[t.song].len) };
    st.ready = false; st.deckFor = null; st.last = null; st.cd = 5; $('#toasts').replaceChildren();
    normalize(); buzz([60, 40, 120]);
    if (!quiet) go('upnow'); else st.screen = 'upnow';
  }
  var cdTimer = null, singTimer = null;
  function startCountdown() {
    stopCountdown(); if (!st.myTurn || st.myTurn.started || st.myTurn.failed) return;
    if (st.cd == null) st.cd = 5;
    // R4C-05: offline (or waiting on a duet partner) the count holds; ACT.reconnect starts it again from 3
    cdTimer = setInterval(function () { if (document.hidden || !st.myTurn || offline() || st.myTurn.partnerMissing) return; st.cd--; var c = $('#cd'); if (c) c.textContent = st.cd; if (st.cd <= 0) beginSong(); }, 1000);
  }
  function stopCountdown() { clearInterval(cdTimer); cdTimer = null; }
  function beginSong() {
    stopCountdown(); var t = st.myTurn; if (!t) return;
    if (st.failNext) { st.failNext = false; t.failed = true; t.fails = (t.fails || 0) + 1; syncDev(); render(); return; }
    t.started = true; t.failed = false; startSingTimer(); go('singing', true); // R4A-02: You're up is over, so Back doesn't return to it
  }
  function startSingTimer() {
    clearInterval(singTimer);
    singTimer = setInterval(function () {
      var t = st.myTurn; if (!t || !t.started) { clearInterval(singTimer); return; }
      if (document.hidden || st.paused) return;
      t.t++; if (st.now) st.now.left = Math.max(0, secs(S[t.song].len) - t.t); // a route seed (e.g. #control before the party) can clear st.now while my turn's timer runs
      // R4A-08: cheers are people. Each tick someone new in the room may cheer (never you or your partner)
      if (Math.random() < .35) { var who2 = st.here.filter(function (k) { return k !== D.me && k !== t.partner && t.cheerers.indexOf(k) < 0 && P[k]; }); if (who2.length) { t.cheerers.push(who2[Math.floor(Math.random() * who2.length)]); t.cheers = t.cheerers.length; ripple(); } }
      if (t.t >= secs(S[t.song].len)) { finishMine(); return; }
      if (st.screen !== 'singing' || st.overlay) return;
      var len = secs(S[t.song].len), li = Math.floor(t.t / 6) % D.lyrics.length, cur = $('#lyCur');
      if (cur && t.t % 6 === 0) { render(); return; }
      if (cur) cur.querySelector('.fill').style.setProperty('--f', ((t.t % 6) / 6 * 100).toFixed(0) + '%');
      var pr = $('#sgProg'); if (pr) pr.style.setProperty('--p', (t.t / len).toFixed(3));
      var tt = $('#sgT'); if (tt) tt.textContent = mmss(t.t);
      var ch = $('#sgCh'); if (ch) ch.innerHTML = cheerLine(t);
    }, 1000);
  }
  /* DRAWER-V2, R3-05: the room's reactions. A button pulses once (≤ 320 ms) only when the room switches to a different
     reaction, so the same one never pulses twice in a row. Nothing pulses while the drawer is opened at The line. */
  var ROOMRX = [].concat(Array(6).fill('clap'), ['fire', 'fire'], Array(6).fill('clap'), ['love', 'love'], Array(6).fill('clap'), ['again', 'again']), roomI = 0, roomLast = 'clap';
  setInterval(function () {
    var k = ROOMRX[roomI++ % ROOMRX.length], was = roomLast; roomLast = k;
    if (k === was || document.hidden || RM() || !st.now || st.now.mine) return;
    var dw = drawerEl(), at = st.overlay && st.overlay.type === 'now' ? st.overlay.arg : st.side;
    if (!dw || dw.hidden || at === 'line' || at === 'songs') return;
    var b = dw.querySelector('[data-rx="' + k + '"]') || dw.querySelector('.rxmore');
    if (!b) return; b.classList.remove('room'); void b.offsetWidth; b.classList.add('room');
  }, 2600);
  function ripple() {
    var t = st.myTurn, n = $('#rip'), c = $('.scr .cheers');
    if (t && n) n.innerHTML = cheerLine(t); if (t && c) c.innerHTML = cheerLine(t);
    var r = n || c; if (!r || RM()) return; r.classList.remove('rip-go'); void r.offsetWidth; r.classList.add('rip-go');
  }
  function finishMine(early) {
    clearInterval(singTimer); var t = st.myTurn; if (!t) return;
    hintSong();
    // R4A-08: what the after-song screen and the recap say comes from what happened, never a floor of made-up cheers
    st.last = { song: t.song, cheers: t.cheerers.length, cheerers: t.cheerers.slice(), early: !!early };
    st.myNight = (st.myNight || []).concat([{ song: t.song, cheers: t.cheerers.length, with: t.partner && !t.solo ? t.partner : null }]);
    st.sungTonight.unshift(t.song); st.mySung.unshift(t.song);
    st.myTurn = null;
    if (nextPick() && myIndex() < 0) st.queue.push({ id: 'me', mine: true });
    var nx = st.queue.shift(); normalize();
    if (nx && !isMine(nx)) { var s = S[songOf(nx)]; st.now = { id: nx.id, who: nx.who, with: nx.with, song: s.id, left: secs(s.len) }; st.cheers = 4; }
    else { if (nx) st.queue.unshift(nx); st.now = null; }
    buzz(30);
    st.screen = 'singing'; lastScreen = null; go('singing', true);
  }

  /* cheer */
  function sendCheer(from, rx) {
    if (!st.now || st.now.mine) return;
    if (st.cool) return;
    var now = Date.now(); st.taps = st.taps.filter(function (x) { return now - x < 3000; }); st.taps.push(now);
    if (st.taps.length > 5) {
      st.cool = true; render();
      setTimeout(function () { st.cool = false; st.taps = []; render(); }, 2000);
      return;
    }
    st.cheers++; buzz(12);
    var cc = $('#cc'); if (cc) cc.textContent = 'Sent: ' + (REACTIONS.find(function (x) { return x[0] === (rx || 'clap'); }) || REACTIONS[0])[1];
    if (from === 'sheet') { var rb = $('[data-rx="' + (rx || 'clap') + '"]'); if (rb) { rb.classList.remove('sent'); void rb.offsetWidth; rb.classList.add('sent'); } return; }
    if (RM() || st.phase === 'late') return;
    var host = $('.nowbar .cheerq');
    if (!host) return;
    var n = from === 'sheet' ? 16 : 10;
    for (var i = 0; i < n; i++) {
      var sp = document.createElement('span'), a = Math.random() * Math.PI * 2, d = (from === 'sheet' ? 1.6 : .9) + Math.random() * .7;
      sp.className = 'spark';
      sp.style.setProperty('--dx', 'calc(var(--enc-space-4xl) * ' + (Math.cos(a) * d).toFixed(2) + ')');
      sp.style.setProperty('--dy', 'calc(var(--enc-space-4xl) * ' + (Math.sin(a) * d * .7).toFixed(2) + ')');
      sp.style.setProperty('--c', 'var(--enc-color-singer-' + (1 + (i % 10)) + ')');
      sp.addEventListener('animationend', function () { this.remove(); });
      host.appendChild(sp);
    }
  }

  /* preview player on the Song sheet */
  var pvTimer = null;
  function stopPreview() { clearInterval(pvTimer); pvTimer = null; if (st.prev) { st.prev.playing = false; st.prev.t = 0; } }
  function togglePreview() {
    var p = st.prev; if (!p) return;
    if (p.playing) { stopPreview(); render(); return; }
    p.playing = true; p.t = 0; render();
    pvTimer = setInterval(function () {
      if (document.hidden) return;
      p.t++; var pr = $('#pvProg'), tt = $('#pvT');
      if (pr) pr.style.setProperty('--p', p.t / 10); if (tt) tt.textContent = '0:' + ('0' + p.t).slice(-2);
      if (p.t >= 10) { stopPreview(); render(); }
    }, 1000);
  }

  var ACT = {
    code: function () { var raw = ($('#code').value || '').trim().toUpperCase(), v = raw.replace(/\s+/g, ''); if (v === D.roomCode) { st.codeErr = false; go('join-name'); } else { st.codeErr = D.oldCodes.indexOf(v) >= 0 ? 'expired' : true; render(); var c = $('#code'); c.value = raw; c.focus(); $('[data-act="code"]').disabled = v.length !== 6; $('#codeHint').hidden = v.length === 6; } },
    nameNext: function () { if (!st.me.name.trim()) return; st.me.name = st.me.name.trim(); if (st.editing) { st.editing = false; toast('Name saved. The TV shows ' + esc(st.me.name) + ' now.', { icon: 'check' }); go('discover'); } else ACT.join(); },
    clashMe: function (a) { var p = P[a]; st.me.name = p.name; st.me.slot = p.slot; st.clashOk = true; st.joined = true; toast('Welcome back, ' + esc(p.name) + '.', { icon: 'check' }); go('discover', true); },
    clashOther: function () { st.clashOk = false; st.me.name = st.me.name.trim() + ' B'; render(); var n = $('#nm'); if (n) { n.focus(); n.select(); } toast('Added a letter so people can tell you apart. Change it if you like.', { icon: 'info' }); },
    slot: function (a) { st.me.slot = +a; render(); },
    // R4A-10: no welcome toast (your name on the pill is the proof). R4A-02: joining replaces the join form in history.
    join: function () { st.joined = true; st.left = false; go('discover', true); },
    saveColour: function () { st.editing = false; toast('Colour saved.', { icon: 'check' }); go('discover'); },
    editName: function () { go('name'); },
    editColour: function () { go('name'); },
    hintOff: function () { st.hint = false; render(); },
    surprise: function () { pickSurprise(); render(); },
    add: function (a, el) { st.menu = null; if (st.turnSwap) { turnSwapTo(a); return; } var sw = !!st.swap; doAdd(a, el); if (sw) return; if (el && el.dataset.close && st.overlay) closeOverlay(); else render(); },
    addDup: function (a) { toast('Already in your songs', { icon: 'check', label: 'See the line', fn: function () { go('now/songs'); } }); },
    filter: function (a) { st.filter = a; render(); },
    back: function () { go('discover'); },
    findSong: function () { st.overlay = null; go('discover'); },
    q: function (a) { st.q = a; render(); var q = $('#q'); if (q) { q.focus(); q.setSelectionRange(a.length, a.length); } },
    clearQ: function () { st.q = ''; render(); $('#q').focus(); },
    swapCancel: function () { st.swap = null; render(); },
    close: function () { closeOverlay(); },
    // The Now bar drawer: open at a section; jump to The line; show or hide your songs
    drawer: function (a, el) {
      // Wide: the strip's button and the strip itself toggle the side panel; anything else opens it at its section
      if (isWide() && st.side && el && el.closest('.nb')) return ACT.sideClose();
      go('now/' + (DSEC[a] ? a : drawerAt()));
    },
    sideClose: function () { st.side = null; if (/^#?now\//.test(location.hash)) go(st.baseRoute || 'discover'); else render(); },
    // DRAWER-V2: the reactions accordion, and Everyone · Mine
    rxMore: function () {
      rxSet(!rxOpen()); render();
      var b = drawerEl().querySelector('[data-act="rxMore"]'); if (b) b.focus({ preventScroll: true });
    },
    lineView: function (a) { st.lineView = a === 'mine' ? 'mine' : 'all'; st.menu = null; render(); var b = drawerEl().querySelector('[data-act="lineView"][data-arg="' + st.lineView + '"]'); if (b) b.focus({ preventScroll: true }); },
    hear: function () { togglePreview(); },
    key: function (a) {
      var p = a.split('|'), d = +p[1], o = target(p[0]); if (!o) return;
      o.key = Math.max(-4, Math.min(4, (o.key || 0) + d));
      if (p[0] === 'turn' && st.myTurn.started) toast('Key ' + keyLabel(o.key) + ' on the TV now', { icon: 'check', ms: 2000 });
      render();
    },
    guide: function (a) { var p = a.split('|'), o = target(p[0]); if (!o) return; o.guide = p[1]; render(); },
    ready: function () { st.ready = true; buzz(15); toast('Ready. The TV shows it.', { icon: 'check' }); render(); },
    unready: function () { st.ready = false; render(); },
    later: function () { st.menu = null; letOthers(); },
    leave: function () { leaveLine(); },
    rejoin: function () { rejoin(); },
    start: function () { beginSong(); },
    retry: function () { st.myTurn.failed = false; beginSong(); },
    // Owner decision 4: a failed song keeps your turn; pick a ready song and it plays in the same spot
    turnSwap: function () { st.turnSwap = true; go('discover'); toast('Pick a ready song. You keep your spot.', { icon: 'restart' }); },
    turnSwapCancel: function () { st.turnSwap = false; go('upnow'); },
    // Flow 08: no partner yet (an open duet nobody claimed), or the partner isn't ready at the turn
    soloOpen: function () { var p = nextPick(); if (p) { p.open = false; delete p.with; p.invite = null; } toast('You\'ll sing it solo.', { icon: 'mic' }); render(); },
    soloTurn: function () { var t = st.myTurn; if (!t) return; t.solo = true; t.partnerMissing = false; st.cd = 5; render(); startCountdown(); },
    duetLater: function () {
      var t = st.myTurn; if (!t) return; stopCountdown();
      var e = t.pick ? { id: 'me', mine: true } : { id: 't' + (++st.seq), who: t.partner, song: t.song, with: 'me' };
      if (t.pick) st.picks.unshift({ id: 'p' + (++pid), song: t.song, key: t.key, guide: t.guide, status: 'ready', with: [t.partner], invite: 'yes' });
      st.myTurn = null; st.queue.splice(Math.min(1, st.queue.length), 0, e); normalize();
      toast('Moved your duet back one turn. You keep it together.', { icon: 'duet' }); go('discover', true);
    },
    singOther: function () { var t = st.myTurn, p = nextPick(); if (!p) return; st.picks.splice(st.picks.indexOf(p), 1); st.picks.unshift({ id: 'p' + (++pid), song: t.song, key: t.key, guide: t.guide, status: 'ready' }); t.song = p.song; t.key = p.key; t.guide = p.guide; t.failed = false; st.now.song = t.song; st.cd = 5; render(); startCountdown(); },
    restart: function () { st.myTurn.askRestart = true; render(); },
    restartNo: function () { st.myTurn.askRestart = false; render(); },
    restartYes: function () { var t = st.myTurn; t.askRestart = false; t.t = 0; toast('Back to the top of ' + esc(S[t.song].t), { icon: 'restart', ms: 2500 }); render(); },
    endSong: function () { finishMine(); },
    afterSong: function () { st.last = null; go('discover'); },
    cheer: function (a) { sendCheer(a); },
    react: function (a) { st.reaction = a; sendCheer('sheet', a); },
    inviteYes: function () { var e = st.queue.find(function (x) { return x.pending; }); if (!e) return; e.pending = false; var i = st.queue.indexOf(e); toast('You\'re singing ' + esc(S[e.song].t) + ' with ' + esc(person(e.who).name) + '. ' + ordT(i + 1) + ' in line.', { icon: 'duet' }); closeOverlay(); setTimeout(afterQueueChange, 450); },
    inviteNo: function () { var e = st.queue.find(function (x) { return x.pending; }); if (!e) return; var i = st.queue.indexOf(e); st.queue.splice(i, 1); toast('Told ' + esc(person(e.who).name) + ': not this time.', { icon: 'check', label: 'Undo', fn: function () { st.queue.splice(i, 0, e); go('invite'); } }); closeOverlay(); },
    whoPick: function (a) { var w = st.who, on = w.sel.indexOf(a) >= 0; w.sel = on ? [] : [a]; w.open = false; render(); },
    whoOpen: function () { st.who.open = !st.who.open; if (st.who.open) st.who.sel = []; render(); },
    whoSend: function () {
      var w = st.who, s = S[w.song];
      if (inPicks(w.song)) { toast('Already in your songs', { icon: 'check' }); closeOverlay(); return; }
      var p = addPick(w.song, w.sel.length ? { with: w.sel.slice() } : { open: true });
      if (!p) return;
      if (w.sel.length) {
        var nm = w.sel.map(function (x) { return person(x).name; }).join(' and ');
        toast('Invite sent to ' + esc(nm) + '. ' + esc(s.t) + ' is in your songs.', { icon: 'duet' });
        setTimeout(function () {
          var no = p.with.filter(function (x) { return x === 'mina'; }), yes = p.with.filter(function (x) { return x !== 'mina'; });
          if (yes.length) { p.with = yes; p.invite = 'yes'; toast(esc(yes.map(function (x) { return person(x).name; }).join(' and ')) + (yes.length > 1 ? ' are' : ' is') + ' in. You\'re singing ' + esc(s.t) + ' together.', { icon: 'duet' }); }
          else { p.invite = 'no'; delete p.with; toast('Mina said not this time.', { icon: 'info', label: 'Ask someone else', fn: function () { st.who = null; var i = st.picks.indexOf(p); if (i >= 0) st.picks.splice(i, 1); normalize(); go('who/' + s.id); } }); }
          normalize(); render();
        }, 3500);
      } else {
        toast('Posted on the TV: ' + esc(st.me.name) + ' needs a partner for ' + esc(s.t) + '.', { icon: 'duet' });
        setTimeout(function () { if (!p.open) return; p.open = false; p.with = ['kai']; p.invite = 'yes'; toast('Kai claimed your open duet.', { icon: 'duet' }); render(); }, 6000);
      }
      st.who = null; closeOverlay();
    },
    shMenu: function (a) { st.menu = st.menu === 'sh:' + a ? null : 'sh:' + a; render(); var m = $('.shmenu button:not(:disabled)'); if (m) m.focus(); },
    pmenu: function (a) { st.menu = st.menu === a ? null : a; render(); var m = $('.menu button:not(:disabled)'); if (m) m.focus(); },
    pmove: function (a) { var p = a.split('|'), was = st.picks.slice(); movePick(p[0], +p[1]); st.menu = null; reorderToast('picks', was, p[0]); render(); var h = drawerEl().querySelector('[data-handle="' + p[0] + '"]'); if (h) h.focus(); },
    cardFull: function () { st.cardFull = true; render(); var b = drawerEl().querySelector('.pbrow button'); if (b) b.focus(); },
    pswap: function (a) { closeOverlay(); setTimeout(function () { swapStart(a); }, 220); },
    premove: function (a) {
      var i = st.picks.findIndex(function (p) { return p.id === a; }); if (i < 0) return;
      var ps = spot(st.picks, i), p = st.picks.splice(i, 1)[0], meI = myIndex(), wasIn = meI >= 0, qs = wasIn ? spot(st.queue, meI) : null; st.menu = null;
      normalize(); render();
      toast(offline() ? 'Saved on this phone. ' + OFFWAIT : 'Removed ' + esc(S[p.song].t), lineUndo(function () { putBack(st.picks, p, ps); if (wasIn && myIndex() < 0) putBack(st.queue, { id: 'me', mine: true }, qs); normalize(); render(); }, null, { icon: 'minus' }));
    }
  };
  Object.assign(ACT, {
    plQueue: function (a) {
      var l = pl(a), k = l.songs.find(function (x) { return !inPicks(x) && S[x].ready !== 'cant'; });
      if (!k) { toast('Every song from ' + esc(l.name) + ' is already in your songs', { icon: 'check' }); return; }
      doAdd(k); render();
    },
    plAll: function (a, el) {
      if (el && el.dataset.close && st.overlay) closeOverlay();
      var l = pl(a), added = [], cant = 0, had = 0;
      l.songs.forEach(function (k) { if (S[k].ready === 'cant') cant++; else if (inPicks(k)) had++; else added.push(addPick(k, { quiet: false })); });
      if (!added.length) { toast((had ? 'All of ' + esc(l.name) + ' is already in your songs' : 'Nothing here can be made tonight'), { icon: 'info' }); return; }
      var i = myIndex();
      toast(added.length + ' added from ' + esc(l.name) + (cant ? ' · ' + cant + ' can\'t be made tonight' : '') + (i >= 0 ? '. You\'re ' + ordT(i + 1) + '.' : ''), { icon: 'check', label: 'Undo', fn: function () { added.forEach(function (p) { var j = st.picks.indexOf(p); if (j >= 0) st.picks.splice(j, 1); }); normalize(); render(); } });
      buzz(15); render();
    },
    plToggle: function (a) {
      var p = a.split('|'), l = pl(p[0]), k = p[1], j = l.songs.indexOf(k);
      if (j >= 0) { l.songs.splice(j, 1); toast('Removed from ' + esc(l.name), { icon: 'close', label: 'Undo', fn: function () { l.songs.splice(j, 0, k); render(); } }); }
      else { l.songs.push(k); toast('Saved to ' + esc(l.name), { icon: 'heart', label: 'Undo', fn: function () { var x = l.songs.indexOf(k); if (x >= 0) l.songs.splice(x, 1); render(); } }); }
      render();
    },
    plName: function (a) { var i = $('#plname'); if (i) { i.value = a; i.focus(); } },
    plCreate: function (a) {
      var name = ($('#plname').value || '').trim(), m = (a || '').split(':');
      if (!name) { st.plErr = true; render(); $('#plname').focus(); return; }
      st.plErr = false;
      if (m[0] === 'rename') { var r = pl(m[1]); r.name = name; toast('Renamed to ' + esc(name), { icon: 'check' }); go('playlist/' + r.id); return; }
      var l = { id: 'pl-n' + (++st.plSeq), name: name, songs: m[0] === 'song' ? [m[1]] : [] };
      st.playlists.unshift(l);
      toast(m[0] === 'song' ? 'Saved ' + esc(S[m[1]].t) + ' to ' + esc(name) : 'Made ' + esc(name), { icon: 'heart' });
      go(m[0] === 'song' ? 'sheet/' + m[1] : 'playlist/' + l.id);
    },
    plMove: function (a) { var p = a.split('|'); moveItem('pl:' + p[0], p[1], +p[2]); st.menu = null; render(); var h = $('[data-handle="' + p[1] + '"]'); if (h) h.focus(); },
    plRemove: function (a) {
      var p = a.split('|'), l = pl(p[0]), j = l.songs.indexOf(p[1]); if (j < 0) return;
      l.songs.splice(j, 1); st.menu = null; render();
      toast('Removed ' + esc(S[p[1]].t) + ' from ' + esc(l.name), { icon: 'close', label: 'Undo', fn: function () { l.songs.splice(j, 0, p[1]); render(); } });
    },
    plDelete: function (a) {
      var j = st.playlists.findIndex(function (x) { return x.id === a; }); if (j < 0) return; var l = st.playlists.splice(j, 1)[0];
      go('playlists');
      toast('Deleted ' + esc(l.name), { icon: 'close', label: 'Undo', fn: function () { st.playlists.splice(j, 0, l); render(); } });
    }
  });
  /* complete phone app: settings, host, shared states */
  function saveFlash(k) { st.saved = k; st.saveErr = null; clearTimeout(saveFlash.t); saveFlash.t = setTimeout(function () { if (st.saved === k) { st.saved = null; render(); } }, 1800); }
  function trySave(k, apply) {
    if (st.saveFail || st.conn === 'offline') { st.saveErr = k; st.saved = null; render(); if (st.conn === 'offline') toast(OFFMSG, { icon: 'wifi' }); return false; }
    apply(); saveFlash(k); render(); return true;
  }
  // H-08 (F24): a quiet toast, not a sheet. It switches by itself after a minute (between songs), with Undo after.
  var phaseT = null;
  function startPhaseAsk(to) {
    stopPhaseAsk(); st.paCd = 60; st.paTo = to;
    toast('<b>' + PHN[to] + ' in 1 min</b> · changes between songs', { icon: to === 'late' ? 'moon' : 'flame', label: 'Not yet', ms: 60000, fn: function () { ACT.paNo(); } });
    phaseT = setInterval(function () {
      if (document.hidden) return; st.paCd--;
      if (st.paCd <= 0) { var was = st.phase; stopPhaseAsk(); setPhase(to, true); toast('It\'s ' + PHN[to].toLowerCase() + ' now. The lights changed on every screen.', { icon: to === 'late' ? 'moon' : 'flame', label: 'Undo', fn: function () { setPhase(was, true); } }); }
    }, 1000);
  }
  function stopPhaseAsk() { clearInterval(phaseT); phaseT = null; }
  function moveQ(id, to) { var i = st.queue.findIndex(function (e) { return e.id === id; }); if (i < 0) return null; var e = st.queue.splice(i, 1)[0]; st.queue.splice(to < 0 ? st.queue.length : to, 0, e); return { e: e, i: i }; }
  Object.assign(ACT, {
    set: function (k) {
      trySave(k, function () {
        st.set[k] = !st.set[k];
        if (k === 'rm') { html.classList.toggle('rm', st.set.rm); var c = $('[data-devc="rm"]'); if (c) c.checked = st.set.rm; }
        if (k === 'keep' && !st.set.keep) st.set.login = false;
        if (k === 'auto' && st.set.auto) toast('Phases switch on their own again. You\'re asked first.', { icon: 'moon', ms: 3000 });
      });
    },
    setc: function (a) { var p = a.split('|'); trySave(p[0], function () { st.set[p[0]] = p[1]; }); },
    // R4C-05: back online, You're up starts its count again from 3
    reconnect: function () { st.conn = 'back'; var dc = $('[data-devc="off"]'); if (dc) dc.checked = false; if (st.screen === 'upnow' && st.myTurn && !st.myTurn.started) { st.cd = 3; startCountdown(); } render(); setTimeout(function () { if (st.conn === 'back') { st.conn = 'online'; render(); } }, 2000); },
    openLink: function () { go(st.left && st.me.name ? 'join-back' : 'join-name'); },
    joinBack: function () { st.joined = true; st.left = false; toast('Welcome back, ' + esc(st.me.name) + '.', { icon: 'check' }); go('discover', true); },
    someoneElse: function () { st.me = { name: '', slot: 2 }; st.left = false; go('join-name'); },
    login: function () {
      var pw = ($('#lgpw').value || ''), nm = ($('#lgname').value || '').trim();
      if (pw.length < 6 || !nm) { st.loginErr = true; render(); $('#lgpw').focus(); return; }
      st.loginErr = false; st.busy = 'login'; render();
      setTimeout(function () { st.busy = null; st.me.name = nm; st.set.keep = true; st.set.login = true; st.joined = true; st.left = false; toast('Logged in as ' + esc(nm) + '. Your playlists are here.', { icon: 'check' }); go('discover', true); }, 900);
    },
    nmSlot: function (a) { st.edit.slot = +a; render(); },
    nmSave: function () {
      var d = st.edit, n = (d.name || '').trim(), clash = null;
      Object.keys(P).forEach(function (k) { if (P[k].name.toLowerCase() === n.toLowerCase()) clash = P[k].name; });
      if (!n) { d.name = st.me.name; render(); return; }
      if (clash) { st.nameErr = clash; render(); var i = $('#nm2'); if (i) i.focus(); return; }
      if (st.saveFail || st.conn === 'offline') { toast('Couldn\'t save · Try again', { icon: 'alert' }); return; }
      st.me.name = n; st.me.slot = d.slot; st.nameErr = false; st.edit = null;
      toast('Saved. The TV and the line show ' + esc(n) + ' now.', { icon: 'check' }); go('you');
    },
    pwSave: function () {
      var a = $('#pw1').value || '', b = $('#pw2').value || '';
      st.pwErr = a.length < 6 ? 'short' : a !== b ? 'match' : null;
      if (st.pwErr) { render(); $('#pw1').focus(); return; }
      var had = st.set.login; st.set.login = true;
      toast(had ? 'Password changed. Other phones signed out.' : 'Password set. Log in as ' + esc(st.me.name) + ' on any phone.', { icon: 'check' }); go('account');
    },
    copyLink: function (u) { try { if (navigator.clipboard) navigator.clipboard.writeText('http://' + u).catch(function () {}); } catch (e) { /* no clipboard here */ } st.copied = true; render(); setTimeout(function () { st.copied = false; render(); }, 2000); },
    savePic: function () { toast('Saved to your photos.', { icon: 'check' }); },
    confirmYes: function (arg) {
      var m = arg.split(':'), k = m[0];
      if (k === 'leave') {
        var keep = { picks: st.picks.slice(), queue: st.queue.slice() };
        st.picks = []; st.queue = st.queue.filter(function (e) { return !e.mine; }); normalize(); st.joined = false; st.left = true; st.overlay = null;
        go('join-scan', true); toast('You left the room. Join again any time.', { icon: 'check' }); return;
      }
      if (k === 'logout') { st.set.keep = false; st.set.login = false; toast('Logged out on this phone.', { icon: 'check' }); go('you'); return; }
      if (k === 'delhist') { st.nights = []; st.hadHist = true; st.firstTimer = true; toast('Your history is deleted.', { icon: 'check' }); go('you'); return; }
      if (k === 'delpl') { ACT.plDelete(m[1]); return; }
      if (k === 'endsong') { finishMine(true); return; }

      if (k === 'signout') { toast('Other phones signed out.', { icon: 'check' }); go('account'); return; }
      if (k === 'endnight') { stopCountdown(); clearInterval(singTimer); st.endedByMe = true; st.endedBy = 'me'; toast('The TV is playing the finale.', { icon: 'moon', tv: me() + ' ended the night' }); go('ended', true); return; }
      if (k === 'delcrate') {
        var j = st.crates.findIndex(function (c) { return c.id === m[1]; }); if (j < 0) return; var c = st.crates.splice(j, 1)[0], wasF = st.featured === c.id; if (wasF) st.featured = null;
        go('host-crates'); toast('Deleted ' + esc(c.name), { icon: 'close', tv: me() + ' deleted the ' + c.name + ' crate', label: 'Undo', fn: function () { st.crates.splice(j, 0, c); if (wasF) st.featured = c.id; render(); } }); return;
      }
      if (k === 'rmperson') {
        var pid = m[1], outQ = takeOut(st.queue, function (e) { return e.who === pid || e.with === pid; }), outP = takeOut(st.pool, function (e) { return e.who === pid; }); normalize();
        lineHome(); toast('Removed ' + esc(person(pid).name) + ' from the room', lineUndo(function () { outQ.forEach(function (x) { putBack(st.queue, x.e, x.s); }); outP.forEach(function (x) { putBack(st.pool, x.e, x.s); }); render(); }, null, { icon: 'minus', tv: me() + ' removed ' + person(pid).name })); return;
      }
    },
    oneMore: function () { st.lastSong = true; toast('The next song is the last one. The TV says “Last song”.', { icon: 'mic' }); go(st.baseRoute || 'discover'); },
    undoEnd: function () { st.endedByMe = false; toast('The party\'s back on. The line is kept.', { icon: 'check' }); go('discover'); },
    keepSongs: function () { st.set.keep = true; toast('Kept for next time.', { icon: 'heart' }); render(); },
    joinAgain: function () { st.left = true; go('join-back'); },
    chk: function (a) {
      var p = a.split('|'), c = st.checks.find(function (x) { return x.id === p[0]; });
      if (p[1] === 'ready') { c.state = 'ready'; toast(chkMeta(c.id).name + ': ready', { icon: 'check', ms: 2500 }); }
      else if (p[1] === 'skip') { c.state = 'skip'; toast('Skipped for tonight. Only ready songs will show.', { icon: 'clock', label: 'Undo', fn: function () { c.state = 'not'; render(); } }); }
      else { c.state = 'checking'; setTimeout(function () { c.state = c.id === 'sound' ? 'you' : 'ready'; render(); }, 1500); }
      render();
    },
    startParty: function () { st.started = true; st.setupDone = true; leavePreParty(); toast('The party\'s on. The TV shows the join QR.', { icon: 'mic' }); go('discover'); },
    hpause: function () { if (!st.now) return; if (offline()) { toast(OFFMSG, { icon: 'wifi' }); return; } if (locked('pause')) { go('locked/pause'); return; } st.paused = !st.paused; toast(st.paused ? 'Paused.' : 'Playing again.', { icon: st.paused ? 'pause' : 'play', tv: st.paused ? 'Paused by ' + me() + '. Back in a moment' : me() + ' pressed play', label: 'Undo', fn: function () { st.paused = !st.paused; render(); } }); render(); },
    hskip: function () {
      if (!st.now) return;
      if (st.now.mine) { go('confirm/endsong'); return; } // R3-02: your own song asks first, as the Singing screen does
      if (offline()) { toast(OFFMSG, { icon: 'wifi' }); return; }
      if (locked('skip')) { go('locked/skip'); return; }
      var pn = clone(st.now), t = S[pn.song].t, who = person(pn.who).name;
      nextTurn(); st.paused = false;
      if (st.myTurn) { toast('You skipped ' + esc(who) + '\'s ' + esc(t) + '.', { icon: 'skip', tv: me() + ' skipped the song' }); return; } // your own turn started: that isn't undone
      // R3-01: Undo puts the skipped song back on, and the song that started goes back to the front of the line
      toast('You skipped ' + esc(who) + '\'s ' + esc(t) + '.', lineUndo(function () { var c = st.now; if (c) { var e = { id: c.id, who: c.who, song: c.song }; if (c.with) e.with = c.with; st.queue.unshift(e); } st.now = pn; normalize(); render(); }, null, { icon: 'skip', tv: me() + ' skipped the song' }));
    },
    hrestart: function () {
      if (!st.now) return; if (offline()) { toast(OFFMSG, { icon: 'wifi' }); return; } var n = st.now, was = n.left, t = st.myTurn ? st.myTurn.t : 0;
      if (n.mine && st.myTurn) st.myTurn.t = 0; n.left = secs(S[n.song].len);
      toast('Restarted ' + esc(S[n.song].t) + ' from the top.', { icon: 'restart', tv: me() + ' restarted the song', label: 'Undo', fn: function () { n.left = was; if (st.myTurn) st.myTurn.t = t; render(); } });
      render();
    },
    hphase: function (a) { var v = a.split('|')[1]; ACT.phPick(v); },
    feature: function (id) {
      var was = st.featured; st.featured = id || null; st.menu = null;
      var c = id && crateById(id);
      toast(c ? 'Featured ' + esc(c.name) + '. On every phone now, and on the TV.' : 'Stopped featuring.', { icon: 'star', tv: c ? me() + ' featured ' + c.name : me() + ' stopped featuring a crate', label: 'Undo', fn: function () { st.featured = was; render(); } });
      render();
    },
    hplay: function (id) {
      if (offline()) { toast(OFFMSG, { icon: 'wifi' }); return; }
      var i = byId(st.queue, id); if (i < 0) return; var s0 = spot(st.queue, i), r = moveQ(id, 0);
      toast(esc(S[songOf(r.e)].t) + ' plays next.', lineUndo(function () { unmove(st.queue, id, s0); render(); }, leftLine(function () { return st.queue; }, id), { icon: 'play', tv: me() + ' moved ' + names(r.e) + '\'s song up' }));
      afterQueueChange(); lineHome();
    },
    hremove: function (id) {
      var i = byId(st.queue, id); if (i < 0) return; var e = st.queue[i], own = isMine(e);
      if (offline() && !own) { toast(OFFMSG, { icon: 'wifi' }); return; } // R3-06: offline, only your own song can come out (it waits on this phone)
      var s0 = spot(st.queue, i), nm = e.mine ? 'your' : person(e.who).name + '\'s', t = S[songOf(e)].t; st.queue.splice(i, 1); normalize();
      lineHome();
      // R3-15: one line. The TV line shows for someone else's song, and never offline (nobody can be told).
      toast(offline() ? 'Saved on this phone. ' + OFFWAIT : 'Removed ' + esc(nm) + ' ' + esc(t), lineUndo(function () { putBack(st.queue, e, s0); normalize(); render(); }, function () { return e.mine && myIndex() >= 0 ? 'you\'re back in the line' : ''; }, { icon: 'minus', tv: own || offline() ? null : me() + ' took ' + person(e.who).name + '\'s song out' }));
    },
    paNo: function () { stopPhaseAsk(); toast('Staying put. We\'ll ask again in 30 minutes at most.', { icon: 'clock' }); },
    newCrate: function (name) { var id = 'c' + (++st.crSeq); st.crates.push({ id: id, name: name || 'New crate', songs: [] }); toast('Made ' + esc(name || 'a new crate') + '. Add songs next.', { icon: 'host' }); go('crate-edit/' + id); },
    crRemove: function (a) { var p = a.split('|'), c = crateById(p[0]), j = c.songs.indexOf(p[1]); if (j < 0) return; c.songs.splice(j, 1); render(); toast('Removed ' + esc(S[p[1]].t) + ' from ' + esc(c.name), { icon: 'close', label: 'Undo', fn: function () { c.songs.splice(j, 0, p[1]); render(); } }); },
    crFeat: function (id) { saveFlash('cr-f'); ACT.feature(st.featured === id ? '' : id); },
    crHide: function (id) { var c = crateById(id); c.hidden = !c.hidden; if (c.hidden && st.featured === id) st.featured = null; saveFlash('cr-h'); render(); },
    crPhase: function (a) { var p = a.split('|')[1].split('~'), c = crateById(p[0]); c.phase = p[1] === 'none' ? null : p[1]; saveFlash('cr-p'); render(); },
    crTick: function (k) { var s2 = st.pick.sel, i = s2.indexOf(k); if (i >= 0) s2.splice(i, 1); else s2.push(k); render(); },
    crAdd: function (id) { var c = crateById(id), add = st.pick.sel.slice(); add.forEach(function (k) { c.songs.push(k); }); st.pick = null; go('crate-edit/' + id); toast('Added ' + add.length + ' song' + (add.length === 1 ? '' : 's') + ' to ' + esc(c.name), { icon: 'check', label: 'Undo', fn: function () { c.songs = c.songs.filter(function (k) { return add.indexOf(k) < 0; }); render(); } }); }
  });
  // Reorder by key: 'picks' or 'pl:<playlist id>'
  function moveItem(key, id, d) {
    if (key === 'picks') { movePick(id, d); return; }
    if (key === 'hq') { var qi = st.queue.findIndex(function (e) { return e.id === id; }), qj = qi + d; if (qi < 0 || qj < 0 || qj >= st.queue.length) return; moveQ(id, qj); announce('Moved to ' + ordT(qj + 1) + ' in line'); return; }
    var l = key.slice(0, 3) === 'cr:' ? crateById(key.slice(3)) : pl(key.slice(3)), i = l.songs.indexOf(id), j = i + d; if (i < 0 || j < 0 || j >= l.songs.length) return;
    l.songs.splice(i, 1); l.songs.splice(j, 0, id); announce('Moved ' + S[id].t + ' to ' + ordT(j + 1));
  }
  function target(k) {
    if (k === 'prev') return st.prev;
    if (k === 'turn') return st.myTurn;
    if (k === 'deck') { var e = st.queue[myIndex()]; return e && e.mine ? nextPick() : e; }
  }
  function movePick(id, d) {
    var i = st.picks.findIndex(function (p) { return p.id === id; }), j = i + d;
    if (i < 0 || j < 0 || j >= st.picks.length) return;
    var p = st.picks.splice(i, 1)[0]; st.picks.splice(j, 0, p);
    var np = nextPick(); announce('New order saved. Next up: ' + S[np.song].t);
  }

  document.addEventListener('click', function (e) {
    if (noClick) { noClick = false; e.preventDefault(); return; }
    var a = e.target.closest('[data-act]'), g = e.target.closest('[data-go]');
    if (st.menu && !e.target.closest('.menu') && !(a && (a.dataset.act === 'pmenu' || a.dataset.act === 'shMenu'))) { st.menu = null; if (!a && !g) { render(); return; } }
    if (a && !a.disabled) { e.preventDefault(); var f = ACT[a.dataset.act]; if (f) f(a.dataset.arg, a); return; }
    if (g) { e.preventDefault(); go(g.dataset.go); }
  });
  document.addEventListener('keydown', function (e) {
    if (grabKey(e)) return;
    if (e.key === 'Escape') { if (st.menu) { st.menu = null; render(); } else if (st.overlay) closeOverlay(); else if (st.side && isWide()) ACT.sideClose(); }
    if (e.key === 'ArrowUp' && e.target.classList && e.target.classList.contains('nbh')) { e.preventDefault(); ACT.drawer(e.target.dataset.arg); return; }
    var h = e.target.closest && e.target.closest('[data-handle]');
    if (h && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); var id = h.dataset.handle, key = h.closest('[data-sort]').dataset.sort; moveItem(key, id, e.key === 'ArrowUp' ? -1 : 1); render(); var n = $('[data-handle="' + id + '"]'); if (n) n.focus(); }
    if (e.target.id === 'q' && e.key === 'Enter') e.target.blur();
    if (e.target.id === 'code' && e.key === 'Enter') ACT.code();
    if (e.target.id === 'nm' && e.key === 'Enter') ACT.nameNext();
    if (e.target.id === 'nm2' && e.key === 'Enter') ACT.nmSave();
    if ((e.target.id === 'lgpw' || e.target.id === 'lgname') && e.key === 'Enter') ACT.login();
    if (e.target.id === 'pw2' && e.key === 'Enter') ACT.pwSave();
    if (e.target.id === 'plname' && e.key === 'Enter') { var pc = $('[data-act="plCreate"]'); if (pc) ACT.plCreate(pc.dataset.arg); }
  });
  document.addEventListener('input', function (e) {
    if (e.target.id === 'nm2' && st.edit) { st.edit.name = e.target.value; if (st.nameErr) { st.nameErr = false; render(); } }
    if (e.target.id === 'crname') { var cc = crateById(st.arg); if (cc) cc.name = e.target.value || 'Crate'; }
    if (e.target.id === 'crq' && st.pick) { st.pick.q = e.target.value; render(); }
    if (e.target.id === 'code') { var gb = $('[data-act="code"]'), ok6 = e.target.value.replace(/\s+/g, '').length === 6; if (gb) gb.disabled = !ok6; var rh = $('#codeHint'); if (rh) rh.hidden = ok6; }
    if (e.target.id === 'q') { st.q = e.target.value; var r = $('#sres'); if (r) r.innerHTML = searchResults(); var c = $('.sfield .clr'); if (c) c.hidden = !st.q; }
  });
  function bindName() {
    var n = $('#nm'); if (!n) return;
    n.oninput = function () { st.me.name = n.value; st.clashOk = false; $('#nameAux').innerHTML = nameAux(); $('#nameGo').innerHTML = nameGo(); };
  }

  /* drag to reorder picks, and drag a sheet down to close it */
  var dragging = null, pendingRender = false;
  document.addEventListener('pointerdown', function (e) {
    var h = e.target.closest('[data-handle]');
    if (h) {
      var rowEl = h.closest('.sortable'), list = rowEl.parentNode;
      dragging = { kind: 'pick', row: rowEl, list: list, y: e.clientY, moved: false, id: h.dataset.handle };
      h.setPointerCapture(e.pointerId); rowEl.classList.add('drag'); e.preventDefault(); return;
    }
    var g = e.target.closest('[data-grab]');
    if (g) { var sh = g.closest('.sheet'); dragging = { kind: 'sheet', sheet: sh, y: e.clientY, dy: 0 }; g.setPointerCapture(e.pointerId); sh.classList.add('dragging'); }
  });
  document.addEventListener('pointermove', function (e) {
    if (!dragging) return;
    var dy = e.clientY - dragging.y;
    if (dragging.kind === 'sheet') { dragging.dy = Math.max(0, dy); dragging.sheet.style.transform = 'translateY(' + dragging.dy + 'px)'; return; }
    var r = dragging.row, sib;
    if (Math.abs(dy) > 3) dragging.moved = true;
    r.style.transform = 'translateY(' + dy + 'px)';
    if (dy > 0 && (sib = nextRow(r, 1)) && dy > sib.offsetHeight / 2) { r.parentNode.insertBefore(sib, r); dragging.y += sib.offsetHeight + gap(r); r.style.transform = 'translateY(' + (e.clientY - dragging.y) + 'px)'; }
    else if (dy < 0 && (sib = nextRow(r, -1)) && -dy > sib.offsetHeight / 2) { r.parentNode.insertBefore(r, sib); dragging.y -= sib.offsetHeight + gap(r); r.style.transform = 'translateY(' + (e.clientY - dragging.y) + 'px)'; }
  });
  function nextRow(r, d) { var x = d > 0 ? r.nextElementSibling : r.previousElementSibling; while (x && !x.matches('.sortable')) x = d > 0 ? x.nextElementSibling : x.previousElementSibling; return x; }
  function gap(r) { return parseFloat(getComputedStyle(r.parentNode).rowGap) || 0; }
  function endDrag() {
    if (!dragging) return; var d = dragging; dragging = null;
    if (d.kind === 'sheet') {
      d.sheet.classList.remove('dragging');
      if (d.dy >= 4) noClick = true; // a drag on the drawer's grab zone isn't also a tap on it
      if (d.dy > d.sheet.offsetHeight / 3) closeOverlay(); else { d.sheet.style.transform = ''; if (d.dy < 4) { /* a tap on the handle: nothing */ } }
      if (pendingRender) { pendingRender = false; render(); }
      return;
    }
    d.row.classList.remove('drag'); d.row.style.transform = '';
    var order = $$('.sortable', d.list).map(function (x) { return x.dataset.item; }), key = d.list.dataset.sort;
    if (key === 'picks' || key === 'hq' || key.slice(0, 3) === 'pl:') {
      var was = grabList(key).slice();
      var rank = function (x) { var k = order.indexOf(idOf(x)); return k < 0 ? order.length + was.indexOf(x) : k; }; // a failed song has no grip: it stays after the others
      grabList(key).sort(function (a, b) { return rank(a) - rank(b); });
      if (reorderToast(key, was, d.id)) announce(key === 'picks' ? 'New order saved. Next up: ' + S[nextPick().song].t : 'New order saved');
      if (key.slice(0, 3) === 'pl:') announce('Moved ' + grabName(key, d.id) + ' to ' + ordT(grabIdx(key, d.id) + 1));
    } else { var l = key.slice(0, 3) === 'cr:' ? crateById(key.slice(3)) : pl(key.slice(3)); if (l.songs.join() !== order.join()) { l.songs = order; announce('New order saved'); } }
    pendingRender = false; render();
  }
  document.addEventListener('pointerup', endDrag);
  document.addEventListener('pointercancel', endDrag);

  /* LINE-EDIT.md: reordering the line, in Everyone (key 'hq') or Mine ('picks'), always ends in a toast with Undo */
  // R4A-09: a playlist ('pl:<id>') reorders with the same grip, keys and Undo as the line
  function grabList(key) { if (key.slice(0, 3) === 'pl:') { var l = pl(key.slice(3)); return l ? l.songs : []; } return key === 'hq' ? st.queue : st.picks; }
  function grabIdx(key, id) { return byId(grabList(key), id); }
  function grabName(key, id) { var x = grabList(key)[grabIdx(key, id)]; return x ? S[key === 'hq' ? songOf(x) : key.slice(0, 3) === 'pl:' ? x : x.song].t : ''; }
  function reorderToast(key, was, id) {
    var ids = function (L) { return L.map(idOf).join(); };
    if (ids(was) === ids(grabList(key))) return false;
    // R3-01: Undo moves just this song back beside its old neighbour, in the line as it is by then
    var s0 = spot(was, byId(was, id)), undo = function () { unmove(grabList(key), id, s0); if (key === 'picks') normalize(); render(); announce('Order put back'); };
    var gone = leftLine(function () { return grabList(key); }, id);
    if (key === 'hq') { toast('Moved. Everyone\'s phone updates.', lineUndo(undo, gone, { icon: 'check', tv: me() + ' changed the order' })); return true; }
    if (key.slice(0, 3) === 'pl:') { toast('Moved ' + esc(grabName(key, id)) + '.', { icon: 'check', label: 'Undo', fn: undo }); return true; }
    normalize();
    toast(offline() ? 'Saved on this phone. ' + OFFWAIT : 'Moved ' + esc(grabName(key, id)) + '. Next up: ' + esc(S[nextPick().song].t) + '.', lineUndo(undo, gone, { icon: 'check' }));
    return true;
  }
  /* Keyboard reorder on a drawer grip: Space picks the row up, the arrow keys move it, Space (or Enter) drops it
     with Undo, Escape puts it back. Arrow keys alone don't move anything, so a stray key press can't reorder the line. */
  // The grip lives in the drawer, the side panel or a page (Host controls): focus goes back to the one in use
  var grabRoot = null;
  function refocusGrip(id) { var n = (grabRoot || drawerEl()).querySelector('[data-handle="' + id + '"]'); if (n) n.focus(); }
  function grabStart(key, id, root) {
    grabRoot = root || null; st.grab = { key: key, id: id, was: grabList(key).slice() }; st.menu = null; render(); refocusGrip(id);
    announce('Picked up ' + grabName(key, id) + ', ' + ordT(grabIdx(key, id) + 1) + ' of ' + grabList(key).length + '. Use the arrow keys to move it, Space to drop it, Escape to put it back.');
  }
  function grabDrop(stay) {
    var g = st.grab; if (!g) return; st.grab = null;
    var moved = reorderToast(g.key, g.was, g.id); render(); if (!stay) refocusGrip(g.id);
    announce('Dropped ' + grabName(g.key, g.id) + ' at ' + ordT(grabIdx(g.key, g.id) + 1) + (moved ? '. Undo is in the message.' : '. Nothing moved.'));
  }
  function grabCancel() {
    var g = st.grab; st.grab = null;
    unmove(grabList(g.key), g.id, spot(g.was, byId(g.was, g.id))); if (g.key === 'picks') normalize();
    render(); refocusGrip(g.id); announce('Put back. ' + grabName(g.key, g.id) + ' is ' + ordT(grabIdx(g.key, g.id) + 1) + ' again.');
  }
  function grabKey(e) {
    var h = e.target.closest && e.target.closest('[data-handle]'), l = h && h.closest('[data-sort="hq"],[data-sort="picks"],[data-sort^="pl:"]');
    if (!l) return false;
    var id = h.dataset.handle, key = l.dataset.sort, g = st.grab && st.grab.id === id;
    if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (g) grabDrop(); else { if (st.grab) grabDrop(true); grabStart(key, id, h.closest('#panel,#layer,#view')); } return true; }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      if (!g) { announce('Press Space to pick up ' + grabName(key, id) + ' first.'); return true; }
      var L = grabList(key), i = grabIdx(key, id), j = i + (e.key === 'ArrowUp' ? -1 : 1);
      if (j >= 0 && j < L.length) { L.splice(j, 0, L.splice(i, 1)[0]); render(); refocusGrip(id); }
      announce(grabName(key, id) + ', ' + ordT(grabIdx(key, id) + 1) + ' of ' + L.length + (j < 0 ? '. It\'s at the top.' : j >= L.length ? '. It\'s at the bottom.' : ''));
      return true;
    }
    if (e.key === 'Escape' && g) { e.preventDefault(); grabCancel(); return true; }
    return false;
  }
  // Focus leaving a picked-up row drops it where it is (a re-render puts focus straight back, so wait a tick)
  document.addEventListener('focusout', function () { if (st.grab) setTimeout(function () { var a = document.activeElement; if (st.grab && !(a && a.dataset && a.dataset.handle === st.grab.id)) grabDrop(true); }, 0); });

  /* LINE-EDIT.md: swipe an editable line row left to remove it. Touch only, and not on a wide screen with a mouse.
     The row follows the finger and Remove shows behind it. Let go past half of Remove's width and it stays open (tap
     Remove); past 60% of the row it's removed, with Undo in the toast; before that it snaps back (motion.duration.ui). */
  // R3-13: a touch laptop (any coarse pointer) keeps swipe and visible controls, even with a trackpad
  var swipe = null, swOpen = null, FINEHOVER = matchMedia('(hover: hover) and (pointer: fine) and (not (any-pointer: coarse))');
  var swW = function () { return 2 * (parseFloat(getComputedStyle(html).getPropertyValue('--enc-size-tap-min')) || 44); };
  function swSet(r, x, anim) {
    r.classList.toggle('swset', !!anim && !RM()); r.style.transform = x ? 'translateX(' + x + 'px)' : '';
    var b = r.querySelector('.swx'); if (b) b.style.width = Math.max(0, -x) + 'px';
  }
  function swClose(r) {
    if (swOpen === r) swOpen = null; swSet(r, 0, true);
    setTimeout(function () { if (swOpen === r || (swipe && swipe.r === r)) return; r.classList.remove('swiping', 'swset', 'far'); var b = r.querySelector('.swx'); if (b) b.remove(); }, RM() ? 0 : 340);
  }
  function swRemove(r) {
    var a = r.dataset.swipe.split('|'); swOpen = null; swipe = null; buzz(15);
    var done = function () { ACT[a[0]](a.slice(1).join('|')); };

    if (RM()) { done(); return; }
    swSet(r, -r.offsetWidth, true); setTimeout(done, 320);
  }
  ACT.swRemove = function (a, el) { var r = el && el.closest('.lrow[data-swipe]'); if (r) swRemove(r); };
  document.addEventListener('pointerdown', function (e) {
    if (swOpen && !swOpen.contains(e.target)) swClose(swOpen);
    if (e.pointerType !== 'touch' || (isWide() && FINEHOVER.matches) || st.grab) return;
    var r = e.target.closest && e.target.closest('.lrow[data-swipe]');
    if (!r || e.target.closest('[data-handle],.swx')) return;
    swipe = { r: r, x0: e.clientX, y0: e.clientY, base: swOpen === r ? -swW() : 0, x: 0, on: false };
  });
  document.addEventListener('pointermove', function (e) {
    var s = swipe; if (!s) return;
    var dx = e.clientX - s.x0, dy = e.clientY - s.y0;
    if (!s.on) {
      // R3-08: a direction lock. The swipe engages only once sideways movement clearly wins (more than twice the vertical,
      // past a 10 px slop). Anything else, including a diagonal thumb arc, stays a scroll.
      var ax = Math.abs(dx), ay = Math.abs(dy);
      if (ay > 10 && ax <= 2 * ay) { swipe = null; return; } // that's a scroll: leave it to the page
      if (ax <= 10 || ax <= 2 * ay) return;
      s.on = true; s.x0 = e.clientX; dx = 0; s.r.classList.add('swiping'); s.r.classList.remove('swset');
      if (!s.r.querySelector('.swx')) s.r.insertAdjacentHTML('beforeend', SWX());
    }
    var x = Math.min(0, s.base + dx), far = -x > s.r.offsetWidth * 0.6;
    if (far !== s.r.classList.contains('far')) { s.r.classList.toggle('far', far); if (far) buzz(10); }
    s.x = x; swSet(s.r, x, false);
  });
  function endSwipe(e) {
    var s = swipe; swipe = null; if (!s) return;
    if (!s.on) { if (swOpen === s.r) swClose(s.r); return; } // a tap on an open row closes it
    noClick = true; setTimeout(function () { noClick = false; }, 0);
    var ok = e.type !== 'pointercancel';
    if (ok && -s.x > s.r.offsetWidth * 0.6) swRemove(s.r);
    else if (ok && -s.x >= swW() / 2) { swOpen = s.r; s.r.classList.remove('far'); swSet(s.r, -swW(), true); }
    else swClose(s.r);
    if (pendingRender) { pendingRender = false; setTimeout(render, RM() ? 0 : 340); }
  }
  document.addEventListener('pointerup', endSwipe);
  document.addEventListener('pointercancel', endSwipe);
  function SWX() { return '<button class="swx" data-act="swRemove" tabindex="-1" aria-hidden="true">' + ic('minus') + '<span>Remove</span></button>'; }
  // R3-09: the first time The line opens on a touch screen, your own row slides half of Remove's width open, then snaps back
  var PEEKK = 'enc-swipe-peek';
  function swipePeek(root) {
    if (RM() || !COARSE.matches || (isWide() && FINEHOVER.matches)) return;
    try { if (localStorage.getItem(PEEKK)) return; localStorage.setItem(PEEKK, '1'); } catch (e) { return; }
    setTimeout(function () {
      var r = root.querySelector('.dline .lrow.mine[data-swipe], .dline .lrow.mrow[data-swipe]'); if (!r || swipe || swOpen) return;
      if (!r.querySelector('.swx')) r.insertAdjacentHTML('beforeend', SWX());
      swSet(r, -swW() / 2, true); setTimeout(function () { if (!swipe || swipe.r !== r) swClose(r); }, 520);
    }, 400);
  }

  /* Owner rule (variant C): while the on-screen keyboard is up (a text field has focus), the pill and the tab bar
     hide so they take no space, and come back when it closes. focusin/focusout stand in for the keyboard here;
     visualViewport resize catches a real one. On a wide screen only the docked strip hides; the rail stays (WIDE.md). */
  // The dock contract (HANDOFF gate claim 3): publish the bar's height as --dock-h (and --nbh, which the toasts read).
  // 0 when there's no bar and while the keyboard has hidden it. On a wide screen it's the docked strip's height.
  function pubDock() {
    var sec = $('#view .scr'), nb = sec && sec.querySelector('.nb'), ph = $('#ph'); if (!ph) return;
    var top = nb && nb.getBoundingClientRect().top < sec.getBoundingClientRect().top + 8;
    var h = nb && !top && getComputedStyle(nb).visibility !== 'hidden' && getComputedStyle(nb).position !== 'absolute' ? nb.offsetHeight + 'px' : '0px';
    ph.style.setProperty('--dock-h', h); ph.style.setProperty('--nbh', h); html.style.setProperty('--dock-h', h);
  }
  var TEXTY = /^(text|search|email|tel|url|password|number)$/;
  var kbField = function (el) { return !!el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && TEXTY.test(el.type || 'text')) || el.isContentEditable); };
  var setKb = function (on) { if (html.classList.contains('kb') === on) return; html.classList.toggle('kb', on); pubDock(); };
  // WIDE.md: the rule is for an on-screen keyboard, so a focused field hides the bars only on a touch screen
  // (pointer: coarse), or in the phone layout (so the phone prototype behaves the same in a desktop browser).
  // A laptop with a mouse keeps its rail and strip while you type in Search.
  var kbRule = function () { return COARSE.matches || PHONEW.matches; };
  document.addEventListener('focusin', function (e) { if (kbField(e.target) && kbRule()) setKb(true); });
  document.addEventListener('focusout', function () { setTimeout(function () { if (!kbField(document.activeElement)) setKb(false); }, 0); }); // a re-render puts focus back on the same field
  if (window.visualViewport) visualViewport.addEventListener('resize', function () { if (visualViewport.height < innerHeight * 0.75) setKb(true); else if (!kbField(document.activeElement)) setKb(false); });

  /* Now bar: drag or swipe the bar up and the drawer follows the finger. Cheer, Get ready and the places don't start a drag. */
  var barDrag = null, noClick = false;
  var wideBar = isWide; // wide screen: the strip is docked and the drawer is a side panel, so there's no pull-up
  document.addEventListener('pointerdown', function (e) {
    var bar = e.target.closest && e.target.closest('.nowbar[data-drag]');
    if (!bar || e.button > 0 || e.target.closest('[data-nodrag]') || st.overlay || wideBar()) return;
    barDrag = { y0: e.clientY, t0: performance.now(), moved: false, at: drawerAt(), ty: 0 };
  });
  document.addEventListener('pointermove', function (e) {
    var d = barDrag; if (!d) return;
    var dy = e.clientY - d.y0;
    if (!d.moved) {
      if (dy > -6) return;
      d.moved = true; layer.innerHTML = OV.now(d.at); layer.hidden = false; layer.classList.add('noanim');
      d.sh = layer.querySelector('.sheet'); d.sc = layer.querySelector('.scrim'); d.sh.classList.add('dragging'); d.H = d.sh.offsetHeight;
      $('.nowbar').classList.add('drag');
    }
    d.ty = Math.max(0, Math.min(d.H, d.H + dy));
    d.sh.style.transform = 'translateY(' + d.ty + 'px)'; d.sc.style.opacity = String(1 - d.ty / d.H);
  });
  function endBar(e) {
    var d = barDrag; barDrag = null; if (!d) return;
    if (!d.moved) { if (pendingRender) { pendingRender = false; render(); } return; }
    noClick = true; setTimeout(function () { noClick = false; }, 0);
    var v = (e.clientY - d.y0) / Math.max(1, performance.now() - d.t0), open = v < -0.4 || (v <= 0.4 && d.ty < d.H * 0.55);
    d.sh.classList.remove('dragging'); d.sh.classList.add('settle');
    d.sh.style.transform = open ? 'translateY(0)' : 'translateY(' + d.H + 'px)'; d.sc.style.opacity = open ? '1' : '0';
    setTimeout(function () {
      pendingRender = false;
      if (open) { st.ovSettled = true; go('now/' + d.at); }
      else { layer.hidden = true; layer.innerHTML = ''; layer.classList.remove('noanim'); render(); }
    }, RM() ? 0 : 200);
  }
  document.addEventListener('pointerup', endBar);
  document.addEventListener('pointercancel', endBar);

  /* ------------------------------------------------------------ dev panel */
  function setPhase(p, quiet) {
    st.phase = p; html.dataset.phase = p;
    var v = D.phaseShelf[p];
    if (!quiet) toast('The lights change: ' + esc(v.voice), { icon: p === 'late' ? 'moon' : p === 'warmup' ? 'star' : 'flame', ms: 3000 });
    render();
  }
  var DEV = {
    toggle: function () { var p = $('#devp'), b = $('#devt'); p.hidden = !p.hidden; b.setAttribute('aria-expanded', String(!p.hidden)); },
    advance: function () { if (!st.joined) autoJoin(); if (st.myTurn && st.screen === 'upnow' && !st.myTurn.started) { beginSong(); return; } if (st.myTurn) { finishMine(); return; } nextTurn(); },
    myturn: function () { if (!st.joined) autoJoin(); if (st.myTurn) { go(st.myTurn.started ? 'singing' : 'upnow'); return; } if (!nextPick() && myIndex() < 0) addPick('valerie', { quiet: true }); startMyTurn(); },
    invite: function () { if (!st.joined) autoJoin(); makeInvite(); },
    phase: function (a) { setPhase(a); },
    fail: function (a, el) { st.failNext = el.checked; },
    first: function (a, el) { st.firstTimer = el.checked; render(); },
    rm: function (a, el) { html.classList.toggle('rm', el.checked); st.set.rm = el.checked; render(); },
    off: function (a, el) { st.conn = el.checked ? 'offline' : 'online'; if (el.checked) st.checkedAt = nowHM(); if (!el.checked) ACT.reconnect(); else render(); },
    loading: function (a, el) { st.loadAll = el.checked; render(); },
    fails: function (a, el) { st.saveFail = el.checked; st.saveErr = null; render(); },
    jumps: function () { DEV.toggle(); var j = $('.side nav'); if (j) j.scrollIntoView({ behavior: RM() ? 'auto' : 'smooth' }); },
    phaseask: function () { if (!st.joined) autoJoin(); go('phaseask/' + (st.phase === 'late' ? 'peak' : 'late')); },
    // R4C-15, R4C-16: the phone names who ended the night or took you out, as the TV does
    endnight: function () { if (!st.joined) autoJoin(); stopCountdown(); clearInterval(singTimer); st.myTurn = null; st.endedBy = actor(); go('ended', true); },
    removed: function () { if (!st.joined) autoJoin(); stopCountdown(); st.picks = []; st.queue = st.queue.filter(function (e) { return !e.mine; }); normalize(); st.joined = false; st.left = true; st.removedBy = actor(); go('removed', true); },

    big: function (a, el) { setBig(el.checked); render(); },
    nbhint: function () { try { localStorage.removeItem(HINTK); } catch (e) { /* no storage */ } st.dotSeen = {}; st.hintOn = false; if (!st.joined) autoJoin(); if (st.overlay || NONB[st.screen]) go('discover'); else render(); },
    reset: function () { stopCountdown(); clearInterval(singTimer); stopPreview(); var ph = st.phase; st = fresh(); st.phase = ph; st.set.rm = html.classList.contains('rm'); lastScreen = null; stopPhaseAsk(); $('#toasts').innerHTML = ''; go('join-scan'); }
  };
  document.addEventListener('click', function (e) { var b = e.target.closest('[data-dev]'); if (!b) return; if (b.type !== 'checkbox') e.preventDefault(); DEV[b.dataset.dev](b.dataset.arg, b);
    // on a phone-sized screen the panel covers the app, so time-moving actions close it
    if (/^(advance|myturn|invite|reset|phaseask|endnight|removed)$/.test(b.dataset.dev) && matchMedia('(max-width: 30em)').matches) { $('#devp').hidden = true; $('#devt').setAttribute('aria-expanded', 'false'); } });
  document.addEventListener('change', function (e) { var b = e.target.closest('[data-devc]'); if (b) DEV[b.dataset.devc](null, b); });
  // Dev › Open in a device frame (phone/, tablet/): the frame opens at the screen you're on
  document.addEventListener('click', function (e) { var a = e.target.closest('a[data-view]'); if (a) a.href = a.dataset.view + location.search + location.hash; });
  function syncDev() {
    $$('[data-dev="phase"]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.arg === st.phase)); });
    var s = $('#devst'); if (!s) return;
    var i = myIndex();
    s.innerHTML = 'Now: <b>' + (st.now ? esc(st.now.mine ? 'you' : person(st.now.who).name) + ' · ' + esc(S[st.now.song].t) : 'nobody') + '</b><br>You: <b>' + (st.myTurn ? (st.myTurn.started ? 'singing' : 'up now') : i >= 0 ? ordT(i + 1) + ' in line' : 'not in line') + '</b> · picks <b>' + st.picks.length + '</b>';
    var f = $('[data-devc="fail"]'); if (f) f.checked = st.failNext;
    $$('[data-dev="role"]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.arg === st.role)); });
    $$('[data-dev="locks"]').forEach(function (b) { b.setAttribute('aria-pressed', String(st.role === 'other' && (b.dataset.arg === 'all') === st.lockAll)); });
    var dl = $('#devlocks'); if (dl) dl.hidden = st.role !== 'other';
    var ob = $('[data-devc="off"]'); if (ob) ob.checked = st.conn === 'offline';
    var rb = $('[data-devc="rm"]'); if (rb) rb.checked = html.classList.contains('rm');
    var bb = $('[data-devc="big"]'); if (bb) bb.checked = html.style.fontSize === '130%';
    var tb = $('[data-devc="tvdown"]'); if (tb) tb.checked = !!st.tvDown;
    html.classList.toggle('is-host', isHost());
  }

  /* ------------------------------------------------------------ Room settings: routes, actions, dev */
  Object.assign(TITLES, { output: 'Sound and output', 'tv-lyrics': 'TV look: lyrics', 'tv-screen': 'TV look: on screen', phases: 'Night phases', screens: 'Screens', people: 'People in the room', person: 'Person', cantmake: 'Can\'t make songs right now' });
  Object.keys(CRS).forEach(function (k) { DEEP[k] = 1; YOUPAGES[k] = 1; }); DEEP.cantmake = 1;
  OVERLAYS.screen = 1;
  Object.assign(ARGSCR, { person: 1, people: 1 });
  var chkSet = function (id, v) { var c = st.checks.find(function (x) { return x.id === id; }); if (c) c.state = v; };
  var seedBase = seedFor;
  seedFor = function (name, arg) {
    seedBase(name, arg);
    // Before the party (first time on this box): phones can't join yet, the song maker is off, the sound was never heard
    if (name === 'control' && arg === 'first') { enterPreParty(); chkSet('join', 'not'); chkSet('make', 'not'); chkSet('space', 'ready'); }
    var under = null, m = (arg || '').split(':');
    if (name === 'confirm' && m[0] === 'rmguest') under = 'person/' + m[1];
    if (name === 'screen') under = 'screens';
    if (under) { var up = under.split('/'); st.screen = st.base = up[0]; st.arg = st.baseArg = up[1] || null; st.baseRoute = under; }
  };
  var syncBase = syncDev;
  syncDev = function () {
    syncBase();
    var sb = $('[data-devc="lowspace"]'); if (sb) sb.checked = cs('space') === 'not';
    var mb = $('[data-devc="makeoff"]'); if (mb) mb.checked = cs('make') !== 'ready';
  };

  /* Roles: switch who is host (Dev panel, and the C-22 to C-25 flows) */
  var PRESET = { some: { skip: true, tv: true } }; // the Dev panel's "Alex locked: skip, TV look"
  function setRole(r, preset) {
    st.role = r; st.handTo = null; stopQuiet();
    if (r === 'other') { st.hostId = st.hostId && st.hostId !== 'me' ? st.hostId : D.host; st.lockAll = preset === 'all'; st.locks = preset === 'all' ? {} : clone(PRESET.some); st.hostSince = '21:40'; }
    else { st.hostId = null; st.locks = {}; st.lockAll = false; st.hostSince = r === 'me' ? nowHM() : null; }
  }
  // Host goes quiet: after the room's "Skip a quiet phone after" time, the lock lifts (owner decision 6 in §2). 1 min passes every 1.5 s here.
  var quietT = null;
  function stopQuiet() { clearInterval(quietT); quietT = null; st.quiet = null; }
  function startQuiet() {
    stopQuiet(); st.quiet = { left: +st.set.grace };
    quietT = setInterval(function () {
      if (document.hidden || !st.quiet) return;
      if (--st.quiet.left > 0) { render(); return; }
      var h = person(st.hostId).name; setRole('none');
      toast(esc(h) + '\'s phone stayed quiet, so room controls are open again.', { icon: 'check', tv: 'Room controls are open again' }); render();
    }, 1500);
  }
  // C-25 to this phone: an invite that expires after 2 min
  var invT = null;
  function startInvite() {
    clearInterval(invT); st.invite = { from: st.hostId || D.host, left: 120 };
    invT = setInterval(function () {
      var v = st.invite; if (!v) { clearInterval(invT); return; } if (document.hidden) return;
      v.left--; var t = $('#bhT'); if (t) t.textContent = mmss(v.left);
      if (v.left <= 0) { clearInterval(invT); if (st.overlay && st.overlay.type === 'becomehost') render(); else { st.invite = null; toast(esc(person(v.from).name) + '\'s host invite expired.', { icon: 'clock' }); } }
    }, 1000);
  }
  // Room actions: Undo, plus the notice the TV shows naming who did it
  var me = function () { return st.me.name || 'Someone'; };
  Object.assign(ACT, {
    chk: function (a) {
      var p = a.split('|'), id = p[0], c = st.checks.find(function (x) { return x.id === id; }), m = chkMeta(id); if (!c) return;
      if (p[1] === 'ready') { c.state = 'ready'; if (id === 'sound') st.cr.test = null; toast(m.name + ': ready', { icon: 'check', ms: 2500 }); render(); return; }
      if (p[1] === 'skip') { c.state = 'skip'; toast('Skipped for tonight: ' + m.name.toLowerCase() + '.', { icon: 'clock', label: 'Undo', fn: function () { c.state = 'not'; render(); } }); render(); return; }
      if (id === 'sound') st.cr.test = 'playing';
      c.state = 'checking'; render();
      setTimeout(function () {
        if (c.state !== 'checking') return;
        if (id === 'sound') { c.state = 'you'; st.cr.test = 'ask'; }
        else { c.state = 'ready'; toast(m.name + ': ready', { icon: 'check', ms: 2500 }); }
        render();
      }, 1500);
    },
    toFix: function () {
      var el = $('#view .chk.not, #view .chk.you');
      if (!el) { go('control'); return; }
      el.scrollIntoView({ block: 'center', behavior: RM() ? 'auto' : 'smooth' });
      var b = el.querySelector('button, a'); if (b) b.focus({ preventScroll: true });
    },
    crset: function (a) { var p = a.split('|'); trySave(p[0], function () { var r = crGet(p[0]); r[0][r[1]] = p[1]; }); },
    crtog: function (k) { trySave(k, function () { var r = crGet(k); r[0][r[1]] = !r[0][r[1]]; }); },
    sndPlay: function () { var c = st.checks.find(function (x) { return x.id === 'sound'; }); if (c.state === 'ready') c.state = 'you'; st.cr.test = 'playing'; render(); setTimeout(function () { if (st.cr.test === 'playing') { st.cr.test = 'ask'; render(); var y = $('[data-act="sndYes"]'); if (y) y.focus({ preventScroll: true }); } }, 1400); },
    sndYes: function () { ACT.chk('sound|ready'); },
    sndNo: function () { chkSet('sound', 'you'); st.cr.test = 'no'; render(); },
    lyrNudge: function (d) { var L = st.cr.lyr; trySave('cr-lyr.nudge', function () { L.nudge = Math.max(-1, Math.min(1, Math.round((L.nudge + d * 0.1) * 10) / 10)); }); },
    phMode: function (a) {
      var v = a.split('|')[1];
      trySave('phmode', function () { st.set.auto = v === 'auto'; });
      if (st.saveErr !== 'phmode') toast(v === 'auto' ? 'Phases switch on their own again. You\'re asked first.' : 'Auto paused. The night stays in ' + PHN[st.phase] + ' until you pick.', { icon: v === 'auto' ? 'moon' : 'clock', ms: 3000 });
    },
    phPick: function (v) {
      if (v === st.phase && !st.set.auto) return; var was = st.phase, wasAuto = st.set.auto; st.set.auto = false; st.cr.phaseSince = nowHM(); setPhase(v, true);
      toast('The lights change: ' + esc(D.phaseShelf[v].voice), { icon: v === 'late' ? 'moon' : v === 'warmup' ? 'star' : 'flame', tv: me() + ' switched to ' + PHN[v], label: 'Undo', fn: function () { st.set.auto = wasAuto; setPhase(was, true); } });
    },
    phTime: function (a) { var p = a.split('|'), c = st.cr; c[p[0]] += +p[1]; if (c.peakAt < 19 * 60) c.peakAt = 19 * 60; if (c.lateAt < c.peakAt + 60) c.lateAt = c.peakAt + 60; if (c.lateAt > 27 * 60) c.lateAt = 27 * 60; saveFlash('phtime'); render(); },
    scrFix: function (id) { var x = st.cr.screens.find(function (s) { return s.id === id; }); st.cr.fixing = id; render(); setTimeout(function () { x.sync = true; st.cr.fixing = null; toast(esc(x.name) + ' is in sync again.', { icon: 'check' }); render(); }, 1500); },
    scrShows: function (a) { var p = a.split('|')[1].split('~'), x = st.cr.screens.find(function (s) { return s.id === p[0]; }); trySave('scr-shows', function () { x.shows = p[1]; }); },
    scrSave: function (id) { var x = st.cr.screens.find(function (s) { return s.id === id; }), v = ($('#scrnm').value || '').trim(); if (v) x.name = v; toast('Saved. Shows: ' + SHOWN[x.shows] + '.', { icon: 'check' }); closeOverlay(); },
    scrRemove: function (id) {
      var L = st.cr.screens, i = L.findIndex(function (s) { return s.id === id; }); if (i < 0) return; var x = L.splice(i, 1)[0], O = st.cr.gone = st.cr.gone || []; O.push(x);
      closeOverlay(); toast('Removed ' + esc(x.name) + '. It goes back to the join page.', { icon: 'close', tv: me() + ' took ' + x.name + ' out', label: 'Undo', fn: function () { O.splice(O.indexOf(x), 1); L.splice(i, 0, x); render(); } });
    },
    scrBack: function (id) { var O = st.cr.gone || [], j = O.findIndex(function (s) { return s.id === id; }); if (j < 0) return; var x = O.splice(j, 1)[0]; x.sync = true; st.cr.screens.push(x); toast(esc(x.name) + ' is back in the party.', { icon: 'check', tv: me() + ' let ' + x.name + ' back in' }); render(); },
    tvReload: function () { st.cr.fixing = 'tv'; toast('Reloading the TV…', { icon: 'restart', ms: 1800 }); render(); setTimeout(function () { st.cr.fixing = null; st.tvDown = false; chkSet('tv', 'ready'); toast('The TV is back.', { icon: 'check' }); render(); }, 1500); },
    seeReady: function () { go('browse/room'); st.filter = 'ready'; render(); },
    // R4B-08: asking tells the admin (a Needs you item on Admin home) and the check stays Not ready until the box is
    // fixed: Dev › Song maker is off (or Storage is low) unticked is the admin fixing it
    askAdmin: function (id) {
      var c = st.checks.find(function (x) { return x.id === id; }); if (!c) return;
      st.asked[id] = nowHM(); window.ENC_PARTY.ask(id, D.me); toast('Asked ' + esc(adminWho()) + '. It shows on ' + esc(adminName() ? adminName() + '\'s' : 'their') + ' Admin home.', { icon: 'people' }); render();
    },
    bigText: function () { setBig(!bigPref()); saveFlash('bigtext'); render(); },
    hideMine: function (id) { st.hidden[id] = true; toast('Hidden on your phone. It\'s still not ready for the room.', { icon: 'check', label: 'Undo', fn: function () { delete st.hidden[id]; render(); } }); render(); },
    unhide: function (id) { delete st.hidden[id]; render(); },
    askHost: function (k) {
      var h = hostName(), what = CTLN[k] ? CTLN[k].toLowerCase() : k === 'host' ? 'being the host' : 'the room';
      if (st.overlay) closeOverlay();
      toast('Asked ' + esc(h) + '. Their phone shows: ' + esc(me()) + ' asked about ' + esc(what) + '.', { icon: 'people' });
    },
    skipRule: function () { toast('Tonight only the singer can skip their song. Change it in Room settings › Turns.', { icon: 'info', label: 'Turns', fn: function () { go('turns'); } }); },
    takeHost: function () {
      if (st.role === 'other') { go('takehost'); return; }
      setRole('me'); closeOverlay();
      setTimeout(function () { go('host'); toast('You\'re the host. Nothing is locked until you choose.', { icon: 'host', tv: me() + ' is the host', label: 'Undo', fn: function () { setRole('none'); go('control'); } }); }, RM() ? 0 : 220);
    },
    lock: function (k) { if (!isHost() || st.lockAll) return; st.locks[k] = !st.locks[k]; saveFlash('lk-' + k); announce((st.locks[k] ? 'Locked ' : 'Unlocked ') + CTLN[k]); render(); },
    lockAll: function () {
      if (!isHost()) return; st.lockAll = !st.lockAll; saveFlash('lk-all');
      toast(st.lockAll ? 'Everything is locked. Guests see a lock and “Ask ' + esc(me()) + '”.' : 'Lock everything is off. Your single locks are back as they were.', { icon: 'lock', label: 'Undo', fn: function () { st.lockAll = !st.lockAll; render(); } }); render();
    },
    handTo: function (id) {
      if (!isHost() || st.handTo) return; var nm = person(id).name; st.handTo = { id: id };
      if (st.overlay) closeOverlay(); setTimeout(function () { go('host'); }, RM() ? 0 : 220);
      toast('Invite sent to ' + esc(nm) + '. You\'re the host until they accept.', { icon: 'host' });
      setTimeout(function () {
        if (!st.handTo || st.handTo.id !== id || !isHost()) return;
        if (id === 'mina') { st.handTo = null; toast('Mina said no thanks. You\'re still the host.', { icon: 'info', label: 'Ask someone else', fn: function () { go('handto'); } }); }
        else { var kept = { locks: st.locks, all: st.lockAll }; setRole('other'); st.hostId = id; st.locks = kept.locks; st.lockAll = kept.all; st.hostSince = nowHM(); toast(esc(nm) + ' accepted and is the host now. Your locks stayed.', { icon: 'host', tv: nm + ' is the host now' }); }
        render();
      }, 4000); // prototype: Mina declines, anyone else accepts
    },
    handCancel: function () { var h = st.handTo; st.handTo = null; if (h) toast('Invite to ' + esc(person(h.id).name) + ' cancelled.', { icon: 'close' }); render(); },
    hostYes: function () {
      var v = st.invite; if (!v || v.left <= 0) return; clearInterval(invT); st.invite = null;
      var kept = { locks: st.locks, all: st.lockAll, from: v.from }; st.role = 'me'; st.hostId = null; st.hostSince = nowHM(); stopQuiet();
      closeOverlay(); toast('You\'re the host now. ' + esc(person(kept.from).name) + '\'s locks stayed; change them on Host controls.', { icon: 'host', tv: me() + ' is the host now', label: 'Host controls', fn: function () { go('host'); } });
    },
    hostNo: function () { var v = st.invite; if (!v) return; clearInterval(invT); st.invite = null; closeOverlay(); toast('Told ' + esc(person(v.from).name) + ': no thanks. ' + esc(person(v.from).name) + ' is still the host.', { icon: 'check' }); },
    repWhy: function (r) { st.rep.reason = r; st.rep.err = false; render(); },
    repSend: function () {
      var r = st.rep, n = $('#repnote'); if (!r || !r.reason) return; if (n) r.note = n.value;
      if (st.saveFail || st.conn === 'offline') { r.err = true; render(); return; }
      r.sent = true; r.err = false; render();
    }
  });
  var cyBase = ACT.confirmYes;
  ACT.confirmYes = function (arg) {
    var m = arg.split(':'), k = m[0], x = m[1] && pinfo(m[1]);
    if (k === 'rmguest' && x) {
      var pp = st.cr.ppl[m[1]], outQ = takeOut(st.queue, function (e) { return e.who === m[1] || e.with === m[1]; }), outP = takeOut(st.pool, function (e) { return e.who === m[1]; });
      pp.here = false; normalize();
      go('people'); toast('Removed ' + esc(x.name) + ' from the room. Their phone is told.', lineUndo(function () { pp.here = true; outQ.forEach(function (y) { putBack(st.queue, y.e, y.s); }); outP.forEach(function (y) { putBack(st.pool, y.e, y.s); }); render(); }, null, { icon: 'minus', tv: me() + ' removed ' + x.name })); return;
    }
    if (k === 'stophost') {
      var was = { locks: st.locks, all: st.lockAll, since: st.hostSince }; setRole('none'); go('control');
      toast('You\'re not the host any more. Room controls are open to everyone.', { icon: 'host', tv: 'Room controls are open to everyone', label: 'Undo', fn: function () { st.role = 'me'; st.locks = was.locks; st.lockAll = was.all; st.hostSince = was.since; go('host'); } }); return;
    }
    cyBase(arg);
  };
  Object.assign(DEV, {
    // Unticking is the box's admin fixing it: the room-wide check turns Ready, and what this phone hid or asked clears
    lowspace: function (a, el) { chkSet('space', el.checked ? 'not' : 'ready'); if (!el.checked) { delete st.asked.space; delete st.hidden.space; } if (el.checked) toast('Storage is low on the box. Ready for tonight says so.', { icon: 'alert' }); render(); },
    makeoff: function (a, el) { chkSet('make', el.checked ? 'not' : 'ready'); if (!el.checked) { delete st.asked.make; delete st.hidden.make; } render(); },
    // R4C-17: the TV drops; phones say so quietly and the line keeps working
    tvdown: function (a, el) { st.tvDown = el.checked; chkSet('tv', el.checked ? 'not' : 'ready'); render(); },
    // The role switcher: No host (everyone) · I'm the host · Someone else is host (Alex), with what Alex locked
    role: function (a) {
      if (!st.joined) autoJoin(); setRole(a, a === 'other' ? (st.devLocks || 'some') : null);
      toast({ none: 'No host: everyone has every room control.', me: 'You\'re the host. Nothing\'s locked.', other: esc(person(D.host).name) + ' is the host. ' + (st.lockAll ? 'Everything is locked.' : 'Skip and the TV look are locked.') }[a], { icon: 'host' }); render();
    },
    locks: function (a) { st.devLocks = a; if (st.role !== 'other') setRole('other', a); else { st.lockAll = a === 'all'; st.locks = a === 'all' ? {} : clone(PRESET.some); } toast(a === 'all' ? 'Alex locked everything.' : 'Alex locked skip and the TV look.', { icon: 'lock' }); render(); },
    handme: function () { if (!st.joined) autoJoin(); if (st.role !== 'other') setRole('other', st.devLocks || 'some'); startInvite(); go('becomehost'); },
    quiet: function () { if (!st.joined) autoJoin(); if (st.role !== 'other') setRole('other', st.devLocks || 'some'); startQuiet(); toast(esc(hostName()) + '\'s phone went quiet. Their locks lift in ' + st.quiet.left + ' min.', { icon: 'clock' }); render(); }
  });
  document.addEventListener('input', function (e) { if (e.target.id === 'repnote' && st.rep) st.rep.note = e.target.value; });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && e.target.id === 'scrnm') { var b = $('[data-act="scrSave"]'); if (b) ACT.scrSave(b.dataset.arg); }
  });

  /* ------------------------------------------------------------ boot */
  document.addEventListener('visibilitychange', function () { html.classList.toggle('hidden-tab', document.hidden); });
  function clock() { var c = $('#clock'), d = new Date(); if (c) c.textContent = ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
  clock(); setInterval(clock, 30000);
  view = $('#view'); layer = $('#layer'); panel = $('#panel');
  // Crossing the wide breakpoint (rotating a tablet, resizing a window): the drawer swaps between sheet and side panel
  WIDE.addEventListener('change', function () {
    if (WIDE.matches && st.overlay && st.overlay.type === 'now') { st.side = st.overlay.arg; st.overlay = null; }
    else if (!WIDE.matches && st.side) { if (/^#?now\//.test(location.hash)) st.overlay = { type: 'now', arg: st.side }; st.side = null; }
    if (!kbRule()) html.classList.remove('kb');
    render();
  });
  addEventListener('resize', function () { pubDock(); oneRow(); });
  html.dataset.phase = st.phase;
  if (bigPref()) setBig(true);
  html.classList.add('snap'); requestAnimationFrame(function () { requestAnimationFrame(function () { html.classList.remove('snap'); }); });
  var AT = (location.search.match(/[?&]at=([\w-]+)/) || [])[1]; if (AT) applyMoment(AT); // ?at=theo|jo|duet|late, same as the TV's ?at=
  try { history.replaceState({ encI: 0 }, ''); } catch (e) { /* no history API */ }
  route(location.hash.slice(1), true);
  window.ENC_BUZZ = function () { return st.set.buzz; };
  window.encore = { state: function () { return st; }, go: go, dev: DEV, moment: function (id) { applyMoment(id); render(); } };
})();
