// ENC-API-147 (03 D-47): the TV feed additions as pure functions. Scene payloads are server times, never a TV guess;
// the finale's cards drop what has nothing true to say; the screen goes out whole; the last song is marked; the
// featured crate is filtered on the server; each lyric line carries this turn's duet part.
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { RecapTotals, RoomSnapshot, TvSnapshot } from '$lib/contract/state';
import { maxScreens, PENDING_RELOAD_MS, TvScreens } from '$lib/server/rooms/tv-screens';
import { finaleCards, scenePayload, type SceneInput } from '$lib/server/tv/scene';
import { lyricDocFor } from '$lib/server/tv/lyric-doc';
import { lyricsOfDoc } from '$lib/tv/screens/t04';
import { buildLines } from '$lib/tv/stage/lyricsEngine';
import { diffTv } from '$lib/server/tv/tv-diff';
import { buildTvSnapshot, TV_TIMINGS, type TvFacts } from '$lib/server/tv/tv-snapshot';
import { toRoomSettings } from '$lib/contract/settings';
import { DEFAULT_ROOM_SETTINGS } from '$lib/contract/core/settings';
import { at } from '$test';

const T0 = Date.parse('2026-12-05T22:41:00Z');
const iso = (ms: number) => new Date(ms).toISOString();
const input = (over: Partial<SceneInput> = {}): SceneInput => ({
	now: T0,
	here: 3,
	started: true,
	boxReady: true,
	ended: false,
	audioBlocked: false,
	testing: false,
	stage: null,
	...over
});
const recap = (over: Partial<RecapTotals> = {}): RecapTotals => ({
	songs: 0,
	singers: 0,
	people: 0,
	cheers: 0,
	loud: null,
	duets: [],
	firsts: [],
	privateCount: 0,
	...over
});

describe('scene payloads (D-47)', () => {
	test('every hold is a server time, so a reload mid-hold resumes at the right second', () => {
		const intro = input({ stage: { introEndsAt: T0 + 4000, songReady: true } });
		expect(scenePayload('intro', intro, {})).toEqual({ scene: 'intro', introEndsAt: iso(T0 + 4000) });
		expect(scenePayload('finale', input(), { reelStartedAt: T0 - 3000 })).toMatchObject({
			scene: 'finale',
			reelStartedAt: iso(T0 - 3000)
		});
	});

	test('a scene with nothing timed carries only its name; the lobby names the song that just ended', () => {
		for (const sc of ['singing', 'attract', 'waiting', 'test', 'tap-for-sound'] as const)
			expect(scenePayload(sc, input(), {})).toEqual({ scene: sc });
		const last = {
			turnId: 't1',
			songId: 'm1',
			singer: { singerId: 'theo' },
			skipped: false,
			endedAt: iso(T0 - 1000)
		};
		expect(scenePayload('lobby', input(), { last })).toEqual({ scene: 'lobby', last });
		expect(scenePayload('lobby', input(), {})).toEqual({ scene: 'lobby' });
	});

	test("the finale's cards drop every card with nothing true to say, so the TV's '2 of 6' is the server's", () => {
		expect(finaleCards(recap())).toEqual(['thanks']);
		expect(finaleCards(undefined)).toEqual(['thanks']);
		const full = recap({
			songs: 9,
			cheers: 40,
			loud: { turnId: 't', songId: 'm', singer: { singerId: 'a' }, cheers: 7 },
			duets: [{ turnId: 'd', songId: 'm', singer: { singerId: 'a' }, partner: { singerId: 'b' }, cheers: 3 }],
			firsts: [{ singerId: 'sam' }]
		} as unknown as Partial<RecapTotals>);
		expect(finaleCards(full)).toEqual(['songs', 'loud', 'duet', 'firsts', 'cheers', 'thanks']);
		// One song nobody cheered: it is the loudest only by default, so no Loudest moment card (T-12 §4).
		const quiet = recap({
			songs: 1,
			loud: { turnId: 't', songId: 'm', singer: { singerId: 'a' }, cheers: 0 }
		} as unknown as Partial<RecapTotals>);
		expect(finaleCards(quiet)).toEqual(['songs', 'thanks']);
		// One cheer is enough: the boundary of `loud.cheers > 0`.
		const one = recap({
			songs: 1,
			cheers: 1,
			loud: { turnId: 't', songId: 'm', singer: { singerId: 'a' }, cheers: 1 }
		} as unknown as Partial<RecapTotals>);
		expect(finaleCards(one)).toEqual(['songs', 'loud', 'cheers', 'thanks']);
	});
});

const DIR = at('tests/fixtures/party');
const room = (moment: string): RoomSnapshot =>
	JSON.parse(readFileSync(join(DIR, `${moment}.json`), 'utf8')).snapshot as RoomSnapshot;
const facts = (over: Partial<TvFacts> = {}): TvFacts => ({
	now: T0,
	screen: { id: 'tv-1', role: 'main', status: 'ok', name: null, limit: 4, audioBlocked: false },
	joinOrigin: 'http://192.168.1.20:3000',
	typed: (o) => o,
	stage: () => ({ stemsUrl: '/media/s.flac', lyricsUrl: '/media/l.json' }),
	...over
});

describe('the TV snapshot and its deltas (D-47)', () => {
	test('the snapshot carries the timings and a payload that matches its scene', () => {
		const tv = buildTvSnapshot(room('jo'), facts());
		expect(tv.timings).toEqual(TV_TIMINGS);
		expect(tv.scenePayload.scene).toBe(tv.scene);
	});

	test('the turn the night ends after is marked lastSong, and the room names it (D-39)', () => {
		const r = room('jo');
		const last = r.turns.filter((t) => t.place !== null).at(-1)!;
		r.room.endAfter = { turnId: last.id, by: { singerId: 'alex' }, at: iso(T0) };
		const tv = buildTvSnapshot(r, facts());
		expect(tv.room.endAfterTurnId).toBe(last.id);
		const rows = [...tv.line.turns, ...(tv.nextUp ? [tv.nextUp] : [])];
		expect(rows.filter((t) => t.lastSong).map((t) => t.id)).toEqual(
			rows.filter((t) => t.id === last.id).map((t) => t.id)
		);
		expect(buildTvSnapshot(room('jo'), facts()).line.turns.some((t) => t.lastSong)).toBe(false);
	});

	test("ENC-TVL-602: each line turn carries its song, a picking or held state, and an open duet (T-02's rows)", () => {
		const r = room('jo');
		const [a, b, c] = r.turns.filter((t) => t.place !== null).sort((x, y) => x.place! - y.place!);
		a!.status = 'picking';
		b!.status = 'held';
		b!.duet = { state: 'open' };
		const tv = buildTvSnapshot(r, facts());
		const row = (id: string) => [...tv.line.turns, ...(tv.nextUp ? [tv.nextUp] : [])].find((t) => t.id === id)!;
		const song = r.songs.find((s) => s.id === c!.songId)!;
		expect(row(c!.id).song).toEqual({ title: song.title, artist: song.artist });
		expect([row(a!.id).status, row(b!.id).status, row(c!.id).status]).toEqual(['picking', 'held', undefined]);
		expect([row(a!.id).openDuet, row(b!.id).openDuet]).toEqual([undefined, true]);
	});

	test('the screen goes out whole as tv.status; a payload that moved resends the scene; a crate that went is null', () => {
		const prev = buildTvSnapshot(room('jo'), facts());
		const screen = { ...prev.screen, audioBlocked: true };
		expect(diffTv(prev, { ...prev, screen })).toEqual([{ type: 'tv.status', screen }]);

		const held = { ...prev, scenePayload: { scene: 'lobby' as const, last: undefined } };
		const moved: TvSnapshot = {
			...prev,
			scene: 'lobby',
			scenePayload: {
				scene: 'lobby',
				last: { turnId: 't', songId: 'm', singer: { singerId: 'a' }, skipped: true, endedAt: iso(T0) }
			}
		};
		expect(diffTv({ ...held, scene: 'lobby' }, moved)).toEqual([
			{ type: 'tv.scene', scene: 'lobby', payload: moved.scenePayload }
		]);
	});
});

describe('screens (D-47)', () => {
	test('limit is ENCORE_MAX_SCREENS, default 4, 0 = no cap; junk reads as the default', () => {
		expect(maxScreens(undefined)).toBe(4);
		expect(maxScreens('')).toBe(4);
		expect(maxScreens('0')).toBe(0);
		expect(maxScreens('6')).toBe(6);
		expect(maxScreens('-1')).toBe(4);
		expect(maxScreens('lots')).toBe(4);
	});

	test('one queued reload per screen, the newest; taken once; dropped after 10 minutes', () => {
		let now = T0;
		const s = new TvScreens(() => now);
		s.connect('r', 1, 'tvA');
		s.disconnect('r', 1);
		expect(s.known('r', 'tvA')).toBe(true);
		s.queueReload('r', 'tvA', { id: 'x1', at: iso(now), by: { singerId: 'alex' } });
		s.queueReload('r', 'tvA', { id: 'x2', at: iso(now), by: { singerId: 'mina' } });
		expect(s.takeReload('r', 'tvA')?.id).toBe('x2');
		expect(s.takeReload('r', 'tvA')).toBeNull();
		s.queueReload('r', 'tvA', { id: 'x3', at: iso(now), by: { singerId: 'alex' } });
		now += PENDING_RELOAD_MS + 1;
		expect(s.takeReload('r', 'tvA')).toBeNull();
	});

	test("a screen's sound report is its own, and only a change says so", () => {
		const s = new TvScreens(() => T0);
		s.connect('r', 1, 'tvA');
		s.connect('r', 2, 'tvB');
		expect(s.setAudioBlocked('r', 'tvB', true)).toBe(true);
		expect(s.setAudioBlocked('r', 'tvB', true)).toBe(false);
		expect(s.audioBlocked('r', 'tvB')).toBe(true);
		expect(s.audioBlocked('r', 'tvA')).toBe(false);
	});
});

describe('the lyric document for a turn (D-47)', () => {
	const file = {
		lines: [
			{ start: 1, end: 2, text: 'one', words: [{ word: 'one', start: 1, end: 2 }] },
			{ start: 2, end: 3, text: 'two', words: [{ word: 'two', start: 2, end: 3 }] },
			{ start: 3, end: 4, text: 'three', words: [{ word: 'three', start: 3, end: 4 }] },
			{ start: 4, end: 5, text: 'four', part: 'both', words: [{ word: 'four', start: 4, end: 5 }] }
		]
	};
	const song = { id: 'm1', version: 7 };

	test('a solo turn carries null on every line; times are ms, with the song offset', () => {
		const doc = lyricDocFor(file, { singer: { singerId: 'theo' }, partner: null }, { ...song, offsetMs: 250 })!;
		expect(doc.lines.map((l) => l.part)).toEqual([null, null, null, null]);
		expect(doc.lines[0]).toEqual({
			startMs: 1250,
			endMs: 2250,
			text: 'one',
			words: [{ startMs: 1250, endMs: 2250, text: 'one' }],
			part: null
		});
		expect(doc).toMatchObject({ songId: 'm1', version: 7 });
	});

	test("a duet turn stamps 'a', 'b' or 'both' per line: the line's own part, else the duet pattern", () => {
		const doc = lyricDocFor(file, { singer: { singerId: 'jo' }, partner: { singerId: 'priya' } }, song)!;
		expect(doc.lines.map((l) => l.part)).toEqual(['a', 'b', 'both', 'both']);
	});

	test("the worker's own duet labels ('A', 'B') are the line's part, not the pattern (#4851)", () => {
		const sung = { lines: file.lines.map((l, i) => ({ ...l, part: ['A', 'B', 'B', 'A'][i] })) };
		const doc = lyricDocFor(sung, { singer: { singerId: 'jo' }, partner: { singerId: 'priya' } }, song)!;
		expect(doc.lines.map((l) => l.part)).toEqual(['a', 'b', 'b', 'a']);
	});

	test('a line the worker left unlabelled on an attributed duet is unattributed, not the pattern guess (#4878)', () => {
		const sung = { lines: file.lines.map((l, i) => ({ ...l, part: ['A', undefined, 'B', 'A'][i] })) };
		const doc = lyricDocFor(sung, { singer: { singerId: 'jo' }, partner: { singerId: 'priya' } }, song)!;
		expect(doc.lines.map((l) => l.part)).toEqual(['a', null, 'b', 'a']);
		// Through to the stage: the engine keeps it neutral rather than re-guessing the whole song.
		expect(buildLines(lyricsOfDoc(doc), true).map((l) => l.part)).toEqual(['a', null, 'b', 'a']);
	});

	test("a line's reading and English ride along (proposals 46, 49); a line without them carries neither key", () => {
		const read = {
			lines: [{ ...file.lines[0]!, romanization: 'wan', translation: 'one' }, file.lines[1]!]
		};
		const doc = lyricDocFor(read, { singer: { singerId: 'theo' }, partner: null }, song)!;
		expect(doc.lines[0]).toMatchObject({ romanization: 'wan', translation: 'one' });
		expect(Object.keys(doc.lines[1]!)).not.toContain('romanization');
		expect(Object.keys(doc.lines[1]!)).not.toContain('translation');
		// Through to the stage: the built line carries both.
		expect(buildLines(lyricsOfDoc(doc), false)[0]).toMatchObject({ reading: 'wan', english: 'one' });
	});

	test("the room's Romanization and Translation switches reach the TV's settings from the stored row", () => {
		expect(toRoomSettings(DEFAULT_ROOM_SETTINGS)).toMatchObject({ lyricsRomanization: true, lyricsTranslation: false });
		const flipped = { ...DEFAULT_ROOM_SETTINGS, lyricsRomanization: false, lyricsTranslation: true };
		expect(toRoomSettings(flipped)).toMatchObject({ lyricsRomanization: false, lyricsTranslation: true });
	});

	test("the worker's `backing` entries and `voice` tags change nothing the phone or TV shows (#5819 phase 1)", () => {
		const host = {
			...file.lines[0]!,
			text: 'one (two)',
			words: [...file.lines[0]!.words, { word: '(two)', start: 1.5, end: 2 }]
		};
		const plain = { lines: [host, file.lines[1]!] };
		const tags = { voice: 'F', backing: [{ text: 'two', start: 1.5, end: 2, timing: 'aligned' }] };
		const backed = { lines: [{ ...host, ...tags }, file.lines[1]!] };
		for (const partner of [null, { singerId: 'priya' }]) {
			const turn = { singer: { singerId: 'jo' }, partner };
			const [a, b] = [lyricDocFor(backed, turn, song)!, lyricDocFor(plain, turn, song)!];
			expect(a).toEqual(b);
			expect(buildLines(lyricsOfDoc(a), !!partner)).toEqual(buildLines(lyricsOfDoc(b), !!partner));
		}
	});

	test('nothing to show is null', () => {
		expect(lyricDocFor({}, { singer: { singerId: 'theo' }, partner: null }, song)).toBeNull();
		expect(lyricDocFor('nope', { singer: { singerId: 'theo' }, partner: null }, song)).toBeNull();
	});
});
