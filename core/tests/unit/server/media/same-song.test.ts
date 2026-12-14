// "Same song?" (proposal 33 PR 4): which songs pair, the merge that keeps their history, and "They're different".
import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import type { Media, QueueEntry, QueueOp } from '$lib/contract';
import { readSidecar, sidecarFromMedia, writeSidecar } from '$lib/server/media/sidecar';
import { likelyPairs, markDifferent, mergeSongs, songKey } from '$lib/server/media/same-song';
import { MediaRepository } from '$lib/server/media/repository';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { crateItems, performances, playlistItems, playlists, plays } from '$lib/server/db/schema';
import type { DB } from '$lib/server/db/index';

const NOW = 1_788_400_000_000;
const song = (id: string, over: Partial<Media> = {}): Media => ({
	id,
	source: 'youtube',
	sourceRef: `yt-${id}`,
	title: 'Mr. Brightside',
	artistCanonical: 'The Killers',
	durationSec: 222,
	stemStatus: 'ready',
	instrumentalRef: `derived/stems/${id}-instrumental.flac`,
	lyricsStatus: 'ready',
	...over
});

let root: string;
let savedRoot: string | undefined;
beforeEach(() => {
	savedRoot = process.env.MEDIA_DIR;
	root = mkdtempSync(join(tmpdir(), 'encore-same-'));
	process.env.MEDIA_DIR = root;
});
afterEach(() => {
	if (savedRoot === undefined) delete process.env.MEDIA_DIR;
	else process.env.MEDIA_DIR = savedRoot;
	rmSync(root, { recursive: true, force: true });
});

describe('songKey', () => {
	it('drops case, accents, brackets, feat. and video words, and keeps every script', () => {
		expect(songKey('Mr. Brightside (Official Music Video) [HD]')).toBe('mr brightside');
		expect(songKey('Beyoncé – Halo feat. Someone')).toBe('beyonce halo');
		expect(songKey('夜に駆ける「Official」')).toBe('夜に駆ける');
		expect(songKey('東京')).not.toBe(songKey('Tokyo'));
	});
});

describe('likelyPairs', () => {
	const none = () => [];
	it('pairs an upload and a library file of one song, by title, artist and length', () => {
		const a = song('a', { title: 'The Killers - Mr. Brightside (Official Video)', titleCanonical: undefined });
		const b = song('b', { source: 'local', durationSec: 225, artistCanonical: undefined, title: 'Mr Brightside' });
		expect(likelyPairs([a, b], none)).toEqual([['a', 'b']]);
	});
	it('keeps apart another artist, a longer take, and a pair the host called different', () => {
		expect(likelyPairs([song('a'), song('b', { artistCanonical: 'Someone Else' })], none)).toEqual([]);
		expect(likelyPairs([song('a'), song('b', { durationSec: 300 })], none)).toEqual([]);
		expect(likelyPairs([song('a'), song('b')], (id) => (id === 'b' ? ['a'] : []))).toEqual([]);
	});
});

describe('markDifferent', () => {
	it('records the pair on both songs, and a rewrite of the record keeps it', async () => {
		await writeSidecar(sidecarFromMedia(song('a'), NOW));
		await writeSidecar(sidecarFromMedia(song('b'), NOW));
		expect(await markDifferent('a', 'b')).toBe(true);
		expect((await readSidecar('a'))!.library.notSame).toEqual(['b']);
		expect((await readSidecar('b'))!.library.notSame).toEqual(['a']);
		// What MediaRepository.upsert's sidecar sink does on any later change.
		await writeSidecar(sidecarFromMedia(song('a'), NOW, await readSidecar('a')));
		expect((await readSidecar('a'))!.library.notSame).toEqual(['b']);
	});
	it('is false for a song with no record', async () => {
		await writeSidecar(sidecarFromMedia(song('a'), NOW));
		expect(await markDifferent('a', 'gone')).toBe(false);
	});
});

const entry = (id: string, mediaId: string, status: QueueEntry['status'] = 'queued'): QueueEntry =>
	({ id, mediaId, singerId: 's1', status, rotationSeq: 1, addedAt: 1, keyShift: 2, guideLevel: 0.5 }) as QueueEntry;

function harness(entries: QueueEntry[]) {
	const keep = song('keep');
	const drop = song('drop', { sourceRef: 'yt-drop' });
	const calls: string[] = [];
	const ops: QueueOp[] = [];
	const state = {
		entries,
		applyQueueOp: (op: QueueOp) => {
			ops.push(op);
			if (op.op === 'line.swap')
				state.entries = state.entries.map((e) => (e.id === op.id ? { ...e, mediaId: op.mediaId } : e));
		}
	};
	const deps = {
		mediaById: new Map([
			['keep', keep],
			['drop', drop]
		]),
		pendingDeletes: { has: () => false },
		state,
		moveHistory: () => calls.push('history'),
		publishQueue: () => calls.push('publish'),
		remove: (id: string) => calls.push(`remove ${id}`)
	};
	return { deps, calls, ops, state };
}

describe('mergeSongs', () => {
	it('moves the queued turns in place with their key, then the history, then deletes, and sums the plays', async () => {
		const a = sidecarFromMedia(song('keep'), NOW);
		a.library.playCount = 3;
		const b = sidecarFromMedia(song('drop'), NOW - 1000);
		b.library.playCount = 4;
		b.library.keep = true;
		await writeSidecar(a);
		await writeSidecar(b);
		const { deps, calls, ops, state } = harness([entry('e1', 'drop'), entry('e2', 'drop', 'done'), entry('e3', 'x')]);
		expect(await mergeSongs(deps, 'keep', 'drop')).toEqual({ moved: 1 });
		expect(ops).toEqual([{ op: 'line.swap', id: 'e1', mediaId: 'keep', keyShift: 2, guideLevel: 0.5 }]);
		expect(state.entries.map((e) => e.mediaId)).toEqual(['keep', 'drop', 'x']);
		expect(calls).toEqual(['publish', 'history', 'remove drop']);
		const side = (await readSidecar('keep'))!;
		expect(side.library.playCount).toBe(7);
		expect(side.library.keep).toBe(true);
		expect(side.library.addedAt).toBe(NOW - 1000);
	});
	it('waits while the other version is playing, and refuses one song or an unknown one', async () => {
		const { deps, calls } = harness([entry('e1', 'drop', 'playing')]);
		expect(await mergeSongs(deps, 'keep', 'drop')).toEqual({ refused: 'playing' });
		expect(await mergeSongs(deps, 'keep', 'keep')).toEqual({ refused: 'unknown' });
		expect(await mergeSongs(deps, 'keep', 'nope')).toEqual({ refused: 'unknown' });
		expect(calls).toEqual([]);
	});
	it('refuses a song waiting out its delete', async () => {
		const { deps } = harness([]);
		expect(await mergeSongs({ ...deps, pendingDeletes: { has: (id) => id === 'drop' } }, 'keep', 'drop')).toEqual({
			refused: 'unknown'
		});
	});
});

/** `s1`'s playlists, which the items below sit in. */
const listsOf = (db: DB, ids: string[]) =>
	db
		.insert(playlists)
		.values(ids.map((id) => ({ id, singerId: 's1', name: id, createdAt: NOW, updatedAt: NOW })))
		.run();

describe('MediaRepository.moveHistory', () => {
	it('moves plays, recaps and saves, and a singer who saved both keeps one', () => {
		const db = seedRows(migratedDb(), { participants: ['s1'], media: ['keep', 'drop'] });
		const keep = song('keep', { title: 'Mr. Brightside' });
		const drop = song('drop', { sourceRef: 'yt-drop' });
		db.insert(plays).values({ id: 'p1', mediaId: 'drop', entryId: 'e1', at: NOW }).run();
		db.insert(performances)
			.values({
				id: 'r1',
				roomId: 'r',
				nightId: 'n',
				singerId: 's1',
				mediaId: 'drop',
				entryId: 'e1',
				startedAt: NOW,
				endedAt: NOW,
				end: 'finished'
			})
			.run();
		listsOf(db, ['l1', 'l2']);
		const add = (id: string, playlistId: string, mediaRef: string) =>
			db
				.insert(playlistItems)
				.values({ id, playlistId, mediaRefSource: 'youtube', mediaRef, title: 't', position: 0, addedAt: NOW })
				.run();
		add('v1', 'l1', 'yt-drop');
		add('v2', 'l2', 'yt-drop');
		add('v3', 'l2', 'yt-keep');
		new MediaRepository(db).moveHistory(keep, drop);
		const ids = (rows: { mediaId: string }[]) => rows.map((r) => r.mediaId);
		expect(ids(db.select().from(plays).all())).toEqual(['keep']);
		expect(ids(db.select().from(performances).all())).toEqual(['keep']);
		const items = db.select().from(playlistItems).all();
		// A playlist holding both versions keeps one item.
		expect(items.map((s) => [s.playlistId, s.mediaRef]).sort()).toEqual([
			['l1', 'yt-keep'],
			['l2', 'yt-keep']
		]);
		expect(db.select().from(playlistItems).where(eq(playlistItems.id, 'v1')).get()?.title).toBe('Mr. Brightside');
	});
	it("keeps the kept song's items when both versions share one origin", () => {
		const db = seedRows(migratedDb(), { participants: ['s1'] });
		listsOf(db, ['l1']);
		db.insert(playlistItems)
			.values({
				id: 'v1',
				playlistId: 'l1',
				mediaRefSource: 'youtube',
				mediaRef: 'yt-1',
				title: 't',
				position: 0,
				addedAt: NOW
			})
			.run();
		new MediaRepository(db).moveHistory(song('keep', { sourceRef: 'yt-1' }), song('drop', { sourceRef: 'yt-1' }));
		expect(
			db
				.select()
				.from(playlistItems)
				.all()
				.map((s) => s.id)
		).toEqual(['v1']);
	});
	it('#3824: a crate holding the dropped song holds the kept one; a crate holding both keeps one item', () => {
		// The second pass shares one origin, where playlist items are left as they are; crate items still move.
		for (const sourceRef of ['yt-drop', 'yt-keep']) {
			const db = seedRows(migratedDb(), { media: ['keep', 'drop'] });
			const add = (id: string, crateId: string, mediaId: string) =>
				db.insert(crateItems).values({ id, crateId, mediaId, position: 0 }).run();
			add('c1', 'k1', 'drop');
			add('c2', 'k2', 'drop');
			add('c3', 'k2', 'keep');
			new MediaRepository(db).moveHistory(song('keep', { sourceRef: 'yt-keep' }), song('drop', { sourceRef }));
			const rows = db.select().from(crateItems).all();
			expect([sourceRef, rows.map((r) => [r.crateId, r.mediaId]).sort()]).toEqual([
				sourceRef,
				[
					['k1', 'keep'],
					['k2', 'keep']
				]
			]);
		}
	});
});
