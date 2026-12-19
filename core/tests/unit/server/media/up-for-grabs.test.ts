// Up for grabs (proposal 42): three ready songs this room sings, none played tonight or queued, one per artist.
import { afterAll, beforeAll, describe, test, expect, spyOn } from 'bun:test';
import {
	upForGrabs,
	grabsSource,
	queueIdle,
	GRABS_MIN_READY,
	GRABS_REFRESH_MS,
	type GrabsSourceDeps
} from '$lib/server/media/up-for-grabs';
import { syncEvent } from '$lib/server/realtime/hub';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { PlayLog } from '$lib/server/media/play-log-repository';
import { NightLog } from '$lib/server/nights/repository';
import { upForGrabsFor } from '$lib/server/nights/service';
import type { EncoreApp } from '$lib/server/app';

type GrabsApp = Parameters<typeof upForGrabsFor>[0];
import { AuthoritativeState } from '$lib/server/state/store';
import { EMPTY_SONG_PROFILE, type Media, type ServerEvent, type UpForGrabsSong } from '$lib/contract';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** A ready song with words. Ids sort by age, as ULIDs do: a later letter is a newer song. */
const song = (id: string, artist: string | undefined, over: Partial<Media> = {}): Media => ({
	id,
	source: 'youtube',
	sourceRef: 'vid-' + id,
	title: 'raw ' + id,
	titleCanonical: 'Song ' + id,
	artistCanonical: artist,
	durationSec: 200,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: `stems/${id}-instrumental.wav`,
	lyricsRef: `lyrics/${id}.json`,
	songProfile: EMPTY_SONG_PROFILE,
	...over
});
const library = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => song(id, 'Artist ' + id));
const plays = (counts: Record<string, number>) => Object.entries(counts).map(([mediaId, n]) => ({ mediaId, plays: n }));
const ids = (out: { mediaId: string }[]) => out.map((s) => s.mediaId);
const none = new Set<string>();

test('the three most-played ready songs, most played first, with title and artist for the TV', () => {
	const out = upForGrabs({ catalog: library, plays: plays({ a: 1, b: 5, c: 3, d: 4 }), taken: none });
	expect(ids(out)).toEqual(['b', 'd', 'c']);
	expect(out[0]).toEqual({ mediaId: 'b', title: 'Song b', artist: 'Artist b' });
});

test('ready only: a song still making, with no instrumental, or with no words is never offered', () => {
	const catalog = [
		...library,
		song('x', 'X', { stemStatus: 'queued' }),
		song('y', 'Y', { instrumentalRef: undefined }),
		song('z', 'Z', { lyricsRef: undefined })
	];
	const out = upForGrabs({ catalog, plays: plays({ x: 9, y: 9, z: 9, a: 1 }), taken: none });
	expect(ids(out)).toEqual(['a']);
});

test('tonight and queued are left out: whatever the caller marks taken', () => {
	const out = upForGrabs({ catalog: library, plays: plays({ a: 9, b: 8, c: 7, d: 6 }), taken: new Set(['a', 'c']) });
	expect(ids(out)).toEqual(['b', 'd']);
});

test('one per artist, and a song with no known artist never blocks another', () => {
	const catalog = [
		song('a', 'Queen'),
		song('b', 'queen '),
		song('c', undefined),
		song('d', undefined),
		song('e', 'ABBA')
	];
	const out = upForGrabs({ catalog, plays: plays({ a: 9, b: 8, c: 7, d: 6, e: 5 }), taken: none });
	expect(ids(out)).toEqual(['a', 'c', 'd']);
	expect(out[1]!.artist).toBe('');
});

test('ties go to the newer song, and a song nobody has sung is never filler', () => {
	const out = upForGrabs({ catalog: library, plays: plays({ a: 2, c: 2, b: 2 }), taken: none });
	expect(ids(out)).toEqual(['c', 'b', 'a']);
	expect(ids(upForGrabs({ catalog: library, plays: plays({ a: 2 }), taken: none }))).toEqual(['a']);
});

test('the small-library cut: under five ready songs, or no plays, shows nothing', () => {
	const four = library.slice(0, GRABS_MIN_READY - 1);
	expect(upForGrabs({ catalog: four, plays: plays({ a: 9 }), taken: none })).toEqual([]);
	// Five songs in the catalog but one not ready is still four.
	const notReady = [...four, song('q', 'Q', { stemStatus: 'none' })];
	expect(upForGrabs({ catalog: notReady, plays: plays({ a: 9 }), taken: none })).toEqual([]);
	expect(upForGrabs({ catalog: library, plays: [], taken: none })).toEqual([]);
	expect(ids(upForGrabs({ catalog: library.slice(0, GRABS_MIN_READY), plays: plays({ a: 1 }), taken: none }))).toEqual([
		'a'
	]);
});

/** A source over a fake clock, counting picks. */
function source(over: Partial<GrabsSourceDeps> = {}) {
	const clock = { now: 0, picks: 0, gone: new Set<string>() };
	const get = grabsSource({
		enabled: () => true,
		idle: () => true,
		pick: () => (clock.picks++, [{ mediaId: 'a', title: 'A', artist: '' }] as UpForGrabsSong[]),
		stillOffered: (id) => !clock.gone.has(id),
		now: () => clock.now,
		...over
	});
	return { clock, get };
}

test('the pick is reused for a minute while the queue stays empty, and taken afresh when it empties', () => {
	const { clock, get } = source();
	expect(get()).toHaveLength(1);
	clock.now = GRABS_REFRESH_MS - 1;
	get();
	expect(clock.picks).toBe(1);
	get(true);
	expect(clock.picks).toBe(2);
	clock.now += GRABS_REFRESH_MS;
	get();
	expect(clock.picks).toBe(3);
});

test('switched off, or with anything on or queued, the field is absent', () => {
	expect(source({ enabled: () => false }).get(true)).toBeUndefined();
	expect(source({ idle: () => false }).get(true)).toBeUndefined();
	expect(source({ pick: () => [] }).get(true)).toBeUndefined();
});

test('a song that stops being offerable is replaced at once by a fresh pick, not a minute later', () => {
	const pool = ['a', 'b'];
	const { clock, get } = source({
		pick: () => {
			clock.picks++;
			return pool.filter((id) => !clock.gone.has(id)).map((mediaId) => ({ mediaId, title: mediaId, artist: '' }));
		}
	});
	expect(ids(get()!)).toEqual(['a', 'b']);
	clock.gone.add('a');
	expect(ids(get()!)).toEqual(['b']);
	expect(clock.picks).toBe(2);
	// Nothing left to offer: the field goes, and a song that stays gone is not picked again on every sync.
	clock.gone.add('b');
	expect(get()).toBeUndefined();
	get();
	expect(clock.picks).toBe(3);
});

// The real app's wiring, on one temp DATA_DIR (getApp() is a singleton), never the checkout's ./data.
describe('the app wires Up for grabs', () => {
	const envBefore = process.env.DATA_DIR;
	const dir = mkdtempSync(join(tmpdir(), 'enc-grabs-'));
	let app: EncoreApp;
	let setPublish: (fn: (e: ServerEvent) => void) => void;
	beforeAll(async () => {
		process.env.DATA_DIR = dir;
		const mod = await import('$lib/server/app');
		app = mod.getApp();
		setPublish = mod.setPublish;
	});
	afterAll(() => {
		if (envBefore === undefined) delete process.env.DATA_DIR;
		else process.env.DATA_DIR = envBefore;
		rmSync(dir, { recursive: true, force: true });
	});

	test('the server sends a sync on a readiness change while the queue is empty, and not on a progress tick', () => {
		const publishBefore = app.publish;
		const sent: ServerEvent['type'][] = [];
		setPublish((e) => sent.push(e.type));
		try {
			expect(queueIdle(app.state)).toBe(true);
			const status = (s: 'separating' | 'ready' | 'failed') =>
				app.publish({ type: 'media:status', mediaId: 'm1', status: s, pct: 50 });
			status('separating');
			expect(sent).toEqual(['media:status']);
			status('ready');
			status('failed');
			expect(sent).toEqual(['media:status', 'media:status', 'queue:sync', 'media:status', 'queue:sync']);
		} finally {
			app.publish = publishBefore;
		}
	});

	test('a shown song leaves the offer once its delete is pending, or once it stops being offerable', () => {
		// Eight sung songs by eight artists, so dropping two leaves GRABS_MIN_READY. The plays are stubbed at the play
		// log; the offer itself is the app's.
		const ids = ['ga', 'gb', 'gc', 'gd', 'ge', 'gf', 'gg', 'gh'];
		for (const id of ids) app.mediaById.set(id, song(id, 'Artist ' + id));
		const top = spyOn(app.playLog, 'topSongs').mockReturnValue(ids.map((mediaId) => ({ mediaId, plays: 1 })));
		const tonight = spyOn(app.playLog, 'since').mockReturnValue([]);
		const offered = () => (app.upForGrabs!() ?? []).map((s) => s.mediaId);
		try {
			const first = (app.upForGrabs!(true) ?? []).map((s) => s.mediaId);
			expect(first).toHaveLength(3);
			app.pendingDeletes.schedule(first[0]!);
			expect(offered()).not.toContain(first[0]);
			app.mediaById.get(first[1]!)!.lyricsRef = undefined;
			expect(offered()).not.toContain(first[1]);
			expect(offered()).toContain(first[2]);
		} finally {
			for (const id of ids) {
				app.pendingDeletes.undo(id);
				app.mediaById.delete(id);
			}
			top.mockRestore();
			tonight.mockRestore();
		}
	});
});

test('idle means nothing queued, a song playing or not (#1535)', () => {
	expect(queueIdle({ entries: [] })).toBe(true);
	expect(queueIdle({ entries: [{ status: 'done' }] })).toBe(true);
	expect(queueIdle({ entries: [{ status: 'done' }, { status: 'playing' }] })).toBe(true);
	expect(queueIdle({ entries: [{ status: 'playing' }, { status: 'queued' }] })).toBe(false);
	expect(queueIdle({ entries: [{ status: 'queued' }] })).toBe(false);
});

test('the sync carries the songs only when the source has them, and omits the field otherwise', () => {
	const songs: UpForGrabsSong[] = [{ mediaId: 'a', title: 'A', artist: 'B' }];
	expect(syncEvent(new AuthoritativeState(), { mediaById: new Map(), upForGrabs: () => songs }).upForGrabs).toEqual(
		songs
	);
	const off = syncEvent(new AuthoritativeState(), { mediaById: new Map(), upForGrabs: () => undefined });
	expect(JSON.parse(JSON.stringify(off))).not.toHaveProperty('upForGrabs');
});

test('the payload is songs only, at most three, and never a singer id, name or colour', () => {
	const many = Array.from({ length: 20 }, (_, i) => song(`s${String(i).padStart(2, '0')}`, `Artist ${i}`));
	const out = upForGrabs({
		catalog: many,
		plays: plays(Object.fromEntries(many.map((m, i) => [m.id, i + 1]))),
		taken: none
	});
	expect(out).toHaveLength(3);
	for (const s of out) expect(Object.keys(s).sort()).toEqual(['artist', 'mediaId', 'title']);
	expect(JSON.stringify(out)).not.toMatch(/singer|color|colour|displayName/i);
});

test('#4880: a song sung before End the night is up for grabs again in the next party', () => {
	const T0 = 1_700_000_000_000;
	const db = seedRows(migratedDb(), { rooms: ['room-1'], media: ['a'] });
	const playLog = new PlayLog(db);
	const nights = new NightLog(db);
	// Sung last week, so the room sings it; sung again an hour ago, before the close.
	playLog.record('a', 'e-old', T0 - 7 * 86_400_000);
	playLog.record('a', 'e-last-party', T0 - 3_600_000);
	nights.close('room-1', T0 - 30 * 60_000);
	const app = {
		now: () => T0,
		activeRoomId: 'room-1',
		nights,
		playLog,
		state: new AuthoritativeState(),
		mediaById: new Map(library.map((m) => [m.id, m])),
		pendingDeletes: new Set<string>()
	} as unknown as GrabsApp;
	expect(ids(upForGrabsFor(app))).toContain('a');
});
