/* Mock data for the Server admin prototype (../admin/). Read-only use of ../shared/party.js, which is the single
 * source of truth for the night (R4B-04, R4B-09): songs and which are ready, being made or can't be made, people,
 * who is host, who owns the box (the admin), and storage. Admin never invents a different story; where party.js
 * has no field yet, the fallback below says the same thing the phone and the TV say.
 * Every key and token here is an obvious placeholder. Hosts use example.local. Worker names are made up.
 * Field names follow Encore's real data where it exists (job_attempts columns, GlobalSettings, worker hello). */
window.ENC_ADMIN = (function () {
  'use strict';
  var NOW = new Date(2026, 11, 2, 22, 5).getTime(); // the 'theo' moment: after 10 pm, before Alex takes host at 22:35
  var MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
  var P = window.ENC_PARTY, PB = P.box || {};

  // ---- Facts of the night, all read from party.js ----
  // Which moment Admin shows: ?at=<moment> like the TV, default 'theo' (Theo sings, Sam is 3rd, nobody is host yet).
  var atQ = typeof location !== 'undefined' ? (location.search.match(/[?&]at=([a-z0-9]+)/) || [])[1] : null;
  var momentId = P.moments[atQ] ? atQ : 'theo', M = P.at(momentId), mi = P.night.indexOf(momentId);
  // Roles (owner decision 1, Dec 3): Alex is the host only; the admin is the box's owner, a different person.
  var ownerId = P.admin || PB.admin || P.owner;
  var night = {
    moment: momentId, owner: ownerId, host: M.host || null, hostSince: M.hostSince || null, locks: M.locks || [],
    room: P.roomCodeShown, party: P.party, here: M.here.length,
    storage: PB.storage, problems: PB.problems || {}, hide: PB.hide || ['host', 'admin'], words: PB.words || {},
    failRule: P.failRule
  };
  var ids = Object.keys(P.songs);
  // Failures that already happened by this moment (P.failures), and songs that can't be made (ready 'cant')
  var pastFails = (P.failures || []).filter(function (f) { return P.night.indexOf(f.moment) >= 0 && P.night.indexOf(f.moment) < mi; });
  // What the box is making right now: exactly moments[id].making (never the song on now, never a ready song)
  var making = (M.making || []).filter(function (j) { return P.songs[j.song]; });
  var box = {
    name: 'encore.example.local',
    version: '2.4.1',
    adminKey: 'ADMIN-KEY-EXAMPLE',
    keyMasked: '---- 7f3a',
    join: 'https://encore.example.local',
    lan: 'http://192.168.1.20:3000',
    sessionUntil: 'Jan 1, 2027',
    adminSessions: 3
  };

  // Three workers: a GPU box, a CPU laptop, and one that's offline.
  var workers = [
    {
      id: 'stage-gpu', name: 'Stage GPU', machine: 'stage-gpu.example.local · Linux x86_64',
      cpu: 16, mem: '32 GB', device: 'gpu', gpu: 'NVIDIA RTX 3060', vram: '12 GB', container: true,
      version: '0.1.0', status: 'working', lastSeen: NOW,
      now: null,
      does: { fetch: true, stems: true, align: true },
      at: { fetch: 1, stems: 1, align: 1 },
      over: { stemsModel: 'htdemucs_ft', asrModel: 'medium' },
      has: ['htdemucs', 'htdemucs_6s', 'htdemucs_ft', 'bs-roformer-1297'],
      zoo: 135, warnings: []
    },
    {
      id: 'kitchen-laptop', name: 'Kitchen laptop', machine: 'kitchen-laptop.example.local · Linux x86_64',
      cpu: 8, mem: '16 GB', device: 'cpu', gpu: null, vram: null, container: true,
      version: '0.1.0', status: 'working', lastSeen: NOW,
      now: null,
      does: { fetch: true, stems: true, align: true },
      at: { fetch: 1, stems: 1, align: 1 },
      over: {},
      has: ['htdemucs', 'htdemucs_6s'],
      zoo: 0, warnings: []
    },
    {
      id: 'old-mini', name: 'Old mini', machine: 'old-mini.example.local · Linux x86_64',
      cpu: 4, mem: '8 GB', device: 'cpu', gpu: null, vram: null, container: true,
      version: '0.1.0', status: 'offline', lastSeen: NOW - 2 * HOUR - 6 * MIN,
      now: null,
      does: { fetch: false, stems: false, align: true },
      at: { fetch: 1, stems: 1, align: 1 },
      over: { fetch: 'off', stems: 'off' },
      has: ['htdemucs'],
      zoo: 0, warnings: []
    }
  ];

  // Model choices. rank = Encore's quality rank (separators.ts). Aligner and Whisper lists are not reported by workers yet (B4).
  var models = {
    stems: [
      { id: 'htdemucs', label: 'Demucs htdemucs', rank: 10, note: 'Fast, good' },
      { id: 'htdemucs_6s', label: 'Demucs 6-stem', rank: 15, note: 'Also splits guitar and piano' },
      { id: 'htdemucs_ft', label: 'Demucs fine-tuned', rank: 20, note: 'Better, about 4 times slower' },
      { id: 'bs-roformer-1297', label: 'Roformer bs-1297', rank: 35, note: 'Best, slow on CPU', gpuMem: 6 }
    ],
    stemsSlider: ['htdemucs', 'htdemucs_ft', 'bs-roformer-1297'],
    asr: [
      { id: 'tiny', label: 'Whisper tiny' }, { id: 'base', label: 'Whisper base' },
      { id: 'small', label: 'Whisper small' }, { id: 'medium', label: 'Whisper medium', slowCpu: true },
      { id: 'large-v3', label: 'Whisper large-v3', slowCpu: true, gpuMem: 6 }
    ],
    aligner: [
      { id: 'HUBERT_ASR_LARGE', label: 'HuBERT large (default)' },
      { id: 'HUBERT_ASR_XLARGE', label: 'HuBERT extra large' },
      { id: 'WAV2VEC2_ASR_LARGE_960H', label: 'wav2vec 2 large' },
      { id: 'MMS_FA', label: 'MMS (many languages)' }
    ],
    sync: [
      { id: 'forced', label: 'Word by word' },
      { id: 'lines', label: 'Line by line' }
    ],
    fetcher: [{ id: 'ytdlp', label: 'YouTube (yt-dlp)' }]
  };

  // The server-wide default profile (today's GlobalSettings, re-labelled) plus the room Quality ceiling.
  var profile = {
    fetcher: 'ytdlp',
    stemsModel: 'htdemucs',
    upgrade: false, upgradeModel: 'bs-roformer-1297',
    syncMode: 'forced', aligner: 'HUBERT_ASR_LARGE', asrModel: 'base',
    ceiling: 'none',
    gpuFirst: true, cpuAfterMin: 1,
    perSinger: 3
  };

  // ---- The job log: one row per attempt, same columns as Encore's job_attempts table ----
  var seed = 7;
  function rnd() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }
  function pick(list) { return list[Math.floor(rnd() * list.length)]; }
  function between(a, b) { return a + rnd() * (b - a); }
  function secs(len) { var p = len.split(':'); return +p[0] * 60 + +p[1]; }

  var songIds = ids;
  function stateNow(id) { return P.state ? P.state(id, momentId) : P.songs[id].ready; }
  // Worker errors as their own words (classified the way metrics.ts classifies them)
  var ERR = {
    'rate-limited': 'ERROR: [youtube] HTTP Error 429: Too Many Requests',
    removed: 'ERROR: [youtube] Video unavailable. This video has been removed by the uploader',
    'out-of-memory': 'CUDA out of memory. Tried to allocate 1.46 GiB (GPU 0; 11.76 GiB total capacity)',
    'worker-lost': 'worker died: lease expired after 30 s without progress',
    hung: 'stopped as hung: no progress for 600 s',
    silent: 'digital silence in the vocals stem'
  };
  var attempts = [];
  var nextId = 1;
  function add(a) { a.id = 'att-' + (nextId++); attempts.push(a); return a; }

  // Speed in seconds of work per second of song (realtime factor), by device and model
  var RT = {
    gpu: { htdemucs: 0.05, htdemucs_ft: 0.13, 'bs-roformer-1297': 0.3, align: 0.09 },
    cpu: { htdemucs: 0.85, htdemucs_ft: 2.6, 'bs-roformer-1297': 4.8, align: 0.32 }
  };
  var DEV = { 'stage-gpu': 'gpu', 'kitchen-laptop': 'cpu', 'old-mini': 'cpu' };

  // One step of one process, with retries. Returns the finish time, or null if it gave up.
  function step(proc, type, t, wid, opts) {
    for (var n = 1; n <= 3; n++) {
      var wait = rnd() < 0.15 ? between(30, 90) : between(1, 14);
      var dev = DEV[wid];
      var model = type === 'stems' ? (wid === 'stage-gpu' ? (t > NOW - 10 * DAY ? 'htdemucs_ft' : 'htdemucs') : 'htdemucs') : null;
      var asr = type === 'align' ? (wid === 'stage-gpu' && t > NOW - 10 * DAY ? 'medium' : 'base') : null;
      var work, stages;
      if (type === 'fetch') {
        work = between(5, 22);
        stages = [{ stage: 'download', ms: work * 780 }, { stage: 'identify', ms: work * 220 }];
      } else if (type === 'stems') {
        work = proc.audioSec * RT[dev][model] * between(0.85, 1.2) + 4;
        stages = [{ stage: 'decode', ms: 1800 }, { stage: 'separate', ms: (work - 4) * 1000 }, { stage: 'probe_silence', ms: 600 }, { stage: 'measure_profile', ms: 1100 }, { stage: 'publish', ms: 500 }];
      } else {
        work = proc.audioSec * RT[dev].align * between(0.8, 1.3) + 3;
        var asrUsed = rnd() < 0.25;
        stages = [{ stage: 'find_text', ms: 2200 }, { stage: 'time_text', ms: (work - 3) * (asrUsed ? 450 : 1000) }];
        if (asrUsed) stages.push({ stage: 'transcribe', ms: (work - 3) * 550 });
        stages.push({ stage: 'publish', ms: 800 });
      }
      // opts.fail: the first try fails this way; opts.fails: try n fails as fails[n-1] (a scripted song that never got made).
      // Random failures are ones a retry fixes, so a ready song never ends on a failed run.
      var fail = opts.fails ? opts.fails[n - 1] || null : opts.fail && n === 1 ? opts.fail : (rnd() < 0.025 ? pick(type === 'fetch' ? ['rate-limited'] : ['worker-lost', 'hung']) : null);
      if (fail === 'out-of-memory' && dev !== 'gpu') fail = null;
      var assigned = t + wait * 1000, started = assigned + 400;
      var finished = started + (fail ? work * between(0.2, 0.7) : work) * 1000;
      add({
        jobId: proc.id + '-' + type, mediaId: proc.mediaId, processingId: proc.id, jobType: type, attempt: n,
        workerId: wid, enqueuedAt: t, assignedAt: assigned, startedAt: started, finishedAt: finished,
        outcome: fail ? (fail === 'worker-lost' ? 'abandoned' : 'failed') : 'ready', error: fail ? ERR[fail] : null,
        engine: model ? 'demucs' : null, model: model, backend: type === 'stems' ? 'torch' : null, device: dev === 'gpu' ? 'cuda' : 'cpu',
        threads: dev === 'gpu' ? 8 : (wid === 'kitchen-laptop' ? 8 : 4), concurrency: 1, asrModel: asr, syncMode: type === 'align' ? 'forced' : null,
        aligner: type === 'align' ? 'HUBERT_ASR_LARGE' : null, audioSec: proc.audioSec, stages: stages, by: proc.by || null
      });
      if (!fail) return finished;
      if (fail === 'removed' || fail === 'silent') return null; // retrying won't help
      t = finished;
      if (fail === 'out-of-memory' || (opts.fails && opts.moveTo)) wid = opts.moveTo || 'kitchen-laptop';
    }
    return null;
  }

  function process(mediaId, t, opts) {
    opts = opts || {};
    var proc = { id: 'proc-' + (nextId), mediaId: mediaId, audioSec: secs(P.songs[mediaId].len), by: opts.by };
    var oldMiniUp = t < NOW - 2.2 * HOUR;
    var f = step(proc, 'fetch', t, rnd() < 0.6 ? 'stage-gpu' : 'kitchen-laptop', { fail: opts.fetchFail });
    if (f === null) return;
    var s = step(proc, 'stems', f + 200, opts.stemsOn || (rnd() < 0.75 ? 'stage-gpu' : 'kitchen-laptop'), { fail: opts.stemsFail, fails: opts.stemsFails, moveTo: opts.moveTo });
    if (s === null) return;
    var r = rnd();
    step(proc, 'align', s + 200, r < 0.5 ? 'stage-gpu' : (r < 0.85 || !oldMiniUp ? 'kitchen-laptop' : 'old-mini'), {});
  }

  // Songs picked per day, newest first. Party nights are busy.
  var perDay = [12, 3, 0, 2, 14, 9, 2, 0, 1, 0, 11, 8, 0, 0, 2, 1, 0, 13, 7, 0, 1, 0, 0, 9, 10, 2, 0, 0, 3, 0];
  for (var d = perDay.length - 1; d >= 0; d--) {
    var start = NOW - d * DAY - (d === 0 ? 3 * HOUR : 5 * HOUR);
    for (var i = 0; i < perDay[d]; i++) {
      var t = start + i * between(6, 14) * MIN;
      if (t > NOW - 20 * MIN) break;
      // Only songs the phone shows as ready have past runs; songs being made or that can't be made have their own stories
      process(pick(songIds.filter(function (id) { return stateNow(id) === 'ready'; })), t);
    }
  }
  // Scripted stories the screens point at, from party.js:
  // - each song with ready 'cant' and a `failed` reason (Bohemian Rhapsody: stems, out of memory on Stage GPU). It failed
  //   this afternoon; two more tries on Kitchen laptop hung, so Encore gave up. Nobody was waiting for it.
  // - each failure in P.failures that has happened by this moment (Kai's Livin' on a Prayer after the duet): Kai kept
  //   their spot and picked another song (owner decision 3, Dec 3). The admin is told on Admin home.
  var RS = { 'out-of-memory': 'out-of-memory', hung: 'hung', 'worker-lost': 'worker-lost', 'rate-limited': 'rate-limited', removed: 'removed' };
  var failed = [];
  ids.forEach(function (id) {
    var f = P.songs[id].failed; if (!f || P.songs[id].ready !== 'cant') return;
    var at = NOW - 4 * HOUR - 10 * MIN;
    process(id, at, { stemsOn: f.worker || 'stage-gpu', stemsFails: [RS[f.reason] || 'hung', 'hung', 'hung'], moveTo: 'kitchen-laptop' });
    failed.push({ mediaId: id, by: null, at: at, job: f.job, reason: f.reason, worker: f.worker, tonight: false });
  });
  pastFails.forEach(function (f, i) {
    var at = NOW - 6 * MIN - i * MIN;
    process(f.song, at, { by: f.who, stemsOn: f.worker || 'stage-gpu', stemsFails: [RS[f.reason] || 'hung', 'hung', 'hung'], moveTo: 'kitchen-laptop' });
    failed.push({ mediaId: f.song, by: f.who, at: at, job: f.job, reason: f.reason, worker: f.worker, swap: f.swap, tonight: true });
  });
  if (P.songs.zombie) process('zombie', NOW - 3 * DAY, { fetchFail: 'rate-limited' });
  // A song being made right now already has its download done (a log row), so A-24 shows how far it got
  making.forEach(function (j) { if (j.job !== 'fetch') step({ id: 'proc-' + nextId, mediaId: j.song, audioSec: secs(P.songs[j.song].len), by: j.for }, 'fetch', NOW - 3 * MIN, 'stage-gpu', {}); });
  attempts.sort(function (a, b) { return a.enqueuedAt - b.enqueuedAt; });

  // ---- Right now: the jobs table (status queued / assigned / running) ----
  // The jobs table right now: party.js's moments[id].making, one row each (job, worker, progress, who it's for)
  var STAGE = { fetch: 'download', stems: 'separate', align: 'time_text' };
  var queue = making.map(function (j, i) {
    var run = !!j.worker;
    return { mediaId: j.song, jobType: j.job, status: run ? 'running' : 'queued', workerId: j.worker || null, stage: STAGE[j.job], pct: j.pct || 0,
      why: run ? null : 'Waiting for a free worker', since: NOW - (40 + i * 15) * 1000, for: j.for || null };
  });
  queue.forEach(function (j) {
    if (j.status !== 'running') return;
    var w = workers.filter(function (x) { return x.id === j.workerId; })[0];
    if (w) w.now = { song: j.mediaId, type: j.jobType, what: j.jobType === 'stems' ? 'Splitting the voice' : j.jobType === 'align' ? 'Timing the lyrics' : 'Downloading', pct: j.pct };
  });

  // ---- Library extras: per song, which songs are kept, sizes ----
  var library = {};
  songIds.forEach(function (id, i) {
    library[id] = { kept: i % 5 === 0, sizeMb: Math.round(between(38, 96)), added: NOW - Math.round(between(1, 90)) * DAY, plays: P.songs[id].sung || 0, lyrics: i % 4 === 1 ? 'Captions from the video' : 'LRCLIB, synced' };
  });

  // Guests' "Report a lyrics problem"
  var reports = [
    { id: 'r1', mediaId: 'take-on-me', by: 'mina', at: NOW - 22 * MIN, what: 'Words come in early', line: 'Every light in the room is on you now', open: true },
    { id: 'r2', mediaId: 'dont-stop', by: 'theo', at: NOW - 95 * MIN, what: 'A line is wrong', line: 'Sing it loud, the sofa knows the words', note: 'Second chorus has the wrong words', open: true },
    { id: 'r3', mediaId: 'wonderwall', by: 'priya', at: NOW - 2 * DAY, what: 'No lyrics showed', open: true }
  ];

  // Saved accounts (person_logins). Names and colour slots come from party.js.
  // Ruth (party.js admin + owner) is the one login that opens Admin. Alex is tonight's host and has no admin power.
  var accounts = [
    { id: 'alex', phones: 2, password: true, lastSeen: NOW - 4 * MIN, admin: false, nights: 9 },
    { id: 'priya', phones: 1, password: true, lastSeen: NOW - 6 * MIN, admin: false, nights: 7 },
    { id: 'mina', phones: 1, password: false, lastSeen: NOW - 8 * MIN, admin: false, nights: 3 },
    { id: 'theo', phones: 3, password: true, lastSeen: NOW - 2 * MIN, admin: false, nights: 5 },
    { id: 'jo', phones: 1, password: false, lastSeen: NOW - 12 * MIN, admin: false, nights: 1 },
    { id: 'ruth', phones: 2, password: true, lastSeen: NOW - 3 * MIN, admin: true, nights: 6 }
  ];

  // Storage roots (MEDIA_DIR split into audio / derived / meta) inside the cap, from party.js box.storage: songs use
  // 127.2 of the 150 GB cap, so 22.8 GB are left for new songs. The phone's "Room for new songs" says the same.
  var BS = PB.storage;
  var storage = {
    capGb: BS.capGb, diskFreeGb: BS.diskFreeGb, freeGb: BS.freeGb, songsRoom: BS.songsRoom, lowFreeGb: BS.lowFreeGb, lowSongsRoom: BS.lowSongsRoom, stopGb: 1,
    parts: [
      { id: 'audio', label: 'Original audio', gb: 52.2, keep: true, note: 'Back this up. Encore never clears it.' },
      { id: 'derived', label: 'Made files (stems, mixes)', gb: +(BS.usedGb - 52.2 - 0.32 - 0.18).toFixed(2), clearable: 4.1, note: 'Can be made again. Songs nobody sang in 90 days can go.' },
      { id: 'meta', label: 'Lyrics and song facts', gb: 0.32, keep: true, note: 'Small. Back this up.' },
      { id: 'thumbs', label: 'Thumbnails', gb: 0.18, clearable: 0.18, capGb: 0.2, note: 'Cache, refills by itself.' }
    ]
  };

  // The room: host and locks at this moment (nobody until the duet, then Alex from 22:35). Admin isn't automatically host.
  var rooms = [{ code: night.room, people: night.here, host: night.host, hostSince: night.hostSince, locks: night.locks, phase: M.phase === 'late' ? 'Late' : M.phase === 'warmup' ? 'Warm-up' : 'Peak', cap: P.box.maxPhones, // R4C-20: the limit behind "This party is full"
    // R4C-14: the night's totals, from the same party.js recap the phone and the TV read. At the finale they include
    // the last song (finale.now), as the phone's "Night saved" and the TV's T-12 do.
    tonight: P.recap(momentId, momentId === 'finale' ? M.now : null), withLast: momentId === 'finale' }];

  // Box warnings on phones (owner decision 2, Dec 3): a guest hides one on their own phone only; hiding one for the
  // whole room takes the host or an admin (party.js box.hide). Admin lists those with who hid them. Dev > "Warning
  // hidden for the room" adds one by tonight's host (or, with no host yet, by the admin).
  var hiddenDemo = { check: 'storage', by: night.host || ownerId, role: night.host ? 'host' : 'admin', at: NOW - 9 * MIN };
  // A guest's "Ask the box's admin" (R4B-08), shown under Dev > "A guest asked"
  var asks = [{ by: P.me, check: 'make', name: 'Making new songs', at: NOW - 2 * MIN }];

  return {
    NOW: NOW, MIN: MIN, HOUR: HOUR, DAY: DAY,
    box: box, workers: workers, models: models, profile: profile,
    attempts: attempts, queue: queue, library: library, reports: reports,
    accounts: accounts, storage: storage, rooms: rooms,
    night: night, failed: failed, hiddenDemo: hiddenDemo, asks: asks
  };
})();
