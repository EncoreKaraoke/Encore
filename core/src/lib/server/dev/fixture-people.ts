// A fixture room's people, line, host and box warnings as the overrides set them (TVS-40 `people=`, `names=`,
// `line=`, `host=`, `maker=`, `storage=`, `reactions=`), for the phone's states and the TV's alike (fixtures.ts,
// fixture-tv-states.ts).
import {
	canRoom,
	ROOM_CONTROLS,
	type HostState,
	type MeView,
	type Person,
	type ReactionBurst,
	type RoomSnapshot,
	type Turn,
	signColourOf,
	SURPRISE_TITLE,
	surpriseStubId
} from '$lib/contract';
import type { Overrides } from './fixture-registry';
import type { FixtureSnapshot } from './fixtures';

/** TVS-40 `names=`: the stress names, given to the people in order. */
export const LONG63 = 'Maximilianaroseannabellegwendolynchristabelseraphinaoctaviaxxxx';
const cp = (...points: number[]) => String.fromCodePoint(...points);
const EMOJI = [`${cp(0x1f3a4)}Mia`, `Zo${cp(0xeb)} ${cp(0x1f3b6)}`, cp(0x1f469, 0x200d, 0x1f3a4)];
const RTL = [cp(0x633, 0x627, 0x631, 0x629), cp(0x5e0, 0x5d5, 0x5e2, 0x5d4), 'Sam'];
// Combining marks, never the precomposed letters: "Zoe" + U+0308, "Nguye" + U+0302 + U+0303 + "n".
const COMBINING = [`Zoe${cp(0x308)}`, `Nguye${cp(0x302, 0x303)}n`];
export const STRESS_NAMES = { emoji: EMOJI, rtl: RTL, combining: COMBINING };
export const NAME_SETS: Record<NonNullable<Overrides['names']>, (i: number) => string> = {
	short1: (i) => String.fromCharCode(65 + (i % 26)),
	long63: (i) => (i === 0 ? LONG63 : [...EMOJI, ...RTL, ...COMBINING][(i - 1) % 8]!),
	emoji: (i) => EMOJI[i % EMOJI.length]!,
	rtl: (i) => RTL[i % RTL.length]!,
	combining: (i) => COMBINING[i % COMBINING.length]!,
	/** #5141: an ordinary long first name for everyone, as wide as Who's here's lone chip gets beside the host's. */
	max: () => 'Maximiliana'
};

export function setNames(s: FixtureSnapshot, nameAt: (i: number) => string): void {
	s.people.forEach((p, i) => {
		p.name = p.firstName = nameAt(i);
		if (s.me?.singerId === p.singerId) s.me.name = p.name;
	});
}

/** TVS-40 `people=`: the moment's people first, then generated guests, all here. */
export function setPeople(s: FixtureSnapshot, n: number): void {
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
export function setLine(s: FixtureSnapshot, n: number): void {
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
			guidePreset: null,
			ready: false,
			retries: 0,
			out: false,
			round: 1
		} satisfies Turn);
	}
	s.turns = turns;
}

/** The prototype's host Alex: skip and the TV look locked (app.js `PRESET.some`; the TV look is `settings`). */
export const ALEX_PRESET: Pick<HostState, 'locks' | 'all'> = { locks: ['skip', 'settings'], all: false };

/** Sets the host, every isHost flag and my capabilities, which canRoom() decides as the server would. */
export function setHost(
	s: FixtureSnapshot,
	singerId: string | null,
	nowMs: number,
	locks?: Pick<HostState, 'locks' | 'all' | 'invite'>
): void {
	// The prototype's `setRole('me')` takes host at `nowHM()`; party.js's hosts have held it since 22:35.
	const since = singerId && singerId === s.me?.singerId ? new Date(nowMs).toISOString() : '2026-12-05T22:35:00.000Z';
	s.room.host = singerId ? { by: { singerId }, since, locks: [], all: false, ...locks } : null;
	for (const p of s.people) p.isHost = p.singerId === singerId;
	const me = s.me;
	if (!me) return;
	me.isHost = me.singerId === singerId;
	me.capabilities = Object.fromEntries(
		ROOM_CONTROLS.map((c) => [c, canRoom({ singerId: me.singerId }, { host: s.room.host }, c, nowMs)])
	) as MeView['capabilities'];
}

export function addWarning(s: FixtureSnapshot, w: { id: string; key: string }): void {
	s.room.boxWarnings = [...(s.room.boxWarnings ?? []).filter((x) => x.id !== w.id), w];
}

/** `maker=off`: new songs can't be made, so turns still being prepared are held (D-12). */
export function holdMaker(s: FixtureSnapshot): void {
	addWarning(s, { id: 'make', key: 'maker' });
	for (const t of s.turns) if (t.status === 'preparing') t.status = 'held';
}

/** `T-02/surprise`: what `surpriseStub` gives every viewer but the singer, the song's readiness under the stand-in's
 *  id and title, nothing that names it. */
export function surpriseFor(s: FixtureSnapshot, turn: Turn): void {
	const song = s.songs.find((x) => x.id === turn.songId);
	const id = surpriseStubId(turn.id);
	s.songs.push({
		id,
		title: SURPRISE_TITLE,
		artist: '',
		durationSec: 0,
		state: song?.state ?? 'prep',
		duet: false,
		hasGuide: false,
		signColour: signColourOf(id)
	});
	turn.songId = id;
	// As the server's `secretMedia`: the real song leaves the TV's list unless a turn it shows still names it.
	if (song && song.id !== s.now?.songId && !s.turns.some((t) => t.songId === song.id))
		s.songs = s.songs.filter((x) => x !== song);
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
