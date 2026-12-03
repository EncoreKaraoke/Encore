/* Phone-only party data for the guest phone prototype: playlists, past nights, the host's setup checks.
 * The party itself (songs, people, the line, crates and the night's timeline) is ../shared/party.js,
 * which the TV reads too, so the phone and the TV tell the same story at every moment. */
window.ENC_DATA = (function () {
  var X = window.ENC_PARTY, A = { pink: 'var(--enc-color-accent-primary)', cyan: 'var(--enc-color-accent-add)', orange: 'var(--enc-color-accent-cheer)', lilac: 'var(--enc-color-accent-late)' };
  var songs = X.songs;
  // Everyone but Sam, whose phone this is ("me" in the app)
  var people = {};
  Object.keys(X.people).forEach(function (k) { if (k !== X.me) people[k] = X.people[k]; });
  var colourNames = ['Pink', 'Cyan', 'Orange', 'Lilac', 'Lime', 'Gold', 'Tomato', 'Sky', 'Mint', 'Violet'];

  var moods = [
    { id: 'feel', label: 'Feel-good', icon: 'bolt', c: A.pink },
    { id: 'ballad', label: 'Big ballads', icon: 'heart', c: A.orange },
    { id: 'shout', label: 'Shout-along', icon: 'flame', c: A.cyan },
    { id: 'slow', label: 'Slow & low', icon: 'moon', c: A.lilac },
    { id: 'duets', label: 'Sing together', icon: 'duet', c: A.cyan },
    { id: 'easy', label: 'Easy openers', icon: 'star', c: A.orange }
  ];
  var decades = ['60s', '70s', '80s', '90s', '2000s', '2010s', '2020s'];

  // The night's phase decides the first shelf (DESIGN.md: "Discover leads with").
  var phaseShelf = {
    warmup: { title: 'Easy openers', mood: 'easy', voice: 'Come on in', sign: 'Open' },
    peak: { title: 'Shout-along', mood: 'shout', voice: 'Encore!', sign: 'Encore!' },
    late: { title: 'Slow & low', mood: 'slow', voice: 'One more?', sign: 'Last call' }
  };

  // The guest's own saved lists (flow 13) and the host's hand-picked crates (flow 14). No song metadata needed.
  var playlists = [
    { id: 'pl-road', name: 'Road trip', songs: ['africa', 'dont-stop', 'wonderwall', 'mr-brightside', 'shake-it-off', 'bohemian'] },
    { id: 'pl-shower', name: 'Shower songs', songs: ['valerie', 'back-to-black', 'torn', 'rolling-deep'] },
    { id: 'pl-maybe', name: 'Maybe one day', songs: ['purple-rain', 'hallelujah', 'zombie'] }
  ];
  // Past nights this guest kept (G-33, G-34)
  var nights = [
    { id: 'n-oct', date: 'Sat 14 Nov', place: 'Alex’s living room', songs: ['valerie', 'africa', 'islands'], cheers: 42, with: 'priya', top: 'Mr Brightside', singers: 9, best: 'africa' },
    { id: 'n-sep', date: 'Fri 9 Oct', place: 'Jo’s flat', songs: ['torn', 'back-to-black'], cheers: 27, with: null, top: 'Dancing Queen', singers: 6, best: 'torn' },
    { id: 'n-aug', date: 'Sat 22 Aug', place: 'Alex’s living room', songs: ['dont-go'], cheers: 18, with: 'theo', top: 'Wonderwall', singers: 11, best: 'dont-go' }
  ];
  // The room's setup checks (C-01 Ready for tonight; H-03 and H-04 are states of it). box: the box's admin fixes it (Admin). state: ready | not | you (needs you) | checking
  // Each line leads with the outcome for guests; the technical reason sits under Details.
  var checks = [
    // start: the state on a fresh load. area / areaName: the Room settings screen that explains and fixes it.
    { id: 'tv', name: 'The TV is connected', ok: 'Living room TV is showing Encore.', down: 'The TV lost its connection. The line still works; reload the TV from Screens.', not: 'The TV isn\'t showing the party yet. Open encore.local/tv on the TV, then type its 4-digit code here.', fix: 'Pair the TV', hard: true, area: 'screens', areaName: 'Screens' },
    { id: 'sound', name: 'Sound plays on the TV', ok: 'You heard the test sound.', not: 'Did you hear the test sound on the TV?', fix: 'Play it again', you: true, area: 'output', areaName: 'Sound and output' },
    { id: 'join', name: 'Phones can join', ok: 'Phones on this wifi can open the party.', not: 'Phones can\'t open the party yet. The box\'s admin can switch it to the safe address.', detail: 'The party address starts with http://, not https://. On an address like that, phones block the camera (so the QR can\'t scan) and the key change.', fix: 'Use the safe address', hard: true, box: true },
    // Box checks read the shared box facts (../shared/party.js box), so the phone, Admin and the TV agree (R4B-04).
    // Low storage is only ever a Dev toggle (Dev › Storage is low), never the default.
    { id: 'make', name: 'Making new songs', ok: 'New songs from online take about 2 min to get ready.', not: X.box.problems.maker.phone, detail: 'The box isn\'t making songs: nothing is splitting voices or timing lyrics on it.', fix: 'Start making songs', box: true },
    { id: 'space', name: 'Room for new songs', ok: X.box.storage.freeGb + ' GB free: room for about ' + X.box.storage.songsRoom + ' more songs.', not: 'Only ' + X.box.storage.lowFreeGb + ' GB free. ' + X.box.problems.storage.phone.replace(/^[^:]*: /, '').replace(/^./, function (c) { return c.toUpperCase(); }), fix: 'Clear space', box: true },
    { id: 'test', name: 'A test song plays', ok: 'Valerie played on the TV with lyrics.', not: 'Play one short song to check lyrics and sound.', fix: 'Play a test song' }
  ];
  var credits = ['Song making: open-source vocal separation and lyric timing tools', 'Icons drawn for Encore', 'Sample songs belong to their artists; the prototype only shows titles'];

  // A moment of the shared night as the phone's line. Sam's own turn becomes the phone's "mine" placeholder.
  var seq = 0;
  function entry(e) { var o = { id: 't' + (++seq), who: e.who, song: e.song }; if (e.with) o.with = e.with; return o; }
  function moment(id) {
    var m = X.at(id);
    return {
      id: m.id, phase: m.phase, here: m.here.slice(), lastCall: !!m.lastCall,
      now: m.now ? (m.now.who === X.me ? { mine: true, who: 'me', song: m.now.song, left: 120 } : Object.assign(entry(m.now), { left: 102 })) : null,
      queue: m.line.map(function (e) { return e.who === X.me ? { id: 'me', mine: true } : entry(e); }),
      picks: m.line.filter(function (e) { return e.who === X.me; }).map(function (e) { return e.song; }),
      pool: m.pool.map(function (e) { var o = { who: e.who, song: e.song }; if (e.with) o.with = e.with; return o; }),
      sungTonight: m.sung.map(function (e) { return e.song; }).reverse(),
      host: m.host || null, hostSince: m.hostSince || null, locks: m.locks || []
    };
  }
  var start = moment('arrive'); // Sam's phone opens as Sam arrives: Theo singing, Jo and Priya + Mina waiting

  return {
    nights: nights, checks: checks, credits: credits, version: '3.0 (prototype)', joinUrl: X.joinUrl, address: X.address,
    playlists: playlists, crates: X.crates, sungTonight: start.sungTonight, moment: moment, everyone: X.everyone, me: X.me,
    songs: songs, people: people, everyonePeople: X.people, host: X.host, colourNames: colourNames, moods: moods, decades: decades,
    phaseShelf: phaseShelf, lyrics: X.lyrics, line: { now: start.now, queue: start.queue, pool: start.pool }, here: start.here,
    lastTime: ['back-to-black', 'torn', 'africa', 'dont-go'],
    recent: ['Amy Winehouse', 'Total Eclipse', 'ABBA'],
    tonight: ['Valerie', 'Queen', 'Adele', 'Duets', 'Dolly'],
    roomCode: X.roomCode, roomCodeShown: X.roomCodeShown,
    party: X.party,
    // Shared facts the phone reads instead of making them up (review 4): roles, the box, the night's numbers, duet parts
    admin: X.admin, box: X.box, at: X.at, recap: X.recap, parts: X.parts, failRule: X.failRule, state: X.state,
    oldCodes: ['PINE41'] // last party's code: it has expired (R4C-21)
  };
})();
