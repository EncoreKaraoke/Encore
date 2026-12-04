// Builds a fixture room (D-32): a party.js moment from tests/fixtures/party, then each `?state=` name and override
// in order (01 §7.1). Pure apart from reading the fixture file; the route in fixture-route.ts holds the result.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
	canRoom,
	ROOM_CONTROLS,
	type HostState,
	type MeView,
	type Person,
	type ReactionBurst,
	type RecapSong,
	type RecapTotals,
	type RoomSnapshot,
	type Turn
} from '$lib/contract';
import { recapOf, type SungEntry } from '$lib/party/derive';
import {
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
	snapshot: FixtureSnapshot;
	/** Cheer bursts per second the server generates for the run (TVS-40 `reactions=`). */
	reactionsPerSec: number;
	offline: boolean;
	/** `?state=loading` (S-04): a page's streamed `load` never settles while this room is served.
	 *  shortcut: no page streams its lists yet; the first one (G-05 Discover) reads this. */
	holdLoads: boolean;
	/** `?state=removed` (S-08): who took this phone out of the room, and the room's code. */
	removed?: { name: string; code: string };
	/** What the TV is told beyond the room (T-01's `waiting` and `expired`), #2587. */
	tv: FixtureTvFacts;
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

export function readMoment(at: Moment): FixtureSnapshot {
	const file = JSON.parse(readFileSync(join(process.cwd(), FIXTURE_DIR, `${at}.json`), 'utf8')) as {
		snapshot: FixtureSnapshot;
		sung: SungEntry[];
	};
	const snapshot = file.snapshot;
	// The join screens at `arrive` (G-01 to G-04) are seen before joining, so nobody is "me" yet.
	if (at === 'arrive') snapshot.me = null;
	// T-11, T-12, G-24 and S-07 read the night's end totals, after Valerie (01 §7.1; the fixture holds the 9 so far).
	if (at === 'finale' && snapshot.now) {
		const here = snapshot.people.filter((p) => p.here).length;
		snapshot.recap = withLastSong(file.sung, snapshot.songs as FixtureSong[], here, snapshot.now);
	}
	return snapshot;
}

/** How many people cheered Valerie by its end: party.js `finale.now.cheers`. */
const FINALE_LAST_SONG_CHEERS = 7;

/** The fixture's songs carry party.js's sign colour, which the wire Song does not have yet (D-36). */
type FixtureSong = RoomSnapshot['songs'][number] & { signColour: RecapSong['signColour'] };

/** party.js `recap('finale', now)`: the moment's recap with the song on stage added, by the one `recapOf()`. */
function withLastSong(
	sung: SungEntry[],
	songs: FixtureSong[],
	here: number,
	now: NonNullable<FixtureSnapshot['now']>
): RecapTotals {
	const s = songs.find((x) => x.id === now.songId)!;
	const last: SungEntry = {
		turnId: now.turnId,
		songId: now.songId,
		song: { id: s.id, title: s.title, artist: s.artist, signColour: s.signColour },
		singer: now.singer,
		partner: now.partner,
		cheers: FINALE_LAST_SONG_CHEERS
	};
	// party.js: Sam and Ruth are new this time.
	return recapOf([...sung, last], here, (ids) => ['sam', 'ruth'].filter((x) => ids.includes(x)));
}

export function buildFixture(req: FixtureRequest, nowMs: number): FixtureRoom {
	const room: FixtureRoom = {
		snapshot: readMoment(req.at),
		reactionsPerSec: 0,
		offline: false,
		holdLoads: false,
		tv: {}
	};
	const s = room.snapshot;
	for (const name of req.states) applyState(s, STATES[name], nowMs);
	for (const name of req.states) applyTvState(room, STATES[name], nowMs);
	// Not a change to the room: party data is always there after the snapshot (S-04 §7), only HTTP lists wait.
	if (req.states.some((n) => STATES[n] === 'loading')) room.holdLoads = true;
	const o = req.overrides;
	if (o.phase) s.room.phase = o.phase;
	if (o.people) setPeople(s, Number(o.people));
	if (o.names) setNames(s, NAME_SETS[o.names]);
	if (o.line) setLine(s, Number(o.line));
	// A state's locks and invite stay with whoever `host=` names (C-23: `?state=lock-all&host=me`).
	const kept = s.room.host && { locks: s.room.host.locks, all: s.room.host.all, invite: s.room.host.invite };
	if (o.host)
		setHost(
			s,
			o.host === 'none' ? null : o.host === 'me' ? (s.me?.singerId ?? null) : 'alex',
			nowMs,
			kept ?? undefined
		);
	if (o.maker) holdMaker(s);
	// The server's own form for a box warning: the check's id under its key (checks/build.ts `boxWarnings`).
	if (o.storage) addWarning(s, { id: 'space', key: 'storage' });
	if (o.offline) room.offline = true;
	if (o.reactions) {
		room.reactionsPerSec = Number(o.reactions);
		s.cheers.recent = reactionBursts(s, room.reactionsPerSec, nowMs).slice(-8);
	}
	if (req.states.some((n) => STATES[n] === 'removed')) room.removed = removedBy(s);
	return room;
}

/** S-08 §2: the prototype's remover is the host, else Alex. */
function removedBy(s: FixtureSnapshot): { name: string; code: string } {
	const by = s.room.host?.by.singerId ?? 'alex';
	return { name: s.people.find((p) => p.singerId === by)?.firstName ?? 'Alex', code: String(s.room.code) };
}

function applyState(s: FixtureSnapshot, name: (typeof STATES)[keyof typeof STATES], nowMs: number): void {
	if (name === 'paused' && s.now) Object.assign(s.now, { state: 'paused', pausedBy: { singerId: 'alex' } });
	if (name === 'idle') {
		s.now = null;
		s.turns = [];
	}
	if (name === 'lock-all') setHost(s, 'alex', nowMs, { locks: [...ROOM_CONTROLS], all: true });
	if (name === 'handover-pending') {
		const h = s.room.host;
		const invite = {
			id: 'fx-invite',
			to: { singerId: 'priya' },
			expiresAt: new Date(nowMs + 2 * 60_000).toISOString()
		};
		setHost(s, h?.by.singerId ?? 'alex', nowMs, { locks: h?.locks ?? [], all: h?.all ?? false, invite });
	}
}

/** T-01's code after a rotation (D-19), in the room code's form. */
export const ROTATED_CODE = 'FERN17';

/** The TV screens' states (T-01 #2587, T-05), each the room or the TV facts that make it. */
function applyTvState(room: FixtureRoom, name: (typeof STATES)[keyof typeof STATES], nowMs: number): void {
	const s = room.snapshot;
	if (name === 'T-01') {
		s.room.started = false;
		s.now = null;
	}
	if (name === 'T-01/joined') addNewcomer(s, nowMs);
	if (name === 'T-01/waiting') room.tv.boxReady = false;
	if (name === 'T-01/expired') {
		room.tv.previousCode = String(s.room.code);
		s.room.code = ROTATED_CODE;
	}
	if (name === 'T-01/full') {
		setPeople(s, Number(s.room.cap));
		for (const p of s.people) p.here = true;
	}
	if ((name === 'T-05' || name === 'T-05/error') && s.now) {
		// The song on stage is still being made: found, its vocals coming out (or failed), its lyrics next.
		const id = s.now.songId;
		s.songs = s.songs.map((x) => (x.id === id ? { ...x, state: 'prep' } : x));
		room.tv.making = {
			steps:
				name === 'T-05'
					? [
							{ job: 'fetch', name: 'Found the song', state: 'done' },
							{ job: 'stems', name: 'Taking out the vocals', state: 'working' },
							{ job: 'align', name: 'Timing the lyrics', state: 'next' }
						]
					: [
							{ job: 'fetch', name: 'Found the song', state: 'done' },
							{ job: 'stems', name: 'Taking out the vocals', state: 'failed' }
						],
			usuallyMin: 2
		};
	}
}

/** `T-01/joined`: Theo (else a guest) comes in now, after everyone else (the moments are dated on the party's night,
 *  which can be later than the clock), so they are the newest here. */
function addNewcomer(s: FixtureSnapshot, nowMs: number): void {
	const theo = !s.people.some((p) => p.singerId === 'theo');
	const n = s.people.length + 1;
	const last = Math.max(0, ...s.people.map((p) => Date.parse(p.joinedAt)));
	s.people.push({
		singerId: theo ? 'theo' : `stress-${n}`,
		name: theo ? 'Theo' : `Guest ${n}`,
		firstName: theo ? 'Theo' : `Guest ${n}`,
		slot: theo ? 3 : ((((n - 1) % 10) + 1) as Person['slot']),
		here: true,
		away: false,
		isHost: false,
		joinedAt: new Date(Math.max(nowMs, last + 60_000)).toISOString(),
		sungTonight: 0
	});
}

/** TVS-40 `names=`: the stress names, given to the people in order. */
export const LONG63 = 'Maximilianaroseannabellegwendolynchristabelseraphinaoctaviaxxxx';
const cp = (...points: number[]) => String.fromCodePoint(...points);
const EMOJI = [`${cp(0x1f3a4)}Mia`, `Zo${cp(0xeb)} ${cp(0x1f3b6)}`, cp(0x1f469, 0x200d, 0x1f3a4)];
const RTL = [cp(0x633, 0x627, 0x631, 0x629), cp(0x5e0, 0x5d5, 0x5e2, 0x5d4), 'Sam'];
// Combining marks, never the precomposed letters: "Zoe" + U+0308, "Nguye" + U+0302 + U+0303 + "n".
const COMBINING = [`Zoe${cp(0x308)}`, `Nguye${cp(0x302, 0x303)}n`];
export const STRESS_NAMES = { emoji: EMOJI, rtl: RTL, combining: COMBINING };
const NAME_SETS: Record<NonNullable<Overrides['names']>, (i: number) => string> = {
	short1: (i) => String.fromCharCode(65 + (i % 26)),
	long63: (i) => (i === 0 ? LONG63 : [...EMOJI, ...RTL, ...COMBINING][(i - 1) % 8]!),
	emoji: (i) => EMOJI[i % EMOJI.length]!,
	rtl: (i) => RTL[i % RTL.length]!,
	combining: (i) => COMBINING[i % COMBINING.length]!
};

function setNames(s: FixtureSnapshot, nameAt: (i: number) => string): void {
	s.people.forEach((p, i) => {
		p.name = p.firstName = nameAt(i);
		if (s.me?.singerId === p.singerId) s.me.name = p.name;
	});
}

/** TVS-40 `people=`: the moment's people first, then generated guests, all here. */
function setPeople(s: FixtureSnapshot, n: number): void {
	const people = s.people.slice(0, n);
	for (let i = people.length; i < n; i++) {
		const name = `Guest ${i + 1}`;
		people.push({
			singerId: `stress-${i + 1}`,
			name,
			firstName: name,
			slot: ((i % 10) + 1) as Person['slot'],
			here: true,
			away: false,
			isHost: false,
			joinedAt: '2026-12-05T20:00:00.000Z',
			sungTonight: 0
		});
	}
	s.people = people;
}

const STRESS_SONG = {
	id: 'stress-song',
	title: 'Stress Song',
	artist: 'Fixture',
	durationSec: 200,
	state: 'ready',
	duet: false,
	hasGuide: true
} as RoomSnapshot['songs'][number];

/** TVS-40 `line=`: the moment's turns first, then generated ones over the people here and the moment's songs. */
function setLine(s: FixtureSnapshot, n: number): void {
	const turns = s.turns.slice(0, n);
	if (turns.length < n && !s.songs.length) s.songs.push({ ...STRESS_SONG });
	if (turns.length < n && !s.people.length) setPeople(s, 1);
	const here = s.people.filter((p) => p.here).map((p) => p.singerId);
	const pool = here.length ? here : s.people.map((p) => p.singerId);
	for (let i = turns.length; i < n; i++) {
		const singerId = pool[i % pool.length]!;
		turns.push({
			id: `turn-stress-${i + 1}`,
			singer: { singerId },
			partner: null,
			duet: null,
			songId: s.songs[i % s.songs.length]!.id,
			status: 'queued',
			place: i + 1,
			etaMin: null,
			mine: singerId === s.me?.singerId,
			keyShift: 0,
			guideLevel: 0.35,
			ready: false,
			retries: 0,
			out: false,
			round: 1
		} satisfies Turn);
	}
	s.turns = turns;
}

/** Sets the host, every isHost flag and my capabilities, which canRoom() decides as the server would. */
function setHost(
	s: FixtureSnapshot,
	singerId: string | null,
	nowMs: number,
	locks?: Pick<HostState, 'locks' | 'all' | 'invite'>
): void {
	s.room.host = singerId
		? { by: { singerId }, since: '2026-12-05T22:35:00.000Z', locks: [], all: false, ...locks }
		: null;
	for (const p of s.people) p.isHost = p.singerId === singerId;
	const me = s.me;
	if (!me) return;
	me.isHost = me.singerId === singerId;
	me.capabilities = Object.fromEntries(
		ROOM_CONTROLS.map((c) => [c, canRoom({ singerId: me.singerId }, { host: s.room.host }, c, nowMs)])
	) as MeView['capabilities'];
}

function addWarning(s: FixtureSnapshot, w: { id: string; key: string }): void {
	s.room.boxWarnings = [...(s.room.boxWarnings ?? []).filter((x) => x.id !== w.id), w];
}

/** `maker=off`: new songs can't be made, so turns still being prepared are held (D-12). */
function holdMaker(s: FixtureSnapshot): void {
	addWarning(s, { id: 'make', key: 'maker' });
	for (const t of s.turns) if (t.status === 'preparing') t.status = 'held';
}

const KINDS: ReactionBurst['kind'][] = ['clap', 'love', 'fire', 'star', 'again'];

/** TVS-40 `reactions=`: one second of bursts from the people here who aren't singing, spread evenly. */
export function reactionBursts(s: FixtureSnapshot, perSec: number, fromMs: number): ReactionBurst[] {
	const singing = new Set([s.now?.singer.singerId, s.now?.partner?.singerId]);
	const crowd = s.people.filter((p) => p.here && !singing.has(p.singerId));
	if (!crowd.length) return [];
	return Array.from({ length: perSec }, (_, i) => ({
		kind: KINDS[i % KINDS.length]!,
		by: { singerId: crowd[i % crowd.length]!.singerId },
		at: new Date(fromMs + Math.floor((i * 1000) / perSec)).toISOString()
	}));
}
