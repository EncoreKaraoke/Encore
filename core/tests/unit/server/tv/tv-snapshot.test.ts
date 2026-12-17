// ENC-API-060 (03 D-21, TV-44, R4C-19, #1791): the TvSnapshot at every party.js moment, from the FND-004 fixtures.
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { RoomSnapshot, TvSnapshot } from '$lib/contract/state';
import { qrShape } from '$lib/components/enc/qr/qr';
import type { Media } from '$lib/contract';
import { ROOM_CONTROLS, type RoomControl } from '$lib/contract/roles';
import {
	buildTvSnapshot,
	lyricsVersionOf,
	stageMediaOf,
	TV_IDEAS,
	TV_LINE,
	tvIdeasOf,
	tvTickerOf,
	type TvFacts
} from '$lib/server/tv/tv-snapshot';
import { songOf } from '$lib/server/realtime/room-snapshot';
import { diffTv } from '$lib/server/tv/tv-diff';
import { typedOrigin } from '$lib/server/public-origin';
import { at } from '$test';

const DIR = at('tests/fixtures/party');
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
const room = (moment: string): RoomSnapshot =>
	JSON.parse(readFileSync(join(DIR, `${moment}.json`), 'utf8')).snapshot as RoomSnapshot;

const IP = 'http://192.168.1.20:3000';
const facts = (over: Partial<TvFacts> = {}): TvFacts => ({
	now: Date.parse('2026-12-05T22:41:00Z'),
	screen: { id: 'tv-1', role: 'main', status: 'ok', name: null, limit: 4, audioBlocked: false },
	joinOrigin: IP,
	typed: (o) => o,
	stage: (songId) => ({ stemsUrl: `/media/${songId}.flac`, lyricsUrl: `/media/${songId}.json` }),
	...over
});

// D-21's TvSnapshot, field for field: a reload rebuilds every screen from these alone (TV-44).
const FIELDS = [
	'boxWarnings',
	'extras',
	'here',
	'ideas',
	'line',
	'nextUp',
	'notices',
	'now',
	'people',
	'room',
	'scene',
	'scenePayload',
	'screen',
	'ticker',
	'timings'
];

describe('TvSnapshot at every party.js moment', () => {
	test.each(MOMENTS)('%s: nextUp names a singer not on stage whenever one waits (R4C-19)', (moment) => {
		const r = room(moment);
		const tv = buildTvSnapshot(r, facts());
		const onStage = new Set(r.now ? [r.now.singer.singerId, r.now.partner?.singerId] : []);
		const offStage = r.turns.some(
			(t) =>
				t.id !== r.now?.turnId &&
				t.place !== null &&
				!onStage.has(t.singer.singerId) &&
				!(t.partner && onStage.has(t.partner.singerId))
		);
		if (tv.nextUp && offStage) {
			expect(onStage.has(tv.nextUp.singer.singerId)).toBe(false);
			if (tv.nextUp.partner) expect(onStage.has(tv.nextUp.partner.singerId)).toBe(false);
			expect(tv.nextUp.id).not.toBe(r.now?.turnId);
		}
	});

	test.each(MOMENTS)('%s: the line is the first 6 waiting turns plus how many more', (moment) => {
		const r = room(moment);
		const tv = buildTvSnapshot(r, facts());
		const waiting = r.turns.filter((t) => t.id !== r.now?.turnId && t.place !== null);
		expect(tv.line.turns.length).toBe(Math.min(TV_LINE, waiting.length));
		expect(tv.line.turns.length + tv.line.more).toBe(waiting.length);
		expect(tv.line.turns.map((t) => t.place)).toEqual([...tv.line.turns.map((t) => t.place)].sort((a, b) => a! - b!));
		// #5675: each row carries its turn's fair round, for T-02/T-13's round markers.
		const roundOf = new Map(r.turns.map((t) => [t.id, t.round]));
		for (const t of tv.line.turns) expect(t.round).toBe(roundOf.get(t.id)!);
	});

	test.each(MOMENTS)('%s: #5675 `later` is every other waiting turn, in order, with round and people', (moment) => {
		const r = room(moment);
		const first = r.turns.filter((t) => t.id !== r.now?.turnId && t.place !== null);
		// Each waiting singer's second and third songs, after the line, as the server orders them, and a stepped-out one.
		const more = first.flatMap((t, i) =>
			[2, 3].map((round) => ({ ...t, id: `${t.id}-r${round}`, place: null, round: round as 2 | 3, etaMin: 90 + i }))
		);
		const out = first[0] && { ...first[0], id: 'stepped-out', place: null, out: true as const };
		const withLater = { ...r, turns: [...r.turns, ...more, ...(out ? [out] : [])] };
		const tv = buildTvSnapshot(withLater, facts());
		expect(tv.line.later!.map((t) => [t.id, t.round])).toEqual(more.map((t) => [t.id, t.round]));
		for (const t of tv.line.later!) expect(tv.people[t.singer.singerId]).toBeDefined();
		// What the screens draw today is unchanged: the first 6, how many more, and who's next.
		const before = buildTvSnapshot(r, facts());
		expect(tv.line.turns).toEqual(before.line.turns);
		expect(tv.line.more).toBe(before.line.more);
		expect(tv.nextUp).toEqual(before.nextUp);
	});

	test.each(MOMENTS)('%s: a reload rebuilds every screen from the snapshot alone (TV-44)', (moment) => {
		const tv = buildTvSnapshot(room(moment), facts());
		const req = Object.keys(tv).filter((k) => !['recap', 'featuredCrate', 'making', 'cheers'].includes(k));
		expect(req.sort()).toEqual(FIELDS);
		// Plain data: what goes over the wire is what the TV rebuilds from, with nothing left behind.
		expect(JSON.parse(JSON.stringify(tv))).toEqual(tv);
		expect(buildTvSnapshot(room(moment), facts())).toEqual(tv);
		// Every person the snapshot names is in `people`, so no screen has to look a name up elsewhere.
		const named = [
			...tv.here.newest,
			...(tv.here.host ? [tv.here.host.by] : []),
			...tv.line.turns.flatMap((t) => [t.singer, t.partner]),
			...(tv.nextUp ? [tv.nextUp.singer, tv.nextUp.partner] : []),
			...(tv.now ? [tv.now.singer, tv.now.partner] : []),
			...tv.ticker.flatMap((f) => (f.key === 'newest' ? [f.by] : []))
		].filter((p): p is { singerId: string } => !!p);
		for (const p of named) expect(tv.people[p.singerId], p.singerId).toBeDefined();
		expect(tv.here.count).toBe(room(moment).people.filter((p) => p.here).length);
		expect(tv.here.newest.length).toBeLessThanOrEqual(8);
	});

	test("#4951: T-10's kicker names whoever featured the crate, even when they're not among the newest here", () => {
		const r = room('crowd20');
		const tv0 = buildTvSnapshot(r, facts());
		const away = r.people.find((p) => !tv0.people[p.singerId]);
		expect(away).toBeDefined();
		const featuredCrate = { id: 'c1', name: 'Belters', songs: [], by: { singerId: away!.singerId } };
		const tv = buildTvSnapshot(r, facts({ featuredCrate }));
		expect(tv.people[away!.singerId]?.firstName).toBe(away!.firstName);
	});

	test('the stage carries what the TV plays: the stems, the guide mix when there is one, the lyrics', () => {
		const tv = buildTvSnapshot(room('theo'), facts());
		expect(tv.now?.audio.stemsUrl).toBe('/media/mr-brightside.flac');
		// D-47: the lyrics are the turn's (each line's duet part is this turn's), not the song file's.
		expect(tv.now?.lyricsUrl).toBe(`/api/tv/turns/${tv.now!.turnId}/lyrics`);
		// The song on stage, as a line turn carries its own (T-09, T-13); absent when the room's list lacks it.
		const r = room('theo');
		const song = r.songs.find((s) => s.id === r.now!.songId)!;
		expect(tv.now?.song).toEqual({ title: song.title, artist: song.artist });
		expect(buildTvSnapshot({ ...r, songs: [] }, facts()).now?.song).toBeUndefined();
		expect(buildTvSnapshot(room('late'), facts()).now).toBeNull();
		const m = { stemStatus: 'ready', instrumentalRef: 'a/inst.flac', guideMixRef: 'a/mix.flac', lyricsRef: 'a/l.json' };
		expect(stageMediaOf(m as never)).toEqual({
			stemsUrl: '/media/a/inst.flac',
			guideUrl: '/media/a/mix.flac',
			lyricsUrl: '/media/a/l.json',
			lyricsVersion: lyricsVersionOf(m)
		});
		expect(stageMediaOf(undefined)).toEqual({ stemsUrl: '', lyricsUrl: '' });
	});

	test('a lyrics fix moves the turn`s lyrics URL, so T-04 reads the fixed words mid-song (#2154)', () => {
		const m = { stemStatus: 'ready', instrumentalRef: 'a/inst.flac', lyricsRef: 'a/l.json' } as Media;
		const urlWith = (media: Media) =>
			buildTvSnapshot(room('theo'), { ...facts(), stage: () => stageMediaOf(media) }).now?.lyricsUrl;
		const before = urlWith(m);
		expect(before).toStartWith('/api/tv/turns/');
		expect(urlWith(m)).toBe(before!);
		// A saved edit, a re-time under a new ref, and a nudge each move it.
		for (const fixed of [{ lyricsEditRev: 1 }, { lyricsRef: 'a/l2.json' }, { lyricsOffsetMs: 200 }])
			expect(urlWith({ ...m, ...fixed })).not.toBe(before!);
	});

	test('the guide level is the one the old TV plays: the turn`s own, else the room`s default (#2154)', () => {
		const r = room('theo');
		const at = (guideLevel: number | null, guideLevelDefault: number) =>
			buildTvSnapshot(
				{
					...r,
					now: { ...r.now!, guideLevel },
					room: { ...r.room, settings: { ...r.room.settings, guideLevelDefault } }
				},
				facts()
			).now?.guideLevel;
		expect(at(null, 0.35)).toBe(0.35);
		expect(at(null, 0)).toBe(0);
		expect(at(0, 0.35)).toBe(0);
		expect(at(1, 0.35)).toBe(1);
	});

	test('the scene is the server`s, from the room the snapshot is built from', () => {
		expect(buildTvSnapshot(room('theo'), facts()).scene).toBe('singing');
		expect(buildTvSnapshot(room('late'), facts()).scene).toBe('lobby');
		// Doors is before the host starts the night (DL-BLD-52).
		expect(buildTvSnapshot(room('doors'), facts()).scene).toBe('attract');
		const ended = buildTvSnapshot(room('finale'), facts({ scene: { ended: true } }));
		expect(ended.scene).toBe('finale');
		expect(ended.recap).toEqual(room('finale').recap);
		expect(buildTvSnapshot(room('theo'), facts()).recap).toBeUndefined();
	});
});

test('T-01 Room full is the join’s rule (D-18): held seats count, away ones too; a cap of 0 is none (#5257, #5258)', () => {
	const r = room('arrive');
	const seats = r.people.length;
	const away = { ...r, people: r.people.map((p, i) => (i ? p : { ...p, here: false, away: true })) };
	const full = (s: RoomSnapshot, cap: number) => buildTvSnapshot({ ...s, room: { ...s.room, cap } }, facts()).room.full;
	expect(full(away, seats)).toBe(true);
	expect(full(away, seats + 1)).toBe(false);
	expect(full(r, 0)).toBe(false);
});

describe('nextUp when the only turns left are someone on stage (R4C-19)', () => {
	test('the singer on stage is named, never "nobody", while a turn of theirs is next (#4304)', () => {
		const r = room('duet');
		const priya = r.turns[0]!;
		const r2: RoomSnapshot = { ...r, turns: [{ ...priya, singer: r.now!.singer, partner: null, songId: 'valerie' }] };
		const tv = buildTvSnapshot(r2, facts());
		expect(tv.line.turns.length).toBe(1);
		expect(tv.nextUp?.id).toBe(priya.id);
		expect(tv.nextUp?.singer.singerId).toBe(r.now!.singer.singerId);
	});

	test('after End now nobody is next, though the line is kept for the Undo (#5768)', () => {
		const r = room('theo');
		const by = r.now!.singer;
		const ended = { at: '2026-12-15T20:00:00Z', undoUntil: '2026-12-15T20:01:00Z', by };
		const tv = buildTvSnapshot({ ...r, room: { ...r.room, ended } }, facts());
		expect(buildTvSnapshot(r, facts()).nextUp).not.toBeNull();
		expect(tv.nextUp).toBeNull();
		expect(tv.line.turns.length).toBeGreaterThan(0);
	});
});

describe('the join address (#1791, DL-BLD-34)', () => {
	test('a room with no code joins at G-02 `/join`, as the old /tv page does (D-33)', () => {
		const r = room('theo');
		const tv = buildTvSnapshot({ ...r, room: { ...r.room, code: '' } }, facts());
		expect(tv.room.joinUrl).toBe(`${IP}/join`);
	});
	test('the QR always carries the IP; the typed address is the mDNS name once it is claimed', () => {
		const named = buildTvSnapshot(room('theo'), facts({ typed: () => 'http://encore.local:3000' }));
		expect(named.room.joinUrl).toBe(`${IP}/join/${encodeURIComponent(room('theo').room.code)}`);
		// DL-BLD-87 (#3860): the typed address has no scheme.
		expect(named.room.address).toBe('encore.local:3000');
		const tv: TvSnapshot = buildTvSnapshot(room('theo'), facts());
		expect(tv.room.address).toBe(IP.replace(/^http:\/\//, ''));
		expect(tv.room.joinUrl).toBe(named.room.joinUrl);
	});
	test('with no mDNS name claimed, the typed address is the IP (typedOrigin)', () => {
		expect(buildTvSnapshot(room('theo'), facts({ typed: typedOrigin })).room.address).toBe(
			IP.replace(/^http:\/\//, '')
		);
	});
	test('the QR is one <svg> with one <path>, and it encodes the join URL', () => {
		const tv = buildTvSnapshot(room('theo'), facts());
		expect(tv.room.qrSvg?.match(/<svg/g)?.length).toBe(1);
		expect(tv.room.qrSvg?.match(/<path/g)?.length).toBe(1);
		expect(tv.room.qrSvg).toContain(`d="${qrShape(tv.room.joinUrl!).d}"`);
	});
	test('#5273: a loopback-only join address sends no QR, URL or address (TVS-52), so the TV says it cannot show one', () => {
		for (const joinOrigin of ['http://127.0.0.1:3000', 'http://localhost:3000']) {
			const tv = buildTvSnapshot(room('theo'), facts({ joinOrigin }));
			expect([tv.room.qrSvg, tv.room.joinUrl, tv.room.address]).toEqual([null, null, null]);
		}
	});
});

describe('T-05: the making card (D-47 TvMaking)', () => {
	// Priya and Mina's duet, its song still being made.
	const making = (): RoomSnapshot => {
		const r = room('duet');
		const id = r.now!.songId;
		return { ...r, songs: r.songs.map((s) => (s.id === id ? { ...s, state: 'prep' as const } : s)) };
	};
	const steps = [{ job: 'stems' as const, name: 'Taking out the vocals', state: 'working' as const }];

	test("carries the song, both singers, the steps and the box's wait, read only while making", () => {
		const r = making();
		const song = r.songs.find((s) => s.id === r.now!.songId)!;
		let reads = 0;
		const tv = buildTvSnapshot(r, facts({ making: () => (reads++, { steps, readyMin: 7 }) }));
		expect(tv.scene).toBe('making');
		const m = tv.scenePayload.scene === 'making' ? tv.scenePayload.making : null;
		expect(m).toEqual({
			songId: song.id,
			title: song.title,
			artist: song.artist,
			for: { singerId: 'priya' },
			partner: { singerId: 'mina' },
			pct: 0,
			steps,
			readyMin: 7
		});
		expect(tv.making).toEqual(m!);
		expect(reads).toBe(1);
		// A song on stage that is ready never reads the jobs.
		buildTvSnapshot(room('duet'), facts({ making: () => (reads++, { steps }) }));
		expect(reads).toBe(1);
	});

	test('nothing on stage: the first turn in line while it is made, then 3 s of its failure, then the lobby', () => {
		// Theo's room between songs, the first waiting song still being made.
		const between = (state: 'prep' | 'cant'): RoomSnapshot => {
			const r = { ...room('theo'), now: null };
			const front = r.turns.filter((t) => t.place !== null).sort((a, b) => a.place! - b.place!)[0]!;
			return { ...r, songs: r.songs.map((s) => (s.id === front.songId ? { ...s, state } : s)) };
		};
		const r = between('prep');
		const tv = buildTvSnapshot(r, facts({ making: () => ({ steps }) }));
		expect(tv.scene).toBe('making');
		expect(tv.making?.for).toEqual(tv.line.turns[0]!.singer);
		const now = facts().now;
		const failed = [{ job: 'stems' as const, name: '', state: 'failed' as const }];
		const at = (ago: number) =>
			buildTvSnapshot(between('cant'), facts({ making: () => ({ steps: failed, failedAt: now - ago }) })).scene;
		expect(at(2_999)).toBe('making');
		expect(at(3_000)).toBe('lobby');
		// Without the jobs (no `making` fact) the lobby, as before.
		expect(buildTvSnapshot(r, facts()).scene).toBe('lobby');
	});
});

describe("No dead ends (D-11): a turn whose song can't be made", () => {
	// Theo's room, the first waiting turn's song failed to be made: the snapshot reads it `cant`, its turn `failed`.
	const withFailedFront = (r: RoomSnapshot): { r: RoomSnapshot; front: RoomSnapshot['turns'][number] } => {
		const waiting = r.turns.filter((t) => t.id !== r.now?.turnId && t.place !== null);
		const front = waiting.sort((a, b) => a.place! - b.place!)[0]!;
		return {
			front,
			r: {
				...r,
				songs: r.songs.map((s) => (s.id === front.songId ? { ...s, state: 'cant' as const } : s)),
				turns: r.turns.map((t) => (t.id === front.id ? { ...t, status: 'failed' as const } : t))
			}
		};
	};

	test('is never the TV’s Up next, and the line still shows it in its place', () => {
		const { r, front } = withFailedFront(room('theo'));
		const tv = buildTvSnapshot(r, facts());
		expect(tv.nextUp).not.toBeNull();
		expect(tv.nextUp!.id).not.toBe(front.id);
		expect(tv.line.turns.map((t) => t.id)).toContain(front.id);
		// #5005 (T-05 §1): its row is "Picking another song", as after a song that failed on stage.
		expect(tv.line.turns.find((t) => t.id === front.id)?.status).toBe('picking');
	});

	test('between songs, T-05 shows its failure for the hold and then the lobby, as for any failed making', () => {
		const { r } = withFailedFront({ ...room('theo'), now: null });
		const now = facts().now;
		const failed = [{ job: 'stems' as const, name: '', state: 'failed' as const }];
		const at = (ago: number) =>
			buildTvSnapshot(r, facts({ making: () => ({ steps: failed, failedAt: now - ago }) })).scene;
		expect(at(1_000)).toBe('making');
		expect(at(3_000)).toBe('lobby');
	});
});

describe("T-02's Up for grabs (#2154)", () => {
	const media = (id: string, artist: string) =>
		({ id, title: `Song ${id}`, artist, durationSec: 200, stemStatus: 'ready', vocalsRef: 'v.flac' }) as Media;
	const box = new Map(['a', 'b', 'c', 'd'].map((id) => [id, media(id, `Artist ${id}`)]));
	const grab = (mediaId: string) => ({ mediaId, title: `Song ${mediaId}`, artist: `Artist ${mediaId}` });

	test('the ideas are the songs the phones are offered, as the room`s songs; one gone from the box is left out', () => {
		const ideas = tvIdeasOf([grab('b'), grab('gone'), grab('a')], (id) => box.get(id));
		// #4302: each says why it is there. The pick is this room's most-sung songs, so the room loves every one.
		const why = 'roomLoves' as const;
		expect(ideas).toEqual([
			{ ...songOf(box.get('b')!), why },
			{ ...songOf(box.get('a')!), why }
		]);
		expect(ideas.map((s) => s.title)).toEqual(['Song b', 'Song a']);
		// Titled as the phones show it: a file named "Artist - Title" with no artist reads as its two parts.
		const raw = { ...media('e', ''), title: 'ABBA - Song 1', artist: undefined } as unknown as Media;
		const [shown] = tvIdeasOf([{ mediaId: 'e', title: 'Song 1', artist: 'ABBA' }], () => raw);
		expect([shown!.title, shown!.artist]).toEqual(['Song 1', 'ABBA']);
		// Nothing offered (the switch off, someone queued) is none.
		expect(tvIdeasOf(undefined, (id) => box.get(id))).toEqual([]);
	});

	test('the snapshot carries at most one group of three, none when nothing is offered, and moves in tv.ideas', () => {
		const songs = [...box.values()].map((m) => ({ ...songOf(m), why: 'roomLoves' as const }));
		const r = { ...room('late'), now: null };
		const tv = buildTvSnapshot(r, facts({ ideas: songs }));
		expect(tv.ideas.map((s) => s.id)).toEqual(['a', 'b', 'c']);
		expect(TV_IDEAS).toBe(3);
		const none = buildTvSnapshot(r, facts());
		expect(none.ideas).toEqual([]);
		expect(diffTv(none, tv)).toEqual([{ type: 'tv.ideas', ideas: tv.ideas }]);
		expect(diffTv(tv, none)).toEqual([{ type: 'tv.ideas', ideas: [] }]);
	});
});

describe("T-02's ticker (R4C-06, #3855)", () => {
	const loud = {
		turnId: 't1',
		songId: 'valerie',
		song: { id: 'valerie', title: 'Valerie', artist: 'Amy', signColour: 'orange' as const },
		singer: { singerId: 'theo' },
		cheers: 4
	};
	const last = { turnId: 't2', songId: 'zombie', singer: { singerId: 'jo' }, skipped: false, endedAt: '' };
	const titles: Record<string, string> = { zombie: 'Zombie' };
	const titleOf = (id: string) => titles[id];

	test('the three true facts, in the prototype order; the newest is a bare ref', () => {
		const who = { singerId: 'mina', firstName: 'Mina' } as { singerId: string };
		expect(tvTickerOf(loud, who, 3, last, titleOf)).toEqual([
			{ key: 'loudest', songId: 'valerie', title: 'Valerie', cheers: 4 },
			{ key: 'newest', by: { singerId: 'mina' } },
			{ key: 'last', songId: 'zombie', title: 'Zombie' }
		]);
	});

	test('a fact with no data is left out: no cheers, one person here, a skip, an unknown song', () => {
		const who = { singerId: 'mina' };
		expect(tvTickerOf({ ...loud, cheers: 0 }, who, 1, { ...last, skipped: true }, titleOf)).toEqual([]);
		expect(tvTickerOf(null, undefined, 4, { ...last, songId: 'gone' }, titleOf)).toEqual([]);
	});

	test('#5279: Newest here names the newest who has not sung tonight, and nobody once everyone has', () => {
		const r = room('theo');
		const named = (people: RoomSnapshot['people']) =>
			buildTvSnapshot({ ...r, people }, facts()).ticker.flatMap((f) => (f.key === 'newest' ? [f.by.singerId] : []));
		const here = r.people.filter((p) => p.here).sort((a, b) => b.joinedAt.localeCompare(a.joinedAt));
		expect(here.length).toBeGreaterThan(2);
		// Only the newest has sung: the next newest is named.
		const sang = (id: string) => (id === here[0]!.singerId ? 1 : 0);
		const newestSang = r.people.map((p) => ({ ...p, sungTonight: sang(p.singerId) }));
		expect(named(newestSang)).toEqual([here[1]!.singerId]);
		expect(named(r.people.map((p) => ({ ...p, sungTonight: 1 })))).toEqual([]);
	});
});

test('#5743: Lock everything reaches the TV as every control locked, `sound` too; the single switches as they are', () => {
	const r = room('theo');
	const by = { singerId: r.people[0]!.singerId };
	const host = (locks: RoomControl[], all: boolean): RoomSnapshot => ({
		...r,
		room: { ...r.room, host: { by, since: '2026-12-05T22:00:00Z', locks, all } }
	});
	expect(buildTvSnapshot(host(['skip'], true), facts()).here.host?.locks).toEqual([...ROOM_CONTROLS]);
	expect(buildTvSnapshot(host(['skip'], false), facts()).here.host?.locks).toEqual(['skip']);
});
