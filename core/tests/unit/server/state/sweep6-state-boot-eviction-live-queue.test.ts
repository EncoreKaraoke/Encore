// sweep6: the boot pass 'derived eviction' protects the queue as hydrate() read it at boot, not the live queue. The
// pass runs detached, after the sidecar restore and browse sync passes (seconds on a big library), so a song a guest
// queues in that window is evicted from under its turn: its stems are deleted and it reads unmade, with no job.
import { afterEach, beforeEach, expect, it } from 'bun:test';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Media, QueueEntry, ServerEvent } from '$lib/contract';
import { bootPasses } from '$lib/server/boot-passes';
import { LocalMediaStore } from '$lib/server/media/store';
import { MediaRepository } from '$lib/server/media/repository';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { hydrate } from '$lib/server/db/migrate';
import { AuthoritativeState } from '$lib/server/state/store';
import { entryOfRow, sqlitePersistence } from '$lib/server/state/persistence-repository';

const media = (id: string): Media => ({
	id,
	source: 'youtube',
	sourceRef: 'r-' + id,
	title: 't-' + id,
	durationSec: 200,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: `derived/stems/${id}-instrumental.m4a`
});

let root: string;
let saved: { dir?: string; cap?: string };
beforeEach(() => {
	saved = { dir: process.env.MEDIA_DIR, cap: process.env.ENCORE_MEDIA_MAX_GB };
	root = mkdtempSync(join(tmpdir(), 'sweep6-evict-'));
	process.env.MEDIA_DIR = root;
	// Room for two of the three 1,000-byte songs.
	process.env.ENCORE_MEDIA_MAX_GB = '0.000002';
	mkdirSync(join(root, 'derived', 'stems'), { recursive: true });
});
afterEach(() => {
	for (const [k, v] of [
		['MEDIA_DIR', saved.dir],
		['ENCORE_MEDIA_MAX_GB', saved.cap]
	] as const)
		if (v === undefined) delete process.env[k];
		else process.env[k] = v;
	rmSync(root, { recursive: true, force: true });
});

it('a song queued after boot, before the eviction pass runs, keeps its stems', async () => {
	const songs = ['a', 'b', 'c'].map((id) => {
		writeFileSync(join(root, 'derived', 'stems', `${id}-instrumental.m4a`), Buffer.alloc(1000, 1));
		return media(id);
	});
	const mediaById = new Map(songs.map((m) => [m.id, m]));
	// As app.ts wires it: hydrate() once, the state seeded from it, and the live queue handed to bootPasses.
	const db = seedRows(migratedDb(), { rooms: ['room'] });
	// The rows the turns name, so the write-behind flush lands instead of retrying into later files (#5648).
	for (const m of songs) new MediaRepository(db).upsert(m);
	const state = new AuthoritativeState(sqlitePersistence(db, 'room'), 0);
	const { entries, playback } = hydrate(db, 'room');
	state.hydrate(entries.map(entryOfRow), playback);
	// 'a' was saved first, so it is the least recently used: the one the cap evicts unless something protects it.
	const savedAt = new Map(songs.map((m, i) => [`youtube\u0000${m.sourceRef}`, i + 1]));
	const pass = bootPasses({
		mediaById,
		mediaRepo: {
			listReady: () => songs,
			upsert: () => {},
			librariesById: () => new Map(),
			isKept: () => false
		} as never,
		jobs: { supersedeForRerun: () => false, findLive: () => null, mediaWithUnfinishedJob: () => new Set() } as never,
		playlists: { lastAddedByOrigin: () => savedAt } as never,
		store: new LocalMediaStore(),
		loudness: (() => null) as never,
		queued: () => state.entries,
		scanLocalLibrary: async () => {},
		restored: () => {},
		publish: (_e: ServerEvent) => {},
		roomSync: () => ({}) as ServerEvent,
		dispatch: () => {}
	}).find((t) => t.name === 'derived eviction')!;

	// A guest queues 'a' while the earlier boot passes are still running.
	const turn: QueueEntry = { id: 't1', mediaId: 'a', singerId: 's1', status: 'queued', rotationSeq: 0, addedAt: 1 };
	state.applyQueueOp({ op: 'line.add', entry: turn });
	expect(state.entries.map((e) => e.mediaId)).toEqual(['a']);

	await pass.run();

	// The queued turn's song must still be singable.
	expect(existsSync(join(root, 'derived', 'stems', 'a-instrumental.m4a'))).toBe(true);
	expect(mediaById.get('a')!.stemStatus).toBe('ready');
	expect(() => state.flushNow()).not.toThrow();
});

it('#4086: a song queued during the eviction pass, after its plan, keeps its stems', async () => {
	const songs = ['a', 'b', 'c'].map((id) => {
		writeFileSync(join(root, 'derived', 'stems', `${id}-instrumental.m4a`), Buffer.alloc(1000, 1));
		return media(id);
	});
	const mediaById = new Map(songs.map((m) => [m.id, m]));
	const state = new AuthoritativeState();
	const savedAt = new Map(songs.map((m, i) => [`youtube\u0000${m.sourceRef}`, i + 1]));
	let reads = 0;
	const pass = bootPasses({
		mediaById,
		mediaRepo: {
			listReady: () => songs,
			upsert: () => {},
			librariesById: () => new Map(),
			isKept: () => false
		} as never,
		jobs: { supersedeForRerun: () => false, findLive: () => null, mediaWithUnfinishedJob: () => new Set() } as never,
		playlists: { lastAddedByOrigin: () => savedAt } as never,
		store: new LocalMediaStore(),
		loudness: (() => null) as never,
		// The plan reads an empty queue, so it dooms 'a'; a guest queues 'a' right after, before the pass reaches it.
		queued: () => {
			const now = state.entries;
			if (reads++ === 0) {
				const turn: QueueEntry = {
					id: 't1',
					mediaId: 'a',
					singerId: 's1',
					status: 'queued',
					rotationSeq: 0,
					addedAt: 1
				};
				state.applyQueueOp({ op: 'line.add', entry: turn });
			}
			return now;
		},
		scanLocalLibrary: async () => {},
		restored: () => {},
		publish: (_e: ServerEvent) => {},
		roomSync: () => ({}) as ServerEvent,
		dispatch: () => {}
	}).find((t) => t.name === 'derived eviction')!;

	await pass.run();

	expect(reads).toBeGreaterThan(1);
	expect(existsSync(join(root, 'derived', 'stems', 'a-instrumental.m4a'))).toBe(true);
	expect(mediaById.get('a')!.stemStatus).toBe('ready');
});
