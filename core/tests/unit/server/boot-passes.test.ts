// #3451: the boot meta/ import says when it has put back every song it will, so a song read that misses before
// then answers `503 starting`, not `404`. Through the real pass against exported files on disk.
import { afterEach, beforeEach, expect, it } from 'bun:test';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Media, ServerEvent } from '$lib/contract';
import { bootPasses } from '$lib/server/boot-passes';
import { migratedDb } from '$lib/server/db/test-db';
import { MediaRepository } from '$lib/server/media/repository';
import { writeSidecar } from '$lib/server/media/sidecar';

let root: string;
let before: string | undefined;
beforeEach(() => {
	before = process.env.ENCORE_META_DIR;
	root = mkdtempSync(join(tmpdir(), 'encore-boot-'));
	process.env.ENCORE_META_DIR = root;
});
afterEach(() => {
	if (before === undefined) delete process.env.ENCORE_META_DIR;
	else process.env.ENCORE_META_DIR = before;
	rmSync(root, { recursive: true, force: true });
});

const song = (id: string): Media => ({
	id,
	source: 'youtube',
	sourceRef: `ref-${id}`,
	title: `Song ${id}`,
	durationSec: 200,
	stemStatus: 'none',
	lyricsStatus: 'none'
});

/** Exports each song from a database that is then thrown away, as `db:reset` would. */
async function exported(...ids: string[]): Promise<void> {
	const old = new MediaRepository(migratedDb());
	for (const id of ids) {
		old.upsert(song(id));
		await writeSidecar(old.exportOf(id)!);
	}
}

function importPass(mediaById: Map<string, Media>, repo: MediaRepository, onRestored: () => void) {
	return bootPasses({
		mediaById,
		mediaRepo: repo,
		jobs: {} as never,
		playlists: {} as never,
		store: {} as never,
		loudness: (() => null) as never,
		queued: () => [],
		scanLocalLibrary: async () => {},
		restored: onRestored,
		publish: () => {},
		roomSync: () => ({}) as ServerEvent,
		dispatch: () => {}
	}).find((t) => t.name === 'meta/ import + export')!;
}

it('says it has restored only once every exported song is back in the catalog', async () => {
	await exported('a', 'b');
	const mediaById = new Map<string, Media>();
	const seen: string[][] = [];
	const pass = importPass(
		mediaById,
		new MediaRepository(migratedDb()),
		() => void seen.push([...mediaById.keys()].sort())
	);
	await pass.run();
	expect(seen).toEqual([['a', 'b']]);
});

it('says so when the import throws too, so a failed import does not hold every miss at 503 for good', async () => {
	await exported('a');
	const mediaById = new Map<string, Media>();
	let restored = 0;
	const pass = importPass(mediaById, new MediaRepository(migratedDb()), () => void restored++);
	// The catalog refusing the row is the import failing mid-pass.
	mediaById.set = () => {
		throw new Error('catalog refused');
	};
	await expect(pass.run()).rejects.toThrow('catalog refused');
	expect(restored).toBe(1);
});

it('writes a file for a song the database has and meta/ lacks', async () => {
	const repo = new MediaRepository(migratedDb());
	repo.upsert(song('fresh'));
	await importPass(new Map(), repo, () => {}).run();
	expect(existsSync(join(root, 'fresh.json'))).toBe(true);
});
