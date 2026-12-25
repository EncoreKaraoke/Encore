// One RoomSnapshot fixture per party.js moment (01 §7). Run from core/: `bun scripts/fixtures-from-party.mjs`.
// source/party.js is `git show ui-polish-3:prototypes/app/shared/party.js` from EncoreUI-Assets, pinned by sha256.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), '..', 'tests', 'fixtures', 'party');
const SOURCE = join(FIXTURES, 'source', 'party.js');
const SOURCE_SHA256 = 'c7f40dad595685674684bcb2bc87ac987a35dd4968a3e7c6aa1c430ff8ba5e3e';

const MOMENTS = [
	'doors',
	'arrive',
	'theo',
	'jo',
	'duet',
	'late',
	'finale',
	'packed',
	'crowd3',
	'crowd8',
	'crowd13',
	'crowd20'
];
// 03 §1.5, as contract/roles.ts's (`sound` is #5674's).
const ROOM_CONTROLS = ['playback', 'skip', 'sound', 'line', 'people', 'screens', 'settings', 'crates', 'phases', 'night'];
const SIGN = { primary: 'pink', add: 'cyan', cheer: 'orange', late: 'lilac' };
// A turn whose song can't be made is its singer's to swap (D-11), so it reads `picking`, never out of the line.
const STATUS = { ready: 'queued', prep: 'preparing', cant: 'picking' };
const GUIDE_DEFAULT = 0.35; // RoomSettings.guideLevelDefault (03 D-43)

// party.js has no dates: a fixed night, with each moment's clock from its label (doors 7 pm, arrive 10 pm, late 1 am).
const CLOCK = {
	doors: '19:00',
	arrive: '22:00',
	theo: '22:05',
	jo: '22:10',
	duet: '22:40',
	late: '01:00',
	finale: '01:05'
};
const iso = (hhmm) => `${hhmm < '12:00' ? '2026-12-06' : '2026-12-05'}T${hhmm}:00.000Z`;
// The prototype's C-07 reads "Since 22:05" at every moment (app.js `cr.phaseSince`): the phase's start, never after the
// moment itself (doors at 7 pm, arrive at 10 pm are earlier).
const PHASE_SINCE = iso('22:05');

/** Runs party.js as the prototype page does at `?at=<moment>`; packed and crowd add their guests only then. */
function loadParty(src, at) {
	const sandbox = { window: {}, location: { search: `?at=${at}` } };
	runInNewContext(src, sandbox, { filename: 'party.js' });
	return sandbox.window.ENC_PARTY;
}

function momentFixture(src, at) {
	const P = loadParty(src, at);
	if (!P.moments[at]) throw new Error(`party.js has no moment "${at}"`);
	const m = P.at(at);
	const clock = iso(CLOCK[at] ?? '22:05');
	const ref = (id) => ({ singerId: id });
	const turnId = (e) => `turn-${e.who}-${e.song}`;
	const firstName = (id) => P.people[id].name.split(' ')[0];

	const locks = m.locks.map((name) => {
		const control = name.toLowerCase();
		if (!ROOM_CONTROLS.includes(control)) throw new Error(`moment "${at}" locks unknown control "${name}"`);
		return control;
	});
	const host = m.host ? { by: ref(m.host), since: iso(m.hostSince), locks, all: false } : null;

	const songIds = [];
	const useSong = (id) => {
		if (!songIds.includes(id)) songIds.push(id);
		return id;
	};
	const song = (id) => {
		const s = P.songs[id];
		const [min, sec] = s.len.split(':').map(Number);
		return {
			id,
			title: s.t,
			artist: s.a,
			year: s.y,
			durationSec: min * 60 + sec,
			state: P.state(id, at),
			duet: s.duet,
			signColour: SIGN[s.c.match(/accent-(\w+)/)[1]],
			tags: []
		};
	};
	// D-17 RecapSong: what a recap carries inline for every song it names (DL-BLD-39).
	const recapSong = (id) => {
		const { title, artist, signColour } = song(id);
		return { id, title, artist, signColour };
	};

	// The moment a song fails (party.js `failures`) shows its turn picking another, in its place, with nothing making it.
	const failedNow = (x) => P.failures.some((f) => f.moment === at && f.who === x.for && f.song === x.song);
	const picking = (e) => P.failures.some((f) => f.moment === at && f.who === e.who && f.song === e.song);
	const turns = m.line.map((e, i) => ({
		id: turnId(e),
		singer: ref(e.who),
		partner: e.with ? ref(e.with) : null,
		duet: e.with ? { state: 'joined' } : null,
		songId: useSong(e.song),
		status: picking(e) ? 'picking' : STATUS[P.state(e.song, at)],
		place: i + 1,
		etaMin: null,
		mine: e.who === P.me || e.with === P.me,
		keyShift: 0,
		guideLevel: GUIDE_DEFAULT,
		ready: false,
		retries: 0,
		out: false,
		round: 1
	}));

	const now = m.now
		? {
				turnId: turnId(m.now),
				singer: ref(m.now.who),
				partner: m.now.with ? ref(m.now.with) : null,
				songId: useSong(m.now.song),
				state: 'playing',
				startedAt: clock,
				positionSec: 0,
				positionAt: clock,
				durationSec: song(m.now.song).durationSec,
				keyShift: 0,
				guideLevel: GUIDE_DEFAULT,
				lyricsUrl: null,
				canKey: true
			}
		: null;

	const sung = m.sung.map((e) => ({
		turnId: turnId(e),
		singer: ref(e.who),
		partner: e.with ? ref(e.with) : null,
		songId: useSong(e.song),
		song: recapSong(e.song),
		cheers: e.cheers,
		...(e.skipped ? { skippedBy: ref(e.skipped) } : {})
	}));
	const making = m.making
		.filter((x) => !failedNow(x))
		.map((x) => ({
			songId: useSong(x.song),
			for: x.for ? ref(x.for) : null,
			job: x.job,
			pct: x.pct,
			worker: x.worker
		}));

	const r = P.recapOf(m.sung, m.here);
	const recap = {
		songs: r.songs,
		singers: r.singers,
		people: r.people,
		cheers: r.cheers,
		loud: r.loud
			? {
					turnId: turnId(r.loud),
					songId: r.loud.song,
					song: recapSong(r.loud.song),
					singer: ref(r.loud.who),
					...(r.loud.with ? { partner: ref(r.loud.with) } : {}),
					cheers: r.loud.cheers
				}
			: null,
		duets: r.duets.map((e) => ({
			songId: e.song,
			song: recapSong(e.song),
			singer: ref(e.who),
			partner: ref(e.with),
			cheers: e.cheers
		})),
		firsts: r.firsts.map(ref),
		privateCount: 0
	};

	const meHere = m.here.includes(P.me);
	const me = meHere
		? {
				singerId: P.me,
				name: P.people[P.me].name,
				slot: P.people[P.me].slot,
				isHost: m.host === P.me,
				isAdmin: !!P.people[P.me].admin,
				capabilities: Object.fromEntries(
					ROOM_CONTROLS.map((c) => [c, host && m.host !== P.me && locks.includes(c) ? 'locked' : 'yes'])
				),
				kept: false,
				hasLogin: false
			}
		: null;

	const people = m.here.map((id, i) => ({
		singerId: id,
		name: P.people[id].name,
		firstName: firstName(id),
		slot: P.people[id].slot,
		here: true,
		away: false,
		isHost: m.host === id,
		// Alex switched the TV on; Sam joins at 10 pm (arrive); everyone else was already singing. A second each, in
		// party.js's `here` order, so "newest first" (the TV's Who's here) reads as the prototype's (#2850).
		joinedAt: new Date(
			Date.parse(iso(id === P.host ? '19:00' : id === P.me ? '22:00' : '20:00')) + i * 1000
		).toISOString(),
		sungTonight: m.sung.filter((e) => e.who === id || e.with === id).length
	}));

	return {
		at,
		label: m.label,
		snapshot: {
			room: {
				code: P.roomCode,
				name: P.party,
				phase: m.phase,
				// D-22: the prototype's phases switch on their own ("On their own"), since 22:05 or the moment's clock.
				phaseMode: 'auto',
				phaseSince: PHASE_SINCE < clock ? PHASE_SINCE : clock,
				lastCall: !!m.lastCall,
				// Doors is the moment before the host starts the night (DL-BLD-52): the TV shows attract.
				started: at !== 'doors',
				cap: P.box.maxPhones,
				host,
				boxAdmin: { firstName: firstName(P.admin) }
			},
			me,
			people,
			turns,
			now,
			songs: songIds.map(song),
			cheers: { people: m.cheering.length, cheering: [...m.cheering], recent: [] },
			tv: { status: 'ok' },
			recap
		},
		sung,
		making
	};
}

/** The whole song library a served room's phone reads (#3020: Discover's See all, search, the surprise): every
 *  party.js song with its room play count (`sung`), and its state at each moment. Online hits are the client's. */
function libraryFixture(src) {
	const P = loadParty(src, 'theo');
	const songs = Object.entries(P.songs)
		.filter(([, s]) => !s.online)
		.map(([id, s]) => {
			const [min, sec] = s.len.split(':').map(Number);
			return {
				id,
				title: s.t,
				artist: s.a,
				year: s.y,
				durationSec: min * 60 + sec,
				duet: s.duet,
				signColour: SIGN[s.c.match(/accent-(\w+)/)[1]],
				sung: s.sung
			};
		});
	const states = Object.fromEntries(
		MOMENTS.map((at) => {
			const Pm = loadParty(src, at);
			return [at, Object.fromEntries(songs.map((s) => [s.id, Pm.state(s.id, at)]))];
		})
	);
	return { songs, states };
}

/** lists/catalogue.json (#3021): every party.js song, the songs each moment can't make or must prep, and the host's
 *  crates, for the lists a fixture room's phone reads (dev/fixture-lists.ts). Packed and crowd add their songs only
 *  then. A folder of its own, as the top level is one file per moment. */
function catalogue(src) {
	const songs = {};
	const states = {};
	let crates = [];
	for (const at of MOMENTS) {
		const P = loadParty(src, at);
		crates = P.crates.map((c) => ({ id: c.id, name: c.name, phase: c.phase ?? null, songs: c.songs }));
		states[at] = {};
		for (const [id, s] of Object.entries(P.songs)) {
			const [min, sec] = s.len.split(':').map(Number);
			songs[id] ??= { title: s.t, artist: s.a, year: s.y, durationSec: min * 60 + sec, duet: s.duet };
			const state = P.state(id, at);
			if (state !== 'ready') states[at][id] = state;
		}
	}
	return { songs, states, crates };
}

/** Every fixture file's name and text, from party.js source text. */
function buildFixtures(src) {
	const sha = createHash('sha256').update(src).digest('hex');
	if (sha !== SOURCE_SHA256) throw new Error(`party.js sha256 ${sha} is not the ui-polish-3 copy (${SOURCE_SHA256})`);
	const json = (value) => `${JSON.stringify(value, null, '\t')}\n`;
	return [
		...MOMENTS.map((at) => [`${at}.json`, json(momentFixture(src, at))]),
		['library.json', json(libraryFixture(src))],
		[join('lists', 'catalogue.json'), json(catalogue(src))]
	];
}

const outFlag = process.argv.indexOf('--out');
const out = outFlag > 0 ? process.argv[outFlag + 1] : FIXTURES;
mkdirSync(join(out, 'lists'), { recursive: true });
for (const [name, text] of buildFixtures(readFileSync(SOURCE, 'utf8'))) writeFileSync(join(out, name), text);
