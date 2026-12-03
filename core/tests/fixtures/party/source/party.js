/* The one party both prototypes tell: the songs, who's here, the line and the night's timeline.
 * Loaded by ../client/index.html and ../tv/index.html with a relative <script src="../shared/party.js">,
 * so serve the repo root (HANDOFF.md section 2) and both apps read the same file.
 * Change the story HERE, never in one app: at every moment below the phone and the TV must show
 * the same singer, the same line order and the same headcount (checked by the same-moment test).
 * Strings the TV draws are plain ASCII (the app's TV guard). Song titles are real; everything else is invented.
 *
 * FIELDS EVERY SURFACE READS (phone, TV, admin). Never hard-code these in one app (docs/review-4c-fixes.md section 2):
 *  - Roles:    host ('alex': who takes host tonight; host only), admin + owner ('ruth': owns the box and runs Admin),
 *              people[id].host / .admin / .owner. moments[id].host / .hostSince / .locks: who is host at that moment
 *              (null = nobody, the default: anyone can use the room controls).
 *  - The box:  box.name, box.storage (capGb, usedGb, freeGb, songsRoom, low; lowFreeGb for Dev > Storage low),
 *              box.words (the guest word is "the box"; "worker" is for Admin only), box.problems (room-level box
 *              warnings with the copy for each surface; only the host or the admin can hide one for the room),
 *              box.maxPhones (room full), box.oldCodeShown (an expired code).
 *  - Songs:    songs[id].ready 'ready' | 'prep' | 'cant' (the base state), songs[id].failed ({ job, reason, worker }:
 *              why a 'cant' song can't be made). state(songId, momentId) gives the state AT a moment (a song that
 *              failed tonight is 'cant' from then on). moments[id].making: what the box is making right then
 *              ({ song, for, job, pct, worker }): never the song on now, never a ready song.
 *  - Failed:   failures[] (who, song, moment, job, reason, swap) and failRule (one sentence per surface): the singer
 *              keeps their spot and picks another; the admin is told. Nobody is taken out of the line.
 *  - Cheers:   counted in PEOPLE, not taps. sung[i].cheers is how many people cheered that song (never more than the
 *              people here minus its singers). moments[id].cheers (the night's total), .last, .loud and .cheering (who
 *              has cheered the song on now) are worked out from sung[] below, so they can't disagree.
 *  - Recap:    recap(momentId, extra) or recapOf(sung, here): { songs, singers, people, cheers, loud, duets, firsts }: the "Night saved" line, the
 *              phone's Tonight recap and the TV's T-11 / T-12 all read it.
 *  - Duets:    parts(entry) gives the singer of each lyric line: entry.who, entry.with or 'both'. Never fixed ids. */
window.ENC_PARTY = (function () {
  'use strict';
  // Sign colour on a song's cover art (never a singer colour)
  var A = { pink: 'var(--enc-color-accent-primary)', cyan: 'var(--enc-color-accent-add)', orange: 'var(--enc-color-accent-cheer)', lilac: 'var(--enc-color-accent-late)' };
  // id, title, artist, year, length, moods, genre, flags. ready: 'ready' | 'prep' (needs ~2 min) | 'cant' (can't make tonight)
  var raw = [
    ['valerie', 'Valerie', 'Amy Winehouse', 2007, '3:53', 'feel easy', 'Soul', { sung: 6 }],
    ['dancing-queen', 'Dancing Queen', 'ABBA', 1976, '3:51', 'feel shout easy', 'Pop', { sung: 5 }],
    ['mr-brightside', 'Mr Brightside', 'The Killers', 2004, '3:42', 'shout', 'Rock', { sung: 7 }],
    ['wanna-dance', 'I Wanna Dance with Somebody', 'Whitney Houston', 1987, '4:51', 'feel shout', 'Pop', { sung: 4 }],
    ['take-on-me', 'Take On Me', 'a-ha', 1985, '3:48', 'feel', 'Pop', { sung: 4 }],
    ['total-eclipse', 'Total Eclipse of the Heart', 'Bonnie Tyler', 1983, '5:35', 'ballad shout', 'Rock', { sung: 3 }],
    ['dont-stop', "Don't Stop Believin'", 'Journey', 1981, '4:11', 'shout', 'Rock', { sung: 5 }],
    ['girls-fun', 'Girls Just Want to Have Fun', 'Cyndi Lauper', 1983, '3:58', 'feel easy', 'Pop', {}],
    ['livin-prayer', "Livin' on a Prayer", 'Bon Jovi', 1986, '4:09', 'shout', 'Rock', { ready: 'prep', sung: 2 }],
    ['sweet-child', "Sweet Child O' Mine", "Guns N' Roses", 1987, '5:56', 'shout', 'Rock', {}],
    ['bohemian', 'Bohemian Rhapsody', 'Queen', 1975, '5:55', 'shout ballad', 'Rock', { ready: 'cant', failed: { job: 'stems', reason: 'out-of-memory', worker: 'stage-gpu' } }],
    ['shallow', 'Shallow', 'Lady Gaga & Bradley Cooper', 2018, '3:36', 'ballad', 'Pop', { duet: true, sung: 3 }],
    ['islands', 'Islands in the Stream', 'Dolly Parton & Kenny Rogers', 1983, '4:10', 'feel easy', 'Country', { duet: true, sung: 2 }],
    ['dont-go', "Don't Go Breaking My Heart", 'Elton John & Kiki Dee', 1976, '4:33', 'feel easy', 'Pop', { duet: true }],
    ['time-of-life', "(I've Had) The Time of My Life", 'Bill Medley & Jennifer Warnes', 1987, '4:47', 'ballad feel', 'Pop', { duet: true }],
    ['summer-nights', 'Summer Nights', 'John Travolta & Olivia Newton-John', 1978, '3:36', 'feel', 'Musical', { duet: true }],
    ['something-stupid', 'Something Stupid', 'Frank & Nancy Sinatra', 1967, '2:40', 'slow', 'Swing', { duet: true }],
    ['wonderwall', 'Wonderwall', 'Oasis', 1995, '4:18', 'shout easy', 'Rock', { sung: 3 }],
    ['wannabe', 'Wannabe', 'Spice Girls', 1996, '2:53', 'feel shout', 'Pop', {}],
    ['survive', 'I Will Survive', 'Gloria Gaynor', 1978, '3:18', 'shout feel', 'Disco', { sung: 2 }],
    ['torn', 'Torn', 'Natalie Imbruglia', 1997, '4:05', 'feel easy', 'Pop', {}],
    ['zombie', 'Zombie', 'The Cranberries', 1994, '5:06', 'shout', 'Rock', { ready: 'prep' }],
    ['hey-ya', 'Hey Ya!', 'OutKast', 2003, '3:55', 'feel', 'Hip-hop', {}],
    ['crazy-love', 'Crazy in Love', 'Beyoncé', 2003, '3:56', 'feel', 'R&B', {}],
    ['rolling-deep', 'Rolling in the Deep', 'Adele', 2010, '3:48', 'ballad shout', 'Soul', { sung: 2 }],
    ['someone-like-you', 'Someone Like You', 'Adele', 2011, '4:45', 'slow ballad', 'Pop', {}],
    ['uptown-funk', 'Uptown Funk', 'Mark Ronson ft. Bruno Mars', 2014, '4:30', 'feel', 'Funk', {}],
    ['shake-it-off', 'Shake It Off', 'Taylor Swift', 2014, '3:39', 'feel easy', 'Pop', {}],
    ['hallelujah', 'Hallelujah', 'Jeff Buckley', 1994, '6:53', 'slow', 'Rock', {}],
    ['africa', 'Africa', 'Toto', 1982, '4:55', 'shout', 'Rock', { sung: 3 }],
    ['jolene', 'Jolene', 'Dolly Parton', 1973, '2:41', 'slow easy', 'Country', {}],
    ['superstition', 'Superstition', 'Stevie Wonder', 1972, '4:26', 'feel', 'Funk', { ready: 'prep' }],
    ['purple-rain', 'Purple Rain', 'Prince', 1984, '8:41', 'ballad slow', 'Rock', {}],
    ['no-scrubs', 'No Scrubs', 'TLC', 1999, '3:34', 'feel', 'R&B', {}],
    ['since-u', 'Since U Been Gone', 'Kelly Clarkson', 2004, '3:09', 'shout', 'Pop', {}],
    ['back-to-black', 'Back to Black', 'Amy Winehouse', 2006, '4:01', 'slow', 'Soul', {}],
    ['dreams', 'Dreams', 'Fleetwood Mac', 1977, '4:14', 'slow easy', 'Rock', {}],
    ['creep', 'Creep', 'Radiohead', 1992, '3:56', 'slow', 'Rock', {}],
    ['love-shack', 'Love Shack', "The B-52's", 1989, '5:21', 'shout feel', 'Rock', { duet: true }],
    ['kiss-rose', 'Kiss from a Rose', 'Seal', 1994, '4:48', 'slow ballad', 'Pop', {}],
    ['proud-mary', 'Proud Mary', 'Tina Turner', 1971, '4:54', 'shout', 'Soul', {}],
    ['under-pressure', 'Under Pressure', 'Queen & David Bowie', 1981, '4:08', 'shout', 'Rock', { duet: true, ready: 'prep' }],
    ['valerie-zutons', 'Valerie', 'The Zutons', 2006, '4:00', 'feel', 'Rock', {}]
  ];
  // ?at=packed (R2-29, docs/review-2-fixes.md): a stress moment with 14 people, two long names and two long titles.
  // shortcut: its extra songs and guests join only when the URL asks for that moment, so every other moment (and the
  // phone-diff check against ui-polish-1) stays exactly as it was. Upgrade: make them permanent once the owner wants them.
  var PACKED = typeof location !== 'undefined' && /[?&]at=packed\b/.test(location.search);
  // ?at=crowd3|crowd8|crowd13|crowd20 (TV text-fit stress, prototypes/app/tv/SCALING.md): 3, 8, 13 or 20 here, with
  // long names and a very long title. Same shortcut as packed: the extra guests and songs load only for these moments.
  var CROWD = typeof location !== 'undefined' && /[?&]at=crowd\d+\b/.test(location.search);
  if (CROWD) raw.push(['dark-alley', "I've Got a Dark Alley and a Bad Idea That Says You Should Shut Your Mouth (Summer Song)", 'Fall Out Boy', 2007, '3:23', 'shout', 'Rock', {}]);
  if (PACKED || CROWD) raw.push(
    ['anything-love', "I'd Do Anything for Love (But I Won't Do That)", 'Meat Loaf', 1993, '7:38', 'ballad shout', 'Rock', {}],
    ['everybody-rule', 'Everybody Wants to Rule the World', 'Tears for Fears', 1985, '4:11', 'feel easy', 'Pop', { ready: 'prep' }]
  );
  var cols = [A.orange, A.pink, A.cyan, A.lilac];
  var songs = {};
  raw.forEach(function (r, i) {
    var f = r[7], y = r[3];
    songs[r[0]] = {
      id: r[0], t: r[1], a: r[2], y: y, len: r[4], moods: r[5].split(' '), genre: r[6],
      dec: y < 1970 ? '60s' : y < 1980 ? '70s' : y < 1990 ? '80s' : y < 2000 ? '90s' : y < 2010 ? '2000s' : '2010s',
      duet: !!f.duet, ready: f.ready || 'ready', sung: f.sung || 0, c: cols[i % 4]
    };
    if (f.failed) songs[r[0]].failed = f.failed;
  });

  // Everyone at the party. slot = colour slot 1-10 (--enc-color-singer-N); a colour always shows with its name.
  // Sam is the guest whose phone the phone prototype is. Alex is the host (and it's Alex's living room), nothing more.
  // Ruth owns the box: she brought it, it's her login that opens Admin, and she's the admin the phones mean by
  // "the box's admin". Admin is not the host (docs/roles-and-admin.md): Ruth takes host from her phone like anyone.
  var people = {
    alex: { id: 'alex', name: 'Alex', slot: 1, host: true },
    sam: { id: 'sam', name: 'Sam', slot: 2 },
    theo: { id: 'theo', name: 'Theo', slot: 3 },
    jo: { id: 'jo', name: 'Jo', slot: 4 },
    priya: { id: 'priya', name: 'Priya', slot: 5 },
    mina: { id: 'mina', name: 'Mina', slot: 6 },
    kai: { id: 'kai', name: 'Kai', slot: 8 },
    ruth: { id: 'ruth', name: 'Ruth', slot: 9, admin: true, owner: true }
  };
  var everyone = ['alex', 'theo', 'jo', 'priya', 'mina', 'kai', 'ruth', 'sam'];
  var crowd = ['anne', 'bart', 'lee', 'noor', 'femi', 'oskar'];
  if (PACKED || CROWD) {
    people.anne = { id: 'anne', name: 'Anne-Marie Kowalczyk', slot: 7 };
    people.bart = { id: 'bart', name: 'Bartholomew Okonkwo', slot: 10 };
    people.lee = { id: 'lee', name: 'Lee', slot: 4 };
    people.noor = { id: 'noor', name: 'Noor', slot: 5 };
    people.femi = { id: 'femi', name: 'Femi', slot: 6 };
    people.oskar = { id: 'oskar', name: 'Oskar', slot: 9 };
  }
  // Six more for the 20-person crowd; Maximiliana-Rose is the Join limit (16 characters), so the TV chip ellipsizes her
  var more = [['ines', 'Ines', 1], ['yusuf', 'Yusuf', 2], ['grace', 'Grace', 3], ['marco', 'Marco', 7], ['hana', 'Hana', 8], ['maxi', 'Maximiliana-Rose', 10]];
  if (CROWD) more.forEach(function (x) { people[x[0]] = { id: x[0], name: x[1], slot: x[2] }; });

  // Invented lyric lines (not from any song)
  var lyrics = [
    'Every light in the room is on you now',
    'Hold the note and let the whole room in',
    'Sing it loud, the sofa knows the words',
    'One more chorus, then you take a bow',
    'Turn it up, the neighbours want this too',
    'Here comes the big bit, breathe in deep',
    'Every voice is singing back to you',
    'Last line, land it, and the room goes up'
  ];

  // The host's hand-picked crates (flow 14). phase: the night phase that features it by itself.
  var crates = [
    { id: 'belters', name: 'Belters', phase: 'peak', songs: ['total-eclipse', 'survive', 'rolling-deep', 'proud-mary', 'wanna-dance', 'livin-prayer', 'purple-rain'] },
    { id: 'duets', name: 'Duets', songs: ['shallow', 'islands', 'dont-go', 'time-of-life', 'summer-nights', 'something-stupid', 'love-shack', 'under-pressure'] },
    { id: 'warmup', name: 'Warm-up', phase: 'warmup', songs: ['girls-fun', 'dancing-queen', 'jolene', 'dreams', 'torn', 'shake-it-off', 'wannabe'] },
    { id: 'lastcall', name: 'Last call', phase: 'late', songs: ['someone-like-you', 'hallelujah', 'back-to-black', 'creep', 'kiss-rose', 'dreams'] }
  ];

  // ---------- The night, one moment at a time ----------
  // now: who sings (null between songs). line: who's waiting, in order (never includes the singer).
  // sung: what's been sung tonight, oldest first; each carries cheers (PEOPLE who cheered it). last, loud, cheers and
  // cheering are worked out from sung below. pool: songs other guests add next, in order (the phone's "Advance queue").
  // host / hostSince / locks: who is host at that moment. making: what the box is making right then.
  var E = function (who, song, wth, cheers) { var e = { who: who, song: song }; if (wth) e.with = wth; if (cheers != null) e.cheers = cheers; return e; };
  // Sung before Sam arrives (7 here, so at most 6 people cheer a solo)
  var before = [E('priya', 'girls-fun', null, 4), E('jo', 'wannabe', null, 5), E('mina', 'take-on-me', null, 6), E('kai', 'sweet-child', null, 5), E('ruth', 'jolene', null, 6)];
  var later = [E('ruth', 'dreams'), E('theo', 'africa'), E('jo', 'survive'), E('priya', 'rolling-deep'), E('alex', 'dont-stop')];
  // With 8 here: a solo gets at most 7, a duet at most 6. Jo's song was skipped part-way by Sam (notices below).
  var theoSung = E('theo', 'mr-brightside', null, 7), joSung = E('jo', 'dancing-queen', null, 5), duetSung = E('priya', 'shallow', 'mina', 6), kaiSung = E('kai', 'wonderwall', null, 5);
  joSung.skipped = 'sam';
  // Kai's Livin' on a Prayer is made while others sing (never while it plays): vocals out, then timing. It fails at the
  // vocals step after the duet; Kai keeps the turn and sings Wonderwall instead (failures below).
  var mk = function (pct) { return [{ song: 'livin-prayer', for: 'kai', job: 'stems', pct: pct, worker: 'stage-gpu' }]; };
  var M = {
    doors: { label: '7 pm: Alex switches on the TV', phase: 'warmup', here: ['alex'], now: null, line: [], sung: [], pool: [], host: null, making: [] },
    arrive: { label: '10 pm: Sam joins while Theo sings', phase: 'peak', here: everyone, now: E('theo', 'mr-brightside'), line: [E('jo', 'dancing-queen'), E('priya', 'shallow', 'mina')],
      sung: before, cheering: ['jo', 'priya', 'mina', 'kai'], pool: [E('kai', 'livin-prayer')].concat(later), host: null, making: [] },
    theo: { label: 'Theo sings; Sam is 3rd', phase: 'peak', here: everyone, now: E('theo', 'mr-brightside'), line: [E('jo', 'dancing-queen'), E('priya', 'shallow', 'mina'), E('sam', 'valerie'), E('kai', 'livin-prayer')],
      sung: before, cheering: ['jo', 'priya', 'mina', 'kai', 'sam'], pool: later, host: null, making: mk(20) },
    jo: { label: 'Jo sings; Sam is 2nd', phase: 'peak', here: everyone, now: E('jo', 'dancing-queen'), line: [E('priya', 'shallow', 'mina'), E('sam', 'valerie'), E('kai', 'livin-prayer')],
      sung: before.concat([theoSung]), cheering: ['sam'], pool: later, host: null, making: mk(55) },
    duet: { label: 'Priya and Mina sing; Sam is next', phase: 'peak', here: everyone, now: E('priya', 'shallow', 'mina'), line: [E('sam', 'valerie'), E('kai', 'livin-prayer')],
      sung: before.concat([theoSung, joSung]), cheering: ['theo', 'kai'], pool: later, host: 'alex', hostSince: '22:35', locks: ['Skip'], making: mk(90) },
    late: { label: '1 am: last call; Sam saved Valerie for the last song', phase: 'late', here: everyone, now: null, line: [E('sam', 'valerie')], lastCall: true,
      sung: before.concat([theoSung, joSung, duetSung, kaiSung]), pool: [], host: 'alex', hostSince: '22:35', locks: ['Skip'], making: [] },
    // finale.now.cheers: how many people will have cheered Valerie by its end (the recap after the last song reads it)
    finale: { label: 'Sam sings the last song of the night', phase: 'late', here: everyone, now: E('sam', 'valerie', null, 7), line: [], lastCall: true,
      sung: before.concat([theoSung, joSung, duetSung, kaiSung]), cheering: ['jo'], pool: [], host: 'alex', hostSince: '22:35', locks: ['Skip'], making: [] }
  };
  // R2-29: the stress moment. 14 here, 13 in the line, Sam 8th; a long name sings a long title, another waits with one.
  if (PACKED) M.packed = { label: 'Stress test: 14 people, long names and titles', phase: 'peak', here: everyone.concat(crowd), now: E('anne', 'anything-love'),
    line: [E('bart', 'everybody-rule'), E('jo', 'dancing-queen'), E('priya', 'shallow', 'mina'), E('lee', 'wonderwall'), E('kai', 'livin-prayer'), E('noor', 'torn'), E('ruth', 'dreams'),
      E('sam', 'valerie'), E('femi', 'uptown-funk'), E('oskar', 'africa'), E('theo', 'dont-stop'), E('alex', 'total-eclipse'), E('mina', 'survive')],
    sung: before, cheering: ['jo', 'priya', 'mina'], pool: later, host: null, making: [{ song: 'everybody-rule', for: 'bart', job: 'align', pct: 70, worker: 'kitchen-laptop' }] };
  // The crowd moments: the first N of one arrival order (long names arrive early, so every tier has them). Anne-Marie
  // sings the very long title; Bartholomew is next with another long one; long duets follow. The line and what's been
  // sung keep only singers who are here, and nobody has two turns in a row (R4C-19).
  if (CROWD) {
    var order = ['alex', 'bart', 'anne', 'sam', 'theo', 'jo', 'priya', 'mina', 'kai', 'ruth', 'lee', 'noor', 'femi', 'oskar', 'ines', 'yusuf', 'grace', 'marco', 'hana', 'maxi'];
    var turns = [E('bart', 'anything-love'), E('priya', 'shallow', 'mina'), E('alex', 'islands', 'anne'), E('maxi', 'dark-alley'), E('sam', 'valerie'), E('jo', 'dancing-queen'),
      E('kai', 'livin-prayer'), E('grace', 'everybody-rule'), E('lee', 'wonderwall'), E('noor', 'torn'), E('yusuf', 'uptown-funk'), E('theo', 'dont-stop')];
    var crowdSung = [E('bart', 'jolene', null, 7), E('mina', 'take-on-me', null, 9), E('jo', 'wannabe', null, 6), E('alex', 'girls-fun', null, 5)];
    [3, 8, 13, 20].forEach(function (n) {
      var here = order.slice(0, n), isHere = function (e) { return here.indexOf(e.who) >= 0 && (!e.with || here.indexOf(e.with) >= 0); };
      var line = turns.filter(isHere);
      var sung = crowdSung.filter(isHere).map(function (e) { var c = E(e.who, e.song, e.with, Math.min(e.cheers, n - 1)); return c; });
      M['crowd' + n] = { label: 'Stress test: ' + n + ' here, long names and titles', phase: 'peak', here: here, now: E('anne', 'dark-alley'), line: line,
        sung: sung, cheering: here.filter(function (id) { return id !== 'anne'; }).slice(0, 5), pool: later.filter(isHere), host: null, making: [{ song: 'everybody-rule', for: here.indexOf('grace') >= 0 ? 'grace' : null, job: 'align', pct: 70, worker: 'kitchen-laptop' }] };
    });
  }
  var night = ['doors', 'arrive', 'theo', 'jo', 'duet', 'late', 'finale'];

  // Work out every number from sung[], so no surface can make one up (R4C-14, R4A-08)
  function cap(e, here) { var free = here.length - (e.with ? 2 : 1); return Math.max(0, Math.min(e.cheers || 0, free)); }
  Object.keys(M).forEach(function (id) {
    var m = M[id];
    m.sung = m.sung.map(function (e) { var c = JSON.parse(JSON.stringify(e)); c.cheers = cap(e, m.here); return c; });
    m.cheers = m.sung.reduce(function (t, e) { return t + e.cheers; }, 0);
    var L = m.sung[m.sung.length - 1];
    m.last = L ? JSON.parse(JSON.stringify(L)) : null;
    m.loud = m.sung.reduce(function (b, e) { return !b || e.cheers > b.cheers ? e : b; }, null);
    m.loud = m.loud ? JSON.parse(JSON.stringify(m.loud)) : null;
    m.cheering = (m.cheering || []).filter(function (x) { return m.here.indexOf(x) >= 0 && (!m.now || (x !== m.now.who && x !== m.now.with)); });
    m.locks = m.locks || [];
  });

  // Duet lyric parts: who sings each lyric line (R4C-02). A, B, Both, from the singers on stage, never fixed ids.
  var PARTS = ['a', 'b', 'both', 'a', 'b', 'both', 'a', 'both'];
  function parts(e) { return PARTS.map(function (p) { return p === 'a' ? e.who : p === 'b' ? e.with : 'both'; }); }

  // Room actions during the night (roles model, docs/roles-and-admin.md sections 2 and 6): with no host anyone can
  // use the room controls, so the TV names who did each one (wording: the phone's "On the TV:" lines, kept in tv.js).
  // by: who did it. what: the control, for a lock. moment: where in the night it happens (the TV's Play the night
  // fires them there); after: 'song' means once that moment's song has ended.
  var notices = [
    { moment: 'jo', type: 'pause', by: 'sam' },
    { moment: 'jo', type: 'play', by: 'sam' },
    { moment: 'jo', type: 'skip', by: 'sam' },
    { moment: 'duet', type: 'host', by: 'alex' },
    { moment: 'duet', type: 'lock', by: 'alex', what: 'Skip' },
    { moment: 'duet', type: 'later', by: 'sam', after: 'song' },
    { moment: 'finale', type: 'release', by: 'alex' }
  ];
  // Songs that fail tonight. Owner rule (2026-12-03): the singer keeps their spot and picks another, and the box's
  // admin is told. Nobody is taken out of the line. swap: what they pick instead (it's ready, so it plays straight away).
  var failures = [{ moment: 'duet', after: 'song', who: 'kai', song: 'livin-prayer', job: 'stems', reason: 'out-of-memory', worker: 'stage-gpu', swap: 'wonderwall' }];
  // One sentence per surface. {a}: the singer's first name. TV strings are ASCII.
  var failRule = {
    tv: "{a}'s song couldn't play. {a} is picking another.",
    phone: 'Your song couldn’t play. Pick another, you keep your spot.',
    room: '{a}’s song couldn’t play. {a} is picking another.',
    admin: '{song} failed at {job} on {worker} ({reason}). {a} kept their spot and is picking another.'
  };
  // The song state at a moment: a song that failed earlier in the night can't be made for the rest of it
  function state(songId, momentId) {
    var k = night.indexOf(momentId), base = songs[songId] ? songs[songId].ready : 'ready';
    if (k < 0) return base;
    var f = failures.find(function (x) { return x.song === songId && night.indexOf(x.moment) < k; });
    return f ? 'cant' : base;
  }

  // The box: one set of facts for the phone's ready checks, Admin's storage and the TV (R4B-04).
  // storage: inside Encore's cap (ENCORE_MEDIA_MAX_GB); the disk itself has more. low only under Dev > Storage low.
  var box = {
    name: 'the box', owner: 'ruth', admin: 'ruth',
    storage: { capGb: 150, usedGb: 127.2, freeGb: 22.8, songsRoom: 400, diskFreeGb: 214, low: false, lowFreeGb: 1.9, lowSongsRoom: 30 },
    words: { guest: 'the box', admin: 'worker', who: "the box's admin" },
    // Room-level box problems. Every surface shows them; only the host or the admin can hide one for the room (a guest
    // can only close it on their own phone). The TV shows them as one calm line in its notice band, never an alarm.
    problems: {
      maker: { tv: 'New songs are on hold. Ready songs still play.', phone: "Can't make new songs right now. Ready songs still play.", admin: 'No worker is online: new songs wait in the queue.' },
      storage: { tv: 'The box is nearly full. Ready songs still play.', phone: 'The box is nearly full: new songs can’t be saved soon.', admin: 'Only {free} GB left under the cap.' }
    },
    hide: ['host', 'admin'],
    // Room full: the box takes this many phones at once (S-11, T-01/full). An expired code (T-01/expired) shows the old one struck.
    maxPhones: 20, oldCodeShown: 'FERN 17'
  };

  // The recap of the night up to a moment: the TV's T-11 and T-12, the phone's "Night saved" and Tonight recap.
  // extra: a song that just ended and isn't in the moment yet (the finale's own song).
  function recap(id, extra) { var m = at(id); return recapOf(m.sung.concat(extra ? [extra] : []), m.here); }
  // The same sums over any list of sung entries (the TV keeps its own list while Play the night runs)
  function recapOf(sung, here) {
    var who = {};
    sung.forEach(function (e) { who[e.who] = 1; if (e.with) who[e.with] = 1; });
    var loud = sung.reduce(function (b, e) { return !b || (e.cheers || 0) > (b.cheers || 0) ? e : b; }, null);
    // First time on the mic: sang tonight and has no earlier night (Sam and Ruth are new this time)
    var firsts = ['sam', 'ruth'].filter(function (x) { return who[x]; });
    return { songs: sung.length, singers: Object.keys(who).length, people: here.length, cheers: sung.reduce(function (t, e) { return t + (e.cheers || 0); }, 0),
      loud: loud, duets: sung.filter(function (e) { return e.with; }), firsts: firsts };
  }

  // R4B-08: a guest's "Ask the box's admin" on Ready for tonight, shared with Admin home (Needs you) on this browser.
  // shortcut: localStorage on one origin stands in for the box telling the admin; the real app sends it over the box.
  // Each entry: { by, check, name, at } (at: real ms). One per check; askedClear() is Admin's "Mark as seen".
  var ASKK = 'enc-asks';
  var checkNames = { make: 'Making new songs', space: 'Room for new songs', join: 'Phones can join' };
  function asked() { try { return JSON.parse(localStorage.getItem(ASKK)) || []; } catch (e) { return []; } }
  function ask(check, by) {
    var l = asked().filter(function (x) { return x.check !== check; }).concat([{ by: by, check: check, name: checkNames[check] || check, at: Date.now() }]);
    try { localStorage.setItem(ASKK, JSON.stringify(l)); } catch (e) { /* private mode: Admin's Dev > "A guest asked" still shows one */ }
  }
  function askedClear() { try { localStorage.removeItem(ASKK); } catch (e) { /* nothing stored */ } }
  // The phone's askAdmin (client/app.js) calls ask(); Admin home reads asked().

  // A fresh, editable copy of a moment, so neither app can change the shared story by accident.
  function at(id) { var m = M[id] || M.theo; var c = JSON.parse(JSON.stringify(m)); c.id = M[id] ? id : 'theo'; return c; }
  function code(c) { return c.slice(0, 4) + ' ' + c.slice(4); } // PINE42 shows as "PINE 42"

  return {
    songs: songs, people: people, everyone: everyone, me: 'sam', host: 'alex', admin: 'ruth', owner: 'ruth', lyrics: lyrics, crates: crates,
    moments: M, night: night, at: at, notices: notices, failures: failures, failRule: failRule, state: state, box: box, recap: recap, recapOf: recapOf, parts: parts, ask: ask, asked: asked, askedClear: askedClear,
    party: "Alex's living room", roomCode: 'PINE42', roomCodeShown: code('PINE42'), address: 'encore.local', joinUrl: 'encore.local/PINE42'
  };
})();
