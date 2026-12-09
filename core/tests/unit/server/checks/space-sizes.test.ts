// #4246: the space check sized every file of every ready song once a minute (about 40 stats a song), which was 92% of
// a quiet room's CPU on a 60-song library and grows with it. The library's sizes only change when the library does.
import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Media } from '$lib/contract';
import type { EncoreApp } from '$lib/server/app';
import { space } from '$lib/server/checks/facts';

const dir = mkdtempSync(join(tmpdir(), 'space-sizes-'));
const before = process.env.MEDIA_DIR;
process.env.MEDIA_DIR = dir;
afterAll(() => {
	if (before === undefined) delete process.env.MEDIA_DIR;
	else process.env.MEDIA_DIR = before;
	rmSync(dir, { recursive: true, force: true });
});

const song = (id: string): Media => ({
	id,
	source: 'youtube',
	sourceRef: `vid-${id}`,
	title: id,
	durationSec: 200,
	stemStatus: 'ready',
	instrumentalRef: `${id}/instrumental.flac`,
	lyricsStatus: 'ready'
});

function library(...ids: string[]) {
	let ready = ids.map(song);
	let now = 1_700_000_000_000;
	let sized = 0;
	const app = {
		now: () => now,
		media: { listReady: () => ready },
		mediaStore: { size: async () => (sized++, 50e6) }
	} as unknown as EncoreApp;
	return {
		app,
		sized: () => sized,
		later: (ms: number) => (now += ms),
		set: (...next: string[]) => (ready = next.map(song))
	};
}

test('the library is sized again only when it changed', async () => {
	const lib = library('a', 'b', 'c');
	const first = await space(lib.app);
	const once = lib.sized();
	expect(once).toBeGreaterThan(0);
	lib.later(60_000);
	const again = await space(lib.app);
	expect(lib.sized(), 'same library: no file sized').toBe(once);
	expect(again?.songs).toBe(first?.songs);

	lib.set('a', 'b', 'c', 'd');
	await space(lib.app);
	expect(lib.sized(), 'a new song: sized again').toBeGreaterThan(once);
});
