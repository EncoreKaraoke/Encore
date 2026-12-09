// #3451: the boot sidecar restore says when it has put back every song it will, so a song read that misses before
// then answers `503 starting`, not `404`. Through the real pass against sidecars on disk.
import { afterEach, beforeEach, expect, it } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Media, ServerEvent } from '$lib/contract';
import { bootPasses } from '$lib/server/boot-passes';
import { sidecarFromMedia, writeSidecar } from '$lib/server/media/sidecar';

let root: string;
let before: string | undefined;
beforeEach(() => {
	before = process.env.MEDIA_DIR;
	root = mkdtempSync(join(tmpdir(), 'encore-boot-'));
	process.env.MEDIA_DIR = root;
});
afterEach(() => {
	if (before === undefined) delete process.env.MEDIA_DIR;
	else process.env.MEDIA_DIR = before;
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

function restorePass(mediaById: Map<string, Media>, onRestored: () => void) {
	return bootPasses({
		mediaById,
		mediaRepo: { indexRow: () => {}, all: () => [...mediaById.values()] } as never,
		jobs: {} as never,
		playlists: {} as never,
		loudness: (() => null) as never,
		queued: { entries: [], playback: null } as never,
		scanLocalLibrary: async () => {},
		restored: onRestored,
		publish: () => {},
		roomSync: () => ({}) as ServerEvent,
		dispatch: () => {}
	}).find((t) => t.name === 'sidecar restore + backfill')!;
}

it('says it has restored only once every sidecar song is back in the catalog', async () => {
	await writeSidecar(sidecarFromMedia(song('a'), 0));
	await writeSidecar(sidecarFromMedia(song('b'), 0));
	const mediaById = new Map<string, Media>();
	const seen: string[][] = [];
	const pass = restorePass(mediaById, () => void seen.push([...mediaById.keys()].sort()));
	await pass.run();
	expect(seen).toEqual([['a', 'b']]);
});

it('says so when the restore throws too, so a failed restore does not hold every miss at 503 for good', async () => {
	await writeSidecar(sidecarFromMedia(song('a'), 0));
	const mediaById = new Map<string, Media>();
	let restored = 0;
	const pass = restorePass(mediaById, () => void restored++);
	// The catalog refusing the row is the restore failing mid-pass.
	mediaById.set = () => {
		throw new Error('catalog refused');
	};
	await expect(pass.run()).rejects.toThrow('catalog refused');
	expect(restored).toBe(1);
});
