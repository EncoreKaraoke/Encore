// The host's library actions (proposal 33 PR 1): a rename that nothing overwrites, Keep, real sizes and the Undo window.
import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EMPTY_SONG_PROFILE, type Media, type QueueEntry } from '$lib/contract';
import {
	PendingDeletes,
	finishDelete,
	inTonightsQueue,
	librarySizes,
	librarySong,
	renameSong,
	requestDelete
} from '$lib/server/media/library-manage';
import { migratedDb } from '$lib/server/db/test-db';
import { MediaRepository, type MediaLibrary } from '$lib/server/media/repository';
import { throughFile } from './db-wipe';
import { applyAnnotation } from '$lib/server/jobs/process';
import { planEviction } from '$lib/server/media/retention';
import { LocalMediaStore } from '$lib/server/media/store';

const NOW = 1_788_400_000_000;
const song = (over: Partial<Media> = {}): Media => ({
	id: 'm1',
	source: 'local',
	sourceRef: 'library/track07.mp3',
	title: 'track07',
	durationSec: 200,
	stemStatus: 'ready',
	instrumentalRef: 'derived/stems/m1-instrumental.flac',
	...over
});

let root: string;
let savedRoot: string | undefined;
beforeEach(() => {
	savedRoot = process.env.MEDIA_DIR;
	root = mkdtempSync(join(tmpdir(), 'encore-manage-'));
	process.env.MEDIA_DIR = root;
});
afterEach(() => {
	if (savedRoot === undefined) delete process.env.MEDIA_DIR;
	else process.env.MEDIA_DIR = savedRoot;
	rmSync(root, { recursive: true, force: true });
});

describe('renameSong', () => {
	it('survives a later rewrite, a worker annotation and a DB wipe', () => {
		const repo = new MediaRepository(migratedDb());
		const m = song();
		repo.upsert(m);
		renameSong(m, { title: 'Mr. Brightside', artist: 'The Killers' }, (x) => repo.upsert(x));
		expect(m.title).toBe('Mr. Brightside');
		expect(m.artistCanonical).toBe('The Killers');

		expect(
			applyAnnotation('m1', new Map([['m1', m]]), {
				source: 'musicbrainz',
				mbid: 'x',
				artist: 'Someone Else',
				title: 'Other',
				confidence: 'high'
			})
		).toBe(false);
		repo.upsert(m);

		const x = repo.exportOf('m1')!;
		expect(x.media).toMatchObject({ title: 'Mr. Brightside', artistCanonical: 'The Killers', rawTitle: 'track07' });
		expect(JSON.parse(x.media.provenance!).title.by).toBe('manual');
		const fresh = new MediaRepository(migratedDb());
		fresh.importSong(throughFile(x)!);
		const restored = fresh.byId('m1')!;
		expect(restored.title).toBe('Mr. Brightside');
		expect(restored.artistCanonical).toBe('The Killers');
		expect(restored.annotation?.source).toBe('manual');
	});
});

describe('Keep', () => {
	it('is stored on the row, survives a rewrite, and comes off again', () => {
		const repo = new MediaRepository(migratedDb());
		const m = song();
		repo.upsert(m);
		expect(repo.setKept('m1', true)).toBe(true);
		repo.upsert(m);
		expect(repo.isKept('m1')).toBe(true);
		expect(repo.setKept('m1', false)).toBe(true);
		expect(repo.isKept('m1')).toBe(false);
		expect(repo.setKept('nope', true)).toBe(false);
	});

	it('a kept song is never planned for eviction, however far over the cap', () => {
		const candidates = [
			{ mediaId: 'kept', derivedBytes: 900, lastUsedAt: 1 },
			{ mediaId: 'old', derivedBytes: 100, lastUsedAt: 2 }
		];
		expect(planEviction(candidates, 100, new Set(['kept']))).toEqual(['old']);
	});
});

describe('librarySizes', () => {
	it('sums every file a delete frees, as the store measures it, and counts kept bytes', async () => {
		const store = {
			size: async (ref: string) =>
				ref === 'derived/stems/m1-instrumental.flac' ? 5_000_000 : ref === 'audio/m2.mp3' ? 2_000_000 : null
		};
		const libs: Record<string, MediaLibrary> = {
			m1: { addedAt: NOW, kept: true, playCount: 4, lastPlayedAt: null },
			m2: { addedAt: NOW, kept: false, playCount: 0, lastPlayedAt: null }
		};
		const out = await librarySizes(
			[song(), song({ id: 'm2', instrumentalRef: undefined })],
			store,
			10_000_000,
			(id) => libs[id]
		);
		expect(out.songs.m1).toEqual({ bytes: 5_000_000, plays: 4, kept: true });
		expect(out.songs.m2!.bytes).toBe(2_000_000);
		expect(out).toMatchObject({ totalBytes: 7_000_000, keptBytes: 5_000_000, capBytes: 10_000_000 });
	});

	// #4246: about 40 candidate files a song, most never written, each through the safe-path checks. One listing per
	// folder for the whole library finds the few that exist, and only those are stat'ed: the same bytes.
	it('lists each folder once and sizes only the files that are there', async () => {
		mkdirSync(join(root, 'derived', 'stems'), { recursive: true });
		mkdirSync(join(root, 'audio'), { recursive: true });
		writeFileSync(join(root, 'derived/stems/m1-instrumental.flac'), 'x'.repeat(500));
		writeFileSync(join(root, 'audio/m2.mp3'), 'x'.repeat(200));
		const local = new LocalMediaStore();
		const sized: string[] = [];
		const listed: string[] = [];
		const store = {
			size: (ref: string) => (sized.push(ref), local.size(ref)),
			list: (dir: string) => (listed.push(dir), local.list(dir))
		};
		const out = await librarySizes(
			[song(), song({ id: 'm2', instrumentalRef: undefined }), song({ id: 'm3', instrumentalRef: undefined })],
			store,
			null,
			() => undefined
		);
		expect(out.songs.m1!.bytes).toBe(500);
		expect(out.songs.m2!.bytes).toBe(200);
		expect(out.songs.m3!.bytes).toBe(0);
		expect(out.totalBytes).toBe(700);
		expect(sized.sort()).toEqual(['audio/m2.mp3', 'derived/stems/m1-instrumental.flac']);
		expect(listed.length, 'each folder once').toBe(new Set(listed).size);
	});

	// The files that are there still went through the safe-path checks one by one (several realpaths each), and were
	// most of a sizing's CPU after the listing. A store that sizes a folder whole answers with no stat a file.
	it('takes the bytes from the folder sizes when the store has them, with no stat a file', async () => {
		mkdirSync(join(root, 'derived', 'stems'), { recursive: true });
		mkdirSync(join(root, 'audio'), { recursive: true });
		writeFileSync(join(root, 'derived/stems/m1-instrumental.flac'), 'x'.repeat(500));
		writeFileSync(join(root, 'audio/m2.mp3'), 'x'.repeat(200));
		const local = new LocalMediaStore();
		let sized = 0;
		const folders: string[] = [];
		const store = {
			size: (ref: string) => (sized++, local.size(ref)),
			list: (dir: string) => local.list(dir),
			sizes: (dir: string) => (folders.push(dir), local.sizes(dir))
		};
		const out = await librarySizes(
			[song(), song({ id: 'm2', instrumentalRef: undefined }), song({ id: 'm3', instrumentalRef: undefined })],
			store,
			null,
			() => undefined
		);
		expect([out.songs.m1!.bytes, out.songs.m2!.bytes, out.songs.m3!.bytes, out.totalBytes]).toEqual([500, 200, 0, 700]);
		expect(sized, 'no file stat').toBe(0);
		expect(folders.length, 'each folder once').toBe(new Set(folders).size);
	});
});

describe('what the host may manage', () => {
	it('a song playing or still queued tonight is in the queue; a finished turn is not', () => {
		const entry = (status: QueueEntry['status']) =>
			({ id: 'e', mediaId: 'm1', singerId: 's', status, rotationSeq: 0, addedAt: 0 }) as QueueEntry;
		expect(inTonightsQueue([entry('playing')], 'm1')).toBe(true);
		expect(inTonightsQueue([entry('queued')], 'm1')).toBe(true);
		expect(inTonightsQueue([entry('done')], 'm1')).toBe(false);
		expect(inTonightsQueue([entry('queued')], 'm2')).toBe(false);
	});

	it('only a ready song outside its Undo window', () => {
		const pending = new Set(['gone']);
		const ready = { lyricsStatus: 'ready', songProfile: EMPTY_SONG_PROFILE } as const;
		const app = {
			mediaById: new Map([
				['m1', song(ready)],
				['raw', song({ id: 'raw', stemStatus: 'none', instrumentalRef: undefined })],
				['gone', song({ id: 'gone', ...ready })]
			]),
			pendingDeletes: { has: (id: string) => pending.has(id) }
		};
		expect(librarySong(app, 'm1')?.id).toBe('m1');
		expect(librarySong(app, 'raw')).toBeUndefined();
		expect(librarySong(app, 'gone')).toBeUndefined();
		expect(librarySong(app, 'nope')).toBeUndefined();
	});
});

describe('requestDelete', () => {
	const ready = song({ lyricsStatus: 'ready', songProfile: EMPTY_SONG_PROFILE });
	const harness = () => {
		const scheduled: string[] = [];
		const entries: QueueEntry[] = [];
		const kept = new Set<string>();
		const app = {
			mediaById: new Map([['m1', ready]]),
			pendingDeletes: { has: (id: string) => scheduled.includes(id), schedule: (id: string) => scheduled.push(id) },
			state: { entries },
			media: { isKept: (id: string) => kept.has(id) }
		};
		return { app, scheduled, entries, kept };
	};

	it('refuses a song still queued tonight, and starts no window', () => {
		const { app, scheduled, entries } = harness();
		entries.push({ id: 'e1', mediaId: 'm1', singerId: 's', status: 'queued', rotationSeq: 0, addedAt: 0 });
		expect(requestDelete(app, 'm1')).toEqual({ refused: 'queued' });
		expect(scheduled).toEqual([]);
	});

	it('starts the window for a ready, unkept song nobody has queued; refuses kept and unknown songs', () => {
		const { app, scheduled, kept } = harness();
		expect(requestDelete(app, 'nope')).toEqual({ refused: 'unknown' });
		kept.add('m1');
		expect(requestDelete(app, 'm1')).toEqual({ refused: 'kept' });
		expect(scheduled).toEqual([]);
		kept.delete('m1');
		expect(requestDelete(app, 'm1')).toEqual({ media: ready });
		expect(scheduled).toEqual(['m1']);
	});
});

describe('finishDelete', () => {
	it('removes the song, unless the host kept it inside the window, which puts it back', () => {
		const done: string[] = [];
		const deps = (kept: boolean) => ({
			remove: (id: string) => void done.push(`remove ${id}`),
			restore: (id: string) => void done.push(`restore ${id}`),
			isKept: () => kept
		});
		finishDelete('a', deps(false));
		finishDelete('b', deps(true));
		expect(done).toEqual(['remove a', 'restore b']);
	});
});

describe('PendingDeletes', () => {
	it('deletes when the window closes, never after an Undo, and flushes the rest at shutdown', async () => {
		const ran: string[] = [];
		const pending = new PendingDeletes((id) => ran.push(id), 20);
		pending.schedule('a');
		pending.schedule('b');
		pending.schedule('c');
		expect(pending.has('a')).toBe(true);
		expect(pending.undo('b')).toBe(true);
		expect(pending.undo('b')).toBe(false);
		await Bun.sleep(40);
		expect(ran.sort()).toEqual(['a', 'c']);
		expect(pending.undo('a')).toBe(false);

		const late = new PendingDeletes((id) => ran.push(id), 60_000);
		late.schedule('d');
		const flushed = late.flush();
		expect(ran).toContain('d');
		expect(await flushed).toEqual([]);
		expect(late.has('d')).toBe(false);
	});

	it('a song stays pending while its fired delete is still finishing, so it never reads as ready again', async () => {
		let release!: () => void;
		const runs: string[] = [];
		const pending = new PendingDeletes(async (id) => {
			runs.push(id);
			await new Promise<void>((r) => (release = r));
		}, 10);
		pending.schedule('f');
		await Bun.sleep(30);
		expect(runs).toEqual(['f']); // the timer fired; the finish is awaiting its read
		expect(pending.has('f')).toBe(true);
		pending.schedule('f'); // refused while finishing: no second delete
		expect(pending.undo('f')).toBe(false); // the window has closed
		release();
		await Bun.sleep(0);
		await Promise.resolve();
		expect(pending.has('f')).toBe(false);
		expect(runs).toEqual(['f']);
	});

	it('flush waits for a delete whose timer already fired, and gives up at its limit', async () => {
		let release!: () => void;
		const finished: string[] = [];
		const pending = new PendingDeletes(async (id) => {
			await new Promise<void>((r) => (release = r));
			finished.push(id);
		}, 10);
		pending.schedule('g');
		await Bun.sleep(30);
		let flushed = false;
		const flush = pending.flush().then(() => (flushed = true));
		await Bun.sleep(10);
		expect(flushed).toBe(false);
		release();
		await flush;
		expect(finished).toEqual(['g']);

		const stalled = new PendingDeletes(() => new Promise(() => {}), 60_000);
		stalled.schedule('h');
		expect(await stalled.flush(20)).toEqual(['h']);
	});

	it('flush resolves only once an async delete has finished, so shutdown can wait for it', async () => {
		let release!: () => void;
		const finished: string[] = [];
		const pending = new PendingDeletes(async (id) => {
			await new Promise<void>((r) => (release = r));
			finished.push(id);
		}, 60_000);
		pending.schedule('e');
		let flushed = false;
		const flush = pending.flush().then(() => (flushed = true));
		await Promise.resolve();
		expect(flushed).toBe(false);
		release();
		await flush;
		expect(finished).toEqual(['e']);
	});
});
