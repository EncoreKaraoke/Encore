// Builds a fixture room (D-32): a party.js moment from tests/fixtures/party, then each `?state=` name and override
// in order (01 §7.1). Pure apart from reading the fixture file; the route in fixture-route.ts holds the result.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
	ROOM_CONTROLS,
	type HostState,
	type MeView,
	type RecapSong,
	type RoomSnapshot,
	type Screen,
	type Turn
} from '$lib/contract';
import { etaOf, myTonightOf, recapOf, type SungEntry } from '$lib/party/derive';
import { toRoomSettings, type RoomSettings } from '$lib/contract/settings';
import { DEFAULT_ROOM_SETTINGS } from '$lib/contract/core/settings';
import {
	extrasOverride,
	isMoment,
	isOverrideKey,
	isOverrideValue,
	isStateName,
	STATES,
	type Moment,
	type OverrideKey,
	type Overrides
} from './fixture-registry';
import type { FixtureTvFacts } from '$lib/server/fixture-tv';
import { TV_TIMINGS, tvLyricsUrl } from '$lib/server/tv/tv-snapshot';
import type { Phase } from '$lib/contract';
import {
	addWarning,
	ALEX_PRESET,
	holdMaker,
	NAME_SETS,
	reactionBursts,
	setHost,
	setLine,
	setNames,
	setPeople
} from './fixture-people';
import {
	applyTvState,
	bandActor,
	borrowTheosSong,
	CROWD,
	fixtureLyricVersion,
	LEAD_IN_FIXTURE_SEC
} from './fixture-tv-states';
import songColours from './fixture-song-colours.json';
import type { EndedPage } from '$lib/server/fixture-fault';
import type { EndedState } from '$lib/contract/night';
import { buildChecks, forGuest } from '$lib/server/checks/build';

// shortcut: tests/fixtures/party (ENC-FND-004) carries a partial `room`; the loader passes it through as written
// until the snapshot's own D-items fill it in.
export type FixtureSnapshot = Omit<RoomSnapshot, 'room' | 'me'> & {
	room: Record<string, unknown> & { host: HostState | null; boxWarnings?: { id: string; key: string }[] };
	me: MeView | null;
};

export interface FixtureRequest {
	at: Moment;
	states: (keyof typeof STATES)[];
	overrides: Overrides;
}

export interface FixtureRoom {
	/** The moment the room was read from; its library and sung songs are the served lists' (fixture-library.ts), and
	 *  its songs' states the playlists' and crates' (fixture-lists.ts). */
	at: Moment;
	sungTonight: string[];
	snapshot: FixtureSnapshot;
	/** Cheer bursts per second the server generates for the run (TVS-40 `reactions=`). */
	reactionsPerSec: number;
	offline: boolean;
	/** `?state=loading` (S-04): a page's streamed `load` never settles while this room is served.
	 *  shortcut: no page streams its lists yet; the first one (G-05 Discover) reads this. */
	holdLoads: boolean;
	/** `savefail=1` (C-02 §2): the room's settings saves are refused while this room is served. */
	saveFails?: true;
	/** `?state=join-full` (S-11): the room's join preview says full and a join is refused (fixture-join.ts). */
	joinFull?: true;
	/** `?state=join-ended` (G-01 §5): the room's join preview answers `410 room_ended` (fixture-join.ts). */
	joinEnded?: true;
	/** `?state=no-nights` (G-33's No nights): this phone's history is deleted, so its kept nights read empty. */
	noNights?: true;
	/** `?state=playlist-empty` (G-13's empty new list): "Go-tos", no songs yet, heads the playlists (fixture-lists.ts). */
	newList?: true;
	/** `?state=first-time` (G-12-AT-01): a first-time guest, with no playlists yet. */
	noLists?: true;
	/** `?state=report-fail` (G-10-AT-09): a lyrics report is refused while this room is served. */
	reportFails?: true;
	/** `?state=surprise-empty` (G-11-AT-07): too few songs qualify for a surprise, so D-36 answers `song: null`. */
	surpriseEmpty?: true;
	/** `?state=ideas-error` (G-05 §5): `/api/room/shelves` fails while this room is served. */
	shelvesFail?: true;
	/** `?state=T-04/line-timed` and `-cjk` (T-04 AT-21): the turn's lyrics are line-timed, with no word times. */
	lineTimed?: true;
	/** #5676: the turn's lyrics have breaks (`BREAKS`): a solo, a short break and an outro. */
	breaks?: true;
	/** `?state=crates-empty` (C-12-AT-06): the room has no crates, so C-12 offers the starters. */
	noCrates?: true;
	/** `?state=crate-thin-featured` / `crate-no-songs` (#5294, #5299): Duets featured with 2 ready, or with no songs. */
	duets?: 'thin-featured' | 'no-songs';
	/** `?state=removed` (S-08): who took this phone out of the room, and the room's code. */
	removed?: { name: string; code: string };
	/** `?state=ended` and its variants (S-07): `/ended`'s load, as the night record would answer it. */
	ended?: EndedPage;
	/** What the TV is told beyond the room (T-01's `waiting` and `expired`), #2587. */
	tv: FixtureTvFacts;
	/** `?state=after-song` (G-24): the phone's song is done, and `/turn` opens its after-song. */
	afterSong?: true;
	/** `?state=online-pending` (G-06-AT-07): Search's online part never answers while this room is served. */
	holdOnline?: true;
}

export type Parsed<T> = { ok: true; value: T } | { ok: false; field: string };

const FIXTURE_DIR = join('tests', 'fixtures', 'party');

/** Validates a request against the registry: an unknown moment, state or override value is refused, naming its field;
 *  an unknown override key is ignored. */
export function parseFixtureRequest(at: unknown, state: unknown, overrides: unknown): Parsed<FixtureRequest> {
	if (!isMoment(at)) return { ok: false, field: 'at' };
	if (state !== undefined && typeof state !== 'string') return { ok: false, field: 'state' };
	const states = state ? state.split(',').map((s) => s.trim()) : [];
	if (!states.every(isStateName)) return { ok: false, field: 'state' };
	// `joined` is arrive's and doors' alone: anywhere else Sam has joined already, so asking for it is a mistake.
	if (states.includes('joined') && at !== 'arrive' && at !== 'doors') return { ok: false, field: 'state' };
	if (overrides !== undefined && (overrides === null || typeof overrides !== 'object' || Array.isArray(overrides)))
		return { ok: false, field: 'overrides' };
	const out: Overrides = {};
	for (const [key, value] of Object.entries((overrides ?? {}) as Record<string, unknown>)) {
		// D-47 (API-02): an override this registry doesn't know is ignored; a known one with a bad value is refused.
		if (!isOverrideKey(key)) continue;
		if (!isOverrideValue(key, value)) return { ok: false, field: key };
		(out as Record<OverrideKey, unknown>)[key] = value;
	}
	return { ok: true, value: { at, states: states as (keyof typeof STATES)[], overrides: out } };
}

/** The moment's songs sung so far, oldest first (party.js `sung`). */
const readSung = (at: Moment): SungEntry[] =>
	(JSON.parse(readFileSync(join(process.cwd(), FIXTURE_DIR, `${at}.json`), 'utf8')) as { sung: SungEntry[] }).sung;

/** C-08 (client/app.js `crFresh`, #3020): the living room TV, in sync, and the kitchen tablet 0.8 s behind on the
 *  Up next board (the prototype's `next`). */
const SCREENS: readonly Screen[] = [
	{
		id: 'tv',
		name: 'Living room TV',
		main: true,
		shows: 'all',
		sync: 'ok',
		status: 'ok',
		joinedAt: '2026-12-05T20:40:00.000Z'
	},
	{
		id: 'kit',
		name: 'Kitchen tablet',
		main: false,
		shows: 'board',
		sync: 'behind',
		behindSec: 0.8,
		status: 'ok',
		joinedAt: '2026-12-05T21:05:00.000Z'
	}
];

const readFile = (at: Moment) =>
	JSON.parse(readFileSync(join(process.cwd(), FIXTURE_DIR, `${at}.json`), 'utf8')) as {
		snapshot: FixtureSnapshot;
		sung: SungEntry[];
	};

/** `hidden`: people who opted out of being named (OPEN-Q10), for the finale's recap. `joined` (the `joined` state): at
 *  `arrive`, Sam has joined; at `doors`, Sam joins Alex's room, started with nothing on, as the phone prototype opens
 *  there (`app.js` `applyMoment`'s `autoJoin`, its `started: true`). */
export function readMoment(at: Moment, hidden?: ReadonlySet<string>, joined = false): FixtureSnapshot {
	const file = readFile(at);
	const snapshot = file.snapshot;
	// The join screens at `arrive` (G-01 to G-04) are seen before joining, so nobody is "me" yet.
	if (at === 'arrive' && !joined) snapshot.me = null;
	if (at === 'doors' && joined) {
		const arrive = readFile('arrive').snapshot;
		const sam = arrive.people.find((p) => p.singerId === arrive.me?.singerId);
		const since = snapshot.people[0]?.joinedAt;
		snapshot.me = arrive.me;
		if (sam) snapshot.people.push(since ? { ...sam, joinedAt: since } : sam);
		snapshot.room.started = true;
	}
	// The wire always carries these; the moments' partial files don't (the (client) Now bar reads `checks` and the
	// settings, /turn reads `tonight`, C-01's area values read `screens`, C-12 loads its crates once per `cratesRev`).
	snapshot.room.checks ??= [];
	snapshot.room.cratesRev ??= 0;
	snapshot.room.screens ??= SCREENS.map((s) => ({ ...s }));
	snapshot.room.settings ??= toRoomSettings(DEFAULT_ROOM_SETTINGS);
	if (snapshot.me) snapshot.me.tonight ??= [];
	// G-26, G-23: a made song has its guide voice, as every prototype song does (the Sound sheet and On deck offer Off,
	// Low and Full; #5784 dims On deck's for a made song without one).
	for (const song of snapshot.songs) {
		if (song.id === snapshot.now?.songId || song.state === 'ready') song.hasGuide = true;
	}
	// The moments' files name who's cheering by singer id ("jo"); the wire, as the room's own tally, by first name.
	if (snapshot.cheers) {
		const first = new Map(snapshot.people.map((p) => [p.singerId, p.firstName]));
		snapshot.cheers.cheering = snapshot.cheers.cheering.map((id) => first.get(id) ?? id);
	}
	// G-28's prototype asks for a duet at Theo's: `#who/islands` (01 §7.1).
	if (at === 'theo') addIslands(snapshot);
	// D-44 Song colours (#2558): Theo's song has a picture, so T-04's budget and paint checks run with the wash on.
	// No onsets or energy: the beat itself stays the room's hue, as a song with no record. The palette is the worker's
	// sidecar data, so it lives in JSON as the sidecar does, not as a colour in code (DS-16).
	// T-04 §8: the beat dots show only with a tempo (#5040 ruling), so the song on stage has one: 120 bpm, the 500 ms
	// pulse the dots and the phone's ring drew before.
	if (snapshot.now)
		snapshot.now.beat = {
			bpm: 120,
			onsetsMs: [],
			energy: [],
			...(at === 'theo' && { palette: [...songColours.theo] })
		};
	// T-11, T-12, G-24 and S-07 read the night's end totals, after Valerie (01 §7.1; the fixture holds the 9 so far).
	if (at === 'finale' && snapshot.now) {
		const here = snapshot.people.filter((p) => p.here).length;
		const sung = [...file.sung, lastSong(snapshot.songs as FixtureSong[], snapshot.now)];
		// party.js: Sam and Ruth are new this time.
		snapshot.recap = recapOf(sung, here, (ids) => ['sam', 'ruth'].filter((x) => ids.includes(x)), hidden);
		// D-17: your own songs from the same entries (S-07's "You sang Valerie").
		if (snapshot.me) snapshot.me.tonight = myTonightOf(sung, snapshot.me.singerId);
	}
	fillEta(snapshot);
	return snapshot;
}

/** D-25: the server gives each waiting turn its minutes to start, a later round's too (it has no place); the moments'
 *  files leave them null, so a phone read "0 min". Filled the same way, placed turns first and then the later rounds,
 *  with the song on stage where the prototype's moment holds it: 102 s from its end, or 120 s when it is yours
 *  (`client/data.js` `moment`). */
function fillEta(s: FixtureSnapshot): void {
	const left = s.now && (s.now.singer.singerId === s.me?.singerId ? 120 : 102);
	const waiting = (x: Turn) => !x.out && x.status !== 'failed';
	const order = {
		lineOrder: [
			...s.turns.filter((x) => x.place !== null).sort((a, b) => a.place! - b.place!),
			...s.turns.filter((x) => x.place === null && waiting(x)).sort((a, b) => a.round - b.round)
		].map((x) => x.id),
		turns: new Map(s.turns.map((x) => [x.id, x])),
		songs: new Map(s.songs.map((x) => [x.id, x])),
		now: s.now && left !== null ? { durationSec: s.now.durationSec, positionSec: s.now.durationSec - left } : null
	};
	order.lineOrder.forEach((id, i) => {
		const turn = order.turns.get(id)!;
		turn.etaMin ??= etaOf(order, i);
	});
}

/** party.js's `islands`, the duet G-28's prototype references sing; no moment's line has it, so no file carries it. */
const ISLANDS = {
	id: 'islands',
	title: 'Islands in the Stream',
	artist: 'Dolly Parton & Kenny Rogers',
	year: 1983,
	durationSec: 250,
	state: 'ready',
	duet: true,
	signColour: 'orange',
	tags: []
} as unknown as RoomSnapshot['songs'][number];

/** The invite's turn, as `/duet/islands?invite=t-priya` names it. */
const INVITE_TURN = 't-priya';

function addIslands(s: FixtureSnapshot): void {
	if (!s.songs.some((x) => x.id === ISLANDS.id)) s.songs.push({ ...ISLANDS });
}

/** G-28 `invite` (party.js `makeInvite`): Priya's Islands in the Stream goes in right after this phone's next turn
 *  (4th at Theo's), asking this phone to sing it with her, for 2 minutes. */
function addInvite(s: FixtureSnapshot, nowMs: number): void {
	const me = s.me?.singerId;
	if (!me || s.turns.some((x) => x.id === INVITE_TURN)) return;
	addIslands(s);
	const mine = s.turns.findIndex((x) => x.mine);
	const at = Math.min(s.turns.length, Math.max(mine + 1, 1));
	const place = (s.turns[at - 1]?.place ?? 0) + 1;
	for (const x of s.turns.slice(at)) if (x.place !== null) x.place += 1;
	s.turns.splice(at, 0, {
		id: INVITE_TURN,
		singer: { singerId: 'priya' },
		partner: null,
		duet: { state: 'invited', to: me, expiresAt: new Date(nowMs + 2 * 60_000).toISOString() },
		songId: ISLANDS.id,
		status: 'queued',
		place,
		etaMin: 12,
		mine: false,
		keyShift: 0,
		guideLevel: 0.35,
		guidePreset: null,
		ready: false,
		retries: 0,
		out: false,
		round: 1
	} satisfies Turn);
}

/** party.js's songs G-20's Mine seeds (`app.js` `#now/songs`), as `scripts/fixtures-from-party.mjs` writes a song. */
const MINE_SEED = [
	{ id: 'total-eclipse', title: 'Total Eclipse of the Heart', artist: 'Bonnie Tyler', year: 1983, durationSec: 335 },
	{ id: 'superstition', title: 'Superstition', artist: 'Stevie Wonder', year: 1972, durationSec: 266 },
	{ id: 'zombie', title: 'Zombie', artist: 'The Cranberries', year: 1994, durationSec: 306 }
] as const;
const MINE_SEED_LOOK = {
	'total-eclipse': { state: 'ready', signColour: 'pink', status: 'queued' },
	// The prototype adds it quietly, and it is ready 400 ms later (`addPick`), so its frame reads "In 2 rounds".
	superstition: { state: 'ready', signColour: 'lilac', status: 'queued' },
	zombie: { state: 'prep', signColour: 'pink', status: 'failed' }
} as const;

/** #5675's round-marker lines (`solo-5`, `rounds`): the design exploration's songs, each in line order as [singer, song]. */
const ROUND_SONGS: FixtureSong[] = [
	['toxic', 'Toxic', 'Britney Spears', 2003, 199, 'pink'],
	['zombie', 'Zombie', 'The Cranberries', 1994, 306, 'pink'],
	['hey-ya', 'Hey Ya!', 'OutKast', 2003, 235, 'lilac'],
	['wonderwall', 'Wonderwall', 'Oasis', 1995, 258, 'orange'],
	['rolling-deep', 'Rolling in the Deep', 'Adele', 2010, 228, 'lilac'],
	['africa', 'Africa', 'Toto', 1982, 295, 'orange']
].map(([id, title, artist, year, durationSec, signColour]) => ({
	id: id as string,
	title: title as string,
	artist: artist as string,
	year: year as number,
	durationSec: durationSec as number,
	state: 'ready',
	duet: false,
	hasGuide: true,
	signColour: signColour as FixtureSong['signColour']
}));
const ROUND_LINES = {
	'solo-5': [
		['sam', 'valerie'],
		['sam', 'toxic'],
		['sam', 'zombie'],
		['sam', 'hey-ya'],
		['sam', 'wonderwall']
	],
	rounds: [
		['jo', 'dancing-queen'],
		['priya', 'shallow'],
		['sam', 'valerie'],
		['jo', 'rolling-deep'],
		['sam', 'toxic'],
		['jo', 'africa']
	],
	// ENC-NGYOU-001 (AT-YOU-03): five singers three rounds deep, Sam's last song the 15th.
	'long-line': [
		['jo', 'dancing-queen'],
		['priya', 'shallow'],
		['alex', 'toxic'],
		['kai', 'zombie'],
		['sam', 'valerie'],
		['jo', 'rolling-deep'],
		['priya', 'africa'],
		['alex', 'wonderwall'],
		['kai', 'hey-ya'],
		['sam', 'toxic'],
		['jo', 'zombie'],
		['priya', 'hey-ya'],
		['alex', 'valerie'],
		['kai', 'africa'],
		['sam', 'rolling-deep']
	]
} as const;

/** The moment's waiting turns give way to `line`: each singer's first song has its place in line, the later ones none
 *  (D-25), and each its round; the minutes are filled as the moment's are. */
function roundsLine(s: FixtureSnapshot, line: readonly (readonly [string, string])[]): void {
	for (const [, id] of line) {
		const song = ROUND_SONGS.find((x) => x.id === id) ?? (id === MINE_FIRST.id ? MINE_FIRST : undefined);
		if (song && !s.songs.some((x) => x.id === id)) s.songs.push({ ...song });
	}
	const seen = new Map<string, number>();
	s.turns = line.map(([singerId, songId], i) => {
		const k = (seen.get(singerId) ?? 0) + 1;
		seen.set(singerId, k);
		return {
			id: `turn-${singerId}-${songId}`,
			singer: { singerId },
			partner: null,
			duet: null,
			songId,
			status: 'queued',
			place: k === 1 ? i + 1 : null,
			etaMin: null,
			mine: singerId === s.me?.singerId,
			keyShift: 0,
			guideLevel: 0.35,
			guidePreset: null,
			ready: false,
			retries: 0,
			out: false,
			round: Math.min(k, 5) as Turn['round']
		} satisfies Turn;
	});
	fillEta(s);
}

/** The phone's first pick when a moment has none (`app.js` `#now/songs` adds Valerie first), as theo.json has it. */
const MINE_FIRST = {
	id: 'valerie',
	title: 'Valerie',
	artist: 'Amy Winehouse',
	year: 2007,
	durationSec: 233,
	state: 'ready',
	duet: false,
	hasGuide: false,
	signColour: 'orange'
} as const satisfies FixtureSong;

/** Who adds a song right after the phone's first pick (`app.js` `addPick`: the moment's first `pool` guest, party.js):
 *  at `arrive`, Kai's Livin' on a Prayer, still being made, as theo.json has it; `doors` has nobody waiting. */
const NEXT_GUEST: Partial<Record<Moment, { singerId: string; song: FixtureSong }>> = {
	arrive: {
		singerId: 'kai',
		song: {
			id: 'livin-prayer',
			title: "Livin' on a Prayer",
			artist: 'Bon Jovi',
			year: 1986,
			durationSec: 249,
			state: 'prep',
			duet: false,
			hasGuide: false,
			signColour: 'orange'
		}
	}
};

/** G-20 `mine-seed`: after this phone's first pick, its three more in later rounds, which have no place (D-25), only
 *  their minutes; Zombie couldn't be got ready (party.js `FAILS`). With no pick yet (G-05 at `arrive`), Valerie goes
 *  in first, at the end of the line, as the prototype adds it, and the moment's next guest right after (`NEXT_GUEST`). */
function seedMine(s: FixtureSnapshot, at: Moment): void {
	const me = s.me?.singerId;
	if (!me) return;
	if (!s.turns.some((x) => x.mine)) {
		if (!s.songs.some((x) => x.id === MINE_FIRST.id)) s.songs.push({ ...MINE_FIRST });
		const place = Math.max(0, ...s.turns.map((x) => x.place ?? 0)) + 1;
		s.turns.push({
			id: `turn-${me}-${MINE_FIRST.id}`,
			singer: { singerId: me },
			partner: null,
			duet: null,
			songId: MINE_FIRST.id,
			status: 'queued',
			place,
			etaMin: null,
			mine: true,
			keyShift: 0,
			guideLevel: 0.35,
			guidePreset: null,
			ready: false,
			retries: 0,
			out: false,
			round: 1
		} satisfies Turn);
		const next = NEXT_GUEST[at];
		if (next) {
			if (!s.songs.some((x) => x.id === next.song.id)) s.songs.push({ ...next.song });
			s.turns.push({
				id: `turn-${next.singerId}-${next.song.id}`,
				singer: { singerId: next.singerId },
				partner: null,
				duet: null,
				songId: next.song.id,
				status: 'preparing',
				place: place + 1,
				etaMin: null,
				mine: false,
				keyShift: 0,
				guideLevel: 0.35,
				guidePreset: null,
				ready: false,
				retries: 0,
				out: false,
				round: 1
			} satisfies Turn);
		}
	}
	MINE_SEED.forEach((song, i) => {
		const look = MINE_SEED_LOOK[song.id];
		const row = {
			...song,
			state: look.state,
			duet: false,
			hasGuide: false,
			signColour: look.signColour
		} satisfies FixtureSong;
		if (!s.songs.some((x) => x.id === song.id)) s.songs.push(row);
		s.turns.push({
			id: `turn-${me}-${song.id}`,
			singer: { singerId: me },
			partner: null,
			duet: null,
			songId: song.id,
			status: look.status,
			place: null,
			etaMin: null,
			mine: true,
			keyShift: 0,
			guideLevel: 0.35,
			guidePreset: null,
			ready: false,
			retries: 0,
			out: false,
			round: (i + 2) as Turn['round']
		} satisfies Turn);
	});
	fillEta(s);
}

/** How many people cheered Valerie by its end: party.js `finale.now.cheers`. */
const FINALE_LAST_SONG_CHEERS = 7;

/** The fixture's songs carry party.js's sign colour, which the wire Song does not have yet (D-36). */
export type FixtureSong = RoomSnapshot['songs'][number] & { signColour: RecapSong['signColour'] };

/** party.js `recap('finale', now)`: the song on stage as sung, added to the moment's songs before the one `recapOf()`. */
function lastSong(songs: FixtureSong[], now: NonNullable<FixtureSnapshot['now']>): SungEntry {
	const s = songs.find((x) => x.id === now.songId)!;
	return {
		turnId: now.turnId,
		songId: now.songId,
		song: { id: s.id, title: s.title, artist: s.artist, signColour: s.signColour },
		singer: now.singer,
		partner: now.partner,
		cheers: FINALE_LAST_SONG_CHEERS
	};
}

/** C-10 People's room, as the prototype draws it at every moment: its own Room settings data (`crFresh().ppl`, app.js
 *  1409-1410), not party.js, which knows no join times or song counts. Ruth's phone has been quiet 12 min (#2839). */
const C10_PEOPLE: Record<string, { joined: string; sung: number; awayMin?: number }> = {
	alex: { joined: '20:41', sung: 3 },
	sam: { joined: '22:02', sung: 0 },
	theo: { joined: '20:55', sung: 2 },
	jo: { joined: '21:02', sung: 1 },
	priya: { joined: '21:10', sung: 2 },
	mina: { joined: '21:31', sung: 0 },
	kai: { joined: '21:48', sung: 1 },
	ruth: { joined: '20:58', sung: 1, awayMin: 12 }
};

/** At Packed, Ruth has a turn in the line, which party.js draws as here everywhere else, so she stays here; the
 *  prototype's C-10 doesn't list Packed's newcomers, so they join after its eight and list below them. */
function peopleAsC10(s: FixtureSnapshot, nowMs: number, away: boolean): void {
	// Packed's newcomers, a minute apart from 21:50.
	let late = Date.parse('2026-12-05T21:50:00.000Z');
	for (const p of s.people) {
		const c = C10_PEOPLE[p.singerId];
		if (!c) {
			p.joinedAt = new Date(late).toISOString();
			late += 60_000;
			continue;
		}
		p.joinedAt = `2026-12-05T${c.joined}:00.000Z`;
		p.sungTonight = c.sung;
		// Half a minute more, so the whole minutes a screen floors to still read `awayMin` after the load.
		if (away && c.awayMin)
			Object.assign(p, { away: true, awaySince: new Date(nowMs - c.awayMin * 60_000 - 30_000).toISOString() });
	}
}

/** The states that are only a fact on the served room (fixture-join.ts, fixture-lists.ts and the routes read them),
 *  in the order they apply: a state's fact sits beside its name, so a new one can't be listed without it. */
const ROOM_FACTS = {
	'join-full': { joinFull: true },
	'join-ended': { joinEnded: true },
	'no-nights': { noNights: true },
	'playlist-empty': { newList: true },
	'ideas-error': { shelvesFail: true },
	'first-time': { noLists: true },
	'report-fail': { reportFails: true },
	'surprise-empty': { surpriseEmpty: true },
	'online-pending': { holdOnline: true },
	'crates-empty': { noCrates: true },
	'crate-thin-featured': { duets: 'thin-featured' },
	'crate-no-songs': { duets: 'no-songs' }
} satisfies Partial<Record<keyof typeof STATES, Partial<FixtureRoom>>>;

export function buildFixture(req: FixtureRequest, nowMs: number): FixtureRoom {
	// T-12/private: Priya chose not to be named, so the finale counts her and names nobody in her songs.
	const read = (m: Moment) =>
		readMoment(m, req.states.includes('T-12/private') ? new Set(['priya']) : undefined, req.states.includes('joined'));
	let at = req.at;
	let snapshot = read(at);
	// T-04/duet (tv.js `show`): a moment on a solo, but no crowd, is the duet moment's night (`useMoment('duet')`).
	// T-05/duet the same way: the duet on stage is still being made.
	const duetStage = req.states.includes('T-04/duet') || req.states.includes('T-05/duet');
	if (duetStage && !snapshot.now?.partner && !CROWD.test(at)) snapshot = read((at = 'duet'));
	const sung = readSung(at);
	const room: FixtureRoom = {
		at,
		sungTonight: sung.map((s) => s.songId),
		snapshot,
		reactionsPerSec: 0,
		offline: false,
		holdLoads: false,
		tv: {}
	};
	const s = room.snapshot;
	// The prototype with no `?at=` is `arrive` with Sam joined (its C-10 and C-11 too, Ruth away).
	const joinedArrive = at === 'arrive' && !!s.me;
	if (at === 'theo' || at === 'packed' || joinedArrive) peopleAsC10(s, nowMs, at !== 'packed');
	const tvPaused = req.states.some((n) => n === 'T-04/paused' || n === 'T-06/paused');
	// A TV paused frame at a moment with nobody on stage (`late`) borrows Theo's song, as tv.js does.
	if (tvPaused && !s.now) borrowTheosSong(s, nowMs);
	// T-04: the song on stage plays on from now on the TV.
	if (s.now) room.tv.loadedAt = nowMs;
	// #3028: a night under way has done its checks (sound heard, phones joining, songs made), as the prototype's moments
	// have; the files carry none. A first-run state sets its own after this. With `maker=off` Making new songs is the
	// one not ready, as the server builds it with no maker (C-01 "No host, 1 box problem").
	if (s.room.started !== false && !(s.room.checks as unknown[]).length)
		s.room.checks = roomChecks(nowMs, true, !req.overrides.maker);
	for (const name of req.states) applyState(s, STATES[name], nowMs, at);
	for (const name of req.states) applyTvState(room, STATES[name], nowMs, at, sung.at(-1));
	// The TV's paused frames name tv.js's band actor; the phone's `paused` keeps app.js's (the host, else Alex).
	if (tvPaused && s.now?.state === 'paused') s.now.pausedBy = bandActor(s) ?? s.now.pausedBy;
	// G-24: the singer's phone reads the words the door serves the TV (`fixtureLyricDoc`), unless the song has none. A
	// doc other than the plain one is named (#6251): the drawer reads a turn's doc again only when its URL changes.
	const v = fixtureLyricVersion(room.lineTimed, room.breaks);
	if (s.now && room.tv.lyrics !== false) s.now.lyricsUrl = tvLyricsUrl(s.now.turnId, v === 1 ? undefined : v);
	// NEW-02: the song on stage has the prototype's measured range (G#3–C5, wide.md §5); the files carry none.
	// Your song's (ENC-NGNOW-005) is Sam's Valerie, at the prototype's C#3–F#4 (yoursong-now).
	const onStage = s.now && s.songs.find((x) => x.id === s.now!.songId);
	const valerie = s.songs.find((x) => x.id === 'valerie');
	if (!req.states.includes('NEW-02/norange')) {
		if (valerie) valerie.range = { lowMidi: 47, highMidi: 69, p05Midi: 49, p95Midi: 66 };
		if (onStage) onStage.range = { lowMidi: 53, highMidi: 74, p05Midi: 56, p95Midi: 72 };
	}
	// Not a change to the room: party data is always there after the snapshot (S-04 §7), only HTTP lists wait.
	if (req.states.some((n) => STATES[n] === 'loading')) room.holdLoads = true;
	if (req.states.some((n) => STATES[n].startsWith('after-song'))) room.afterSong = true;
	for (const [name, facts] of Object.entries(ROOM_FACTS))
		if (req.states.includes(name as keyof typeof STATES)) Object.assign(room, facts);
	const o = req.overrides;
	if (o.phase) s.room.phase = o.phase;
	if (o.people) setPeople(s, Number(o.people));
	if (o.names) setNames(s, NAME_SETS[o.names]);
	if (o.line) setLine(s, Number(o.line));
	// A state's locks and invite stay with whoever `host=` names (C-23: `?state=lock-all&host=me`).
	const kept = s.room.host && { locks: s.room.host.locks, all: s.room.host.all, invite: s.room.host.invite };
	// C-22 "taken": the prototype's Alex holds its preset locks (app.js `PRESET.some`).
	const preset = o.host === 'alex' && req.states.includes('take-host') ? ALEX_PRESET : undefined;
	if (o.host)
		setHost(s, o.host === 'none' ? null : o.host === 'me' ? (s.me?.singerId ?? null) : 'alex', nowMs, kept ?? preset);
	if (o.maker) holdMaker(s);
	// The server's own form for a box warning: the check's id under its key (checks/build.ts `boxWarnings`).
	if (o.storage) addWarning(s, { id: 'space', key: 'storage' });
	if (o.offline) room.offline = true;
	if (o.savefail) room.saveFails = true;
	// D-47: what this screen is (T-13 board, T-14 words), whatever the room's scene.
	if (o.role) room.tv.role = o.role;
	// D-48 (AR-49): the extras this fixture's TV renders; a fixture build on loopback only, never the box's switches.
	if (o.extras) room.tv.extras = extrasOverride(o.extras) ?? undefined;
	// D-44: Behind the lyrics for this fixture room, the TV's and the phones' (the room's own settings, D-32).
	if (o.behind) s.room.settings = { ...(s.room.settings ?? toRoomSettings(DEFAULT_ROOM_SETTINGS)), tvBehind: o.behind };
	// D-44: Up next all song, when a spec asks (DL-BLD-176: the states themselves keep the default).
	if (o.next) {
		const set = (s.room.settings ?? toRoomSettings(DEFAULT_ROOM_SETTINGS)) as RoomSettings;
		s.room.settings = { ...set, tvOnScreen: { ...set.tvOnScreen, next: o.next } };
	}
	if (o.reading || o.english)
		s.room.settings = {
			...(s.room.settings ?? toRoomSettings(DEFAULT_ROOM_SETTINGS)),
			...(o.reading && { lyricsRomanization: false }),
			...(o.english && { lyricsTranslation: true })
		};
	// T-15: this screen shut out; taken out by the host, else Sam (party.js `T-15`); or one over the prototype's cap of
	// 3 screens, whatever the box's `ENCORE_MAX_SCREENS` (T-15 §3: the prototype's "3" is its story data).
	if (o.screen) {
		const by = s.room.host?.by.singerId ?? (s.people.some((p) => p.singerId === 'sam') ? 'sam' : s.people[0]?.singerId);
		room.tv.shutOut = {
			status: o.screen,
			...(o.screen === 'removed' && by && { removedBy: { singerId: by } }),
			...(o.screen === 'too-many' && { limit: FIXTURE_SCREEN_CAP })
		};
	}
	if (o.reactions) {
		room.reactionsPerSec = Number(o.reactions);
		s.cheers.recent = reactionBursts(s, room.reactionsPerSec, nowMs).slice(-8);
	}
	if (req.states.some((n) => STATES[n] === 'removed')) room.removed = removedBy(s);
	const ended = s.room.ended as EndedState | undefined;
	// T-12's `card=k`: the night ended k − 1 cards and half a second ago, so the reel shows card k (TV_TIMINGS).
	if (o.card && ended) {
		const at = nowMs - (Number(o.card) - 1) * TV_TIMINGS.reelCardMs - 500;
		Object.assign(ended, { at: new Date(at).toISOString(), undoUntil: new Date(at + 60_000).toISOString() });
	}
	if (ended) room.ended = endedPage(s, ended);
	return room;
}

/** S-07: the fixture's ended night as `GET /api/room/ended` reads it for this phone (D-39 `EndedView`). */
function endedPage(s: FixtureSnapshot, ended: EndedState): EndedPage {
	const first = (id: string | undefined) => s.people.find((p) => p.singerId === id)?.firstName ?? '';
	return {
		ended: {
			nightId: 'fixture',
			...ended,
			byMe: ended.by.singerId === s.me?.singerId,
			byFirstName: first(ended.by.singerId),
			recap: s.recap,
			tonight: s.me?.tonight ?? [],
			kept: s.me?.kept ?? false
		},
		meName: first(s.me?.singerId) || null
	};
}

/** H-03 §2 (`app.js` `#control/first`): the party not started, the checks as the server builds them from facts where
 *  Phones can join (no address phones reach) and Making new songs (no karaoke maker) are ready or not. */
function firstRun(s: FixtureSnapshot, nowMs: number, joinReady: boolean, makeReady: boolean): void {
	// Before the party (`enterPreParty`): nothing on stage, only your own songs waiting, only you here.
	const me = s.me?.singerId;
	s.room.started = false;
	s.now = null;
	s.turns = s.turns.filter((turn) => turn.singer.singerId === me);
	for (const p of s.people) p.here = p.singerId === me;
	s.room.checks = roomChecks(nowMs, joinReady, makeReady);
}

/** The room's checks as the server builds them from its facts: the TV connected, sound heard, and Phones can join
 *  and Making new songs ready or not. */
function roomChecks(nowMs: number, joinReady: boolean, makeReady: boolean): ReturnType<typeof forGuest> {
	const maker = { capabilities: ['fetch:ytdlp'], notes: [] };
	const checks = buildChecks(
		{
			now: nowMs,
			tvName: 'Living room TV',
			tvAudio: 'ok',
			sound: 'heard',
			joinAddress: joinReady ? 'encore.local' : null,
			joinHttps: true,
			workers: makeReady ? [maker] : [],
			canMake: makeReady,
			typicalMinutes: 2,
			recheckAt: null,
			space: { freeBytes: 41e9, songs: 400 },
			lastPlayed: { title: 'Valerie' },
			adminName: 'Ruth'
		},
		new Map()
	);
	return forGuest(checks);
}

/** S-08 §2: the prototype's remover is the host, else Alex. */
function removedBy(s: FixtureSnapshot): { name: string; code: string } {
	const by = s.room.host?.by.singerId ?? 'alex';
	return { name: s.people.find((p) => p.singerId === by)?.firstName ?? 'Alex', code: String(s.room.code) };
}

/** #5337-#5339: the lead's duet state, then seen from the partner's phone (Priya leads, this phone joined). */
const AS_MATE = {
	'deck-duet-mate': 'deck-duet',
	'waiting-duet-mate': 'waiting-duet',
	'partner-missing-mate': 'partner-missing'
} as const;
function swapLead(s: FixtureSnapshot): void {
	const me = s.me?.singerId;
	if (s.now?.partner && s.now.singer.singerId === me)
		s.now = { ...s.now, singer: s.now.partner, partner: s.now.singer };
	for (const x of s.turns)
		if (x.mine && x.partner && x.singer.singerId === me) Object.assign(x, { singer: x.partner, partner: x.singer });
}

function applyState(s: FixtureSnapshot, name: (typeof STATES)[keyof typeof STATES], nowMs: number, at: Moment): void {
	if (name in AS_MATE) {
		applyState(s, AS_MATE[name as keyof typeof AS_MATE], nowMs, at);
		return swapLead(s);
	}
	if (name === 'singing-duet-mate' || name === 'singing-duet-mate-locked') {
		myTurnOnStage(s, nowMs, 'priya', true);
		if (name === 'singing-duet-mate-locked') setHost(s, 'alex', nowMs, { locks: ['playback'], all: false });
		return swapLead(s);
	}
	if (name === 'first') firstRun(s, nowMs, false, false);
	if (name === 'first-soft') firstRun(s, nowMs, true, false);
	if (name === 'first-ready') firstRun(s, nowMs, true, true);
	if (name === 'paused' && s.now) Object.assign(s.now, { state: 'paused', pausedBy: { singerId: 'alex' } });
	if (name === 'idle') {
		s.now = null;
		s.turns = [];
	}
	if (name === 'lock-all') setHost(s, 'alex', nowMs, { locks: [...ROOM_CONTROLS], all: true });
	if ((name === 'locked-skip' || name === 'host-quiet') && !s.room.host) setHost(s, 'alex', nowMs, ALEX_PRESET);
	if (name === 'host-quiet' && s.room.host) {
		// The prototype's `startQuiet` counts the room's grace from its 5 min default (party.js `set.grace`).
		s.room.host.away = {
			since: new Date(nowMs - 60_000).toISOString(),
			opensAt: new Date(nowMs + 5 * 60_000).toISOString()
		};
	}
	if (name === 'ended' || name === 'ended-kept' || name === 'ended-by-me') {
		const by = name === 'ended-by-me' && s.me ? s.me.singerId : (s.room.host?.by.singerId ?? 'alex');
		s.room.ended = {
			at: new Date(nowMs).toISOString(),
			undoUntil: new Date(nowMs + 60_000).toISOString(),
			by: { singerId: by }
		};
		if (name === 'ended-kept' && s.me) s.me.kept = true;
	}
	if ((name === 'kept' || name === 'confirm-logout' || name === 'confirm-delhist') && s.me) s.me.kept = true;
	// G-31's has login: kept, with the password G-32 saved under this phone's name (the prototype's `set.login`).
	if (name === 'login' && s.me) Object.assign(s.me, { kept: true, hasLogin: true, username: s.me.name });
	if (name === 'me-admin' && s.me) s.me.isAdmin = true;
	if (name === 'youre-up') myTurnOnStage(s, nowMs, null);
	if (name === 'youre-up-guide') {
		myTurnOnStage(s, nowMs, null);
		if (s.now) s.now.guideLevel = 1;
	}
	if (name === 'youre-up-duet') myTurnOnStage(s, nowMs, 'priya');
	// G-24-AT-17 (DL-OWN-22): the song already plays its 8 s lead-in, 1 s in.
	// G-24-AT-20 (d) (#5676): a 24 s lead-in, long enough for Skip intro.
	if (name === 'youre-up-leadin' || name === 'youre-up-leadin-long') {
		myTurnOnStage(s, nowMs, null, true);
		if (s.now)
			Object.assign(s.now, {
				startedAt: new Date(nowMs - 1000).toISOString(),
				positionSec: 1,
				firstLineSec: name === 'youre-up-leadin' ? LEAD_IN_FIXTURE_SEC : 24
			});
	}
	if (name === 'singing') myTurnOnStage(s, nowMs, null, true);
	if (name === 'failed' || name === 'failed-has-next' || name === 'failed-yielded' || name === 'failed-retried')
		mySongFailed(s, name, nowMs);
	if (name === 'after-song' || name === 'after-song-none') mySongDone(s, name === 'after-song');
	const mine = s.turns.filter((x) => x.mine && x.singer.singerId === s.me?.singerId);
	if ((name === 'waiting-duet' || name === 'deck-duet') && mine[0])
		Object.assign(mine[0], { partner: { singerId: 'priya' }, duet: { state: 'joined' } });
	if (name === 'deck-ready' && mine[0]) mine[0].ready = true;
	// ENC-NGW-004 (AT-W-11): my next turn's song is still being made.
	if (name === 'deck-prep' && mine[0]) mine[0].status = 'preparing';
	// NG-037 (#6237, #5906): my next turn starts after the song on stage, 25 s from its end (inside UP_AFTER_SEC, with
	// time for a spec to look before it ends).
	if (name === 'up-after' && mine[0] && s.now && s.me) {
		s.me.upAfter = { turnId: mine[0].id, afterTurnId: s.now.turnId };
		Object.assign(s.now, { positionSec: s.now.durationSec - 25, positionAt: new Date(nowMs).toISOString() });
	}
	if (name === 'deck-key-ready' && mine[0]) Object.assign(mine[0], { keyShift: 2, madeKey: 2 });
	if (name === 'deck-no-guide') {
		// My song on stage (after `youre-up`, #5826), else my next one.
		const id = s.now && s.now.singer.singerId === s.me?.singerId ? s.now.songId : mine[0]?.songId;
		const song = s.songs.find((x) => x.id === id);
		if (song) song.hasGuide = false;
	}
	if (name === 'key-two') {
		if (s.now && s.now.singer.singerId === s.me?.singerId) s.now.keyShift = 2;
		else if (mine[0]) mine[0].keyShift = 2;
	}
	if (name === 'key-off' || name === 'key-made') {
		s.tv.canKey = false;
		s.tv.keyChange = name === 'key-made' ? 'made' : 'off';
		if (s.now) s.now.canKey = false;
	}
	if (name === 'key-unmade') {
		if (s.now && s.now.singer.singerId === s.me?.singerId) s.now.keyUnmade = true;
		else if (mine[0]) mine[0].keyUnmade = true;
	}
	// app.js `#next/open`: the open duet is Islands in the Stream, which nobody has claimed yet.
	if (name === 'deck-open' && mine[0]) {
		addIslands(s);
		Object.assign(mine[0], { songId: ISLANDS.id, partner: null, duet: { state: 'open' } });
	}
	if (name === 'out-of-line') for (const x of mine) Object.assign(x, { out: true, place: null, etaMin: null });
	if (name === 'invite') addInvite(s, nowMs);
	if (name === 'last-call') s.room.lastCall = true;
	// C-10 §5 Only you (party.js `#people/empty`: here is just me, nobody away): a real empty room, so nobody is on
	// stage and only my turns wait; the Now bar reads Nobody's singing (DL-BLD-156, #5413).
	if (name === 'people-empty') {
		const me = s.me?.singerId;
		s.people = s.people.filter((p) => p.singerId === me);
		s.now = null;
		s.turns = s.turns.filter((x) => x.singer.singerId === me);
	}
	if (name === 'mine-seed') seedMine(s, at);
	if (name === 'out-some') {
		seedMine(s, at);
		const later = s.turns.filter((x) => x.mine && x.singer.singerId === s.me?.singerId).slice(2);
		for (const x of later) Object.assign(x, { out: true, place: null, etaMin: null });
	}
	if (name === 'solo-5' || name === 'rounds' || name === 'long-line') roundsLine(s, ROUND_LINES[name]);
	if (name === 'before-fail') for (const t of s.turns) if (t.status === 'picking') t.status = 'preparing';
	if (name === 'partner-missing') {
		myTurnOnStage(s, nowMs, 'priya');
		const p = s.people.find((x) => x.singerId === 'priya');
		if (p) Object.assign(p, { away: true, awaySince: new Date(nowMs - 60_000).toISOString() });
	}
	if (name === 'handover-pending') {
		const h = s.room.host;
		const invite = {
			id: 'fx-invite',
			to: { singerId: 'priya' },
			expiresAt: new Date(nowMs + 2 * 60_000).toISOString()
		};
		setHost(s, h?.by.singerId ?? 'alex', nowMs, { locks: h?.locks ?? [], all: h?.all ?? false, invite });
	}
	if (name === 'phaseask' && s.me) {
		const to: Phase = s.room.phase === 'peak' ? 'late' : 'peak';
		const pending = {
			to,
			askedAt: new Date(nowMs).toISOString(),
			switchesAt: new Date(nowMs + 60_000).toISOString()
		};
		s.room.phasePending = pending;
		s.me.phasePrompt = { ...pending, askedOf: { singerId: s.me.singerId } };
	}
	if ((name === 'become-host' || name === 'become-host-expired') && s.me) {
		const from = s.room.host?.by.singerId ?? 'alex';
		if (!s.room.host) setHost(s, from, nowMs, ALEX_PRESET);
		const left = name === 'become-host' ? 2 * 60_000 : -1_000;
		s.me.hostInvite = {
			id: 'fx-become-host',
			from: { singerId: from },
			expiresAt: new Date(nowMs + left).toISOString()
		};
	}
}

/** G-24: the phone's first turn in the line takes the stage in its intro (or `singing`, a minute in), the song before
 *  it gone; with `partner`, a joined duet. A moment with no turn of the phone's is left as it is. */
function myTurnOnStage(s: FixtureSnapshot, nowMs: number, partner: string | null, singing = false): void {
	const me = s.me?.singerId;
	const t = s.turns.find((x) => x.mine && x.singer.singerId === me);
	if (!t) return;
	const song = s.songs.find((x) => x.id === t.songId);
	// G-26: the song has its guide voice, as every prototype song does (its sheet offers Off, Low and Full).
	if (song) song.hasGuide = true;
	const at = new Date(nowMs).toISOString();
	s.now = {
		turnId: t.id,
		singer: t.singer,
		partner: partner ? { singerId: partner } : null,
		songId: t.songId,
		state: singing ? 'playing' : 'intro',
		startedAt: singing ? new Date(nowMs - 60_000).toISOString() : null,
		positionSec: singing ? 60 : 0,
		positionAt: at,
		durationSec: song?.durationSec ?? 0,
		keyShift: t.keyShift,
		guideLevel: t.guideLevel,
		lyricsUrl: null,
		canKey: true
	};
	s.turns = s.turns.filter((x) => x.id !== t.id);
}

/** G-25: the phone's first turn failed. On stage (`now.state: 'failed'`), with `-has-next` another turn of its with a
 *  ready song (Jolene) at the end of the line; `-yielded`, the turn waits first in the line as `picking` (D-11), and
 *  `-retried` so with its one retry spent (G-25-AT-11). */
function mySongFailed(
	s: FixtureSnapshot,
	name: 'failed' | 'failed-has-next' | 'failed-yielded' | 'failed-retried',
	nowMs: number
): void {
	const me = s.me?.singerId;
	const t = s.turns.find((x) => x.mine && x.singer.singerId === me);
	if (!me || !t) return;
	if (name === 'failed-yielded' || name === 'failed-retried') {
		t.status = 'picking';
		if (name === 'failed-retried') t.retries = 1;
		s.turns = [t, ...s.turns.filter((x) => x !== t)];
		return;
	}
	myTurnOnStage(s, nowMs, null);
	if (s.now) s.now.state = 'failed';
	// It never played, so nobody has cheered it (the card says "No cheers yet").
	s.cheers = { people: 0, cheering: [], recent: [] };
	if (name === 'failed-has-next')
		s.turns.push({ ...t, id: 'turn-sam-jolene', songId: 'jolene', place: s.turns.length + 1, status: 'queued' });
}

/** G-24 after-song: the phone's song on stage (else its first turn in the line) is sung and gone, newest in its
 *  `tonight` (D-17). Cheered: the people here who aren't singing, at most party.js's 7, the two newest named; else none. */
function mySongDone(s: FixtureSnapshot, cheered: boolean): void {
	const me = s.me;
	if (!me) return;
	const onStage = s.now?.singer.singerId === me.singerId;
	const turn = onStage ? null : s.turns.find((x) => x.mine && x.singer.singerId === me.singerId);
	const songId = onStage ? s.now?.songId : turn?.songId;
	const song = (s.songs as FixtureSong[]).find((x) => x.id === songId);
	if (!song || (!onStage && !turn)) return;
	if (onStage) s.now = null;
	else s.turns = s.turns.filter((x) => x !== turn);
	const crowd = s.people.filter((p) => p.here && p.singerId !== me.singerId);
	const people = cheered ? Math.min(FINALE_LAST_SONG_CHEERS, crowd.length) : 0;
	s.cheers = { people, cheering: crowd.slice(0, Math.min(2, people)).map((p) => p.firstName), recent: [] };
	// `tonight` is newest first (D-17), as the server sends it: /turn's cold after-song reads `tonight[0]`.
	me.tonight = [
		{
			songId: song.id,
			song: { id: song.id, title: song.title, artist: song.artist, signColour: song.signColour },
			cheers: people
		},
		...me.tonight.filter((e) => e.songId !== song.id)
	];
}

/** A phone with a turn queued or on stage (AR-31's `hasTurn`), as this fixture room has it. */
export const fixtureMeHasTurn = (s: FixtureSnapshot): boolean => {
	const me = s.me?.singerId;
	if (!me) return false;
	const onStage = s.now && (s.now.singer.singerId === me || s.now.partner?.singerId === me);
	return !!onStage || s.turns.some((x) => x.mine);
};

/** T-15's Too many: the prototype's screen cap (tv.js), which the fixture's shut-out screen is one over. */
const FIXTURE_SCREEN_CAP = 3;
