// #4246: the space check sized every file of every ready song once a minute (about 40 stats a song), which was 92% of
// a quiet room's CPU on a 60-song library and grows with it. The library's sizes only change when the library does.
import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Media } from '$lib/contract';
import type { ChecksDeps } from '$lib/server/checks/deps';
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
		media: { listReady: () => ready, librariesById: () => new Map() },
		mediaStore: { size: async () => (sized++, 50e6) }
	} as unknown as ChecksDeps;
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

test('a cap change sizes the library again', async () => {
	const lib = library('a', 'b');
	const cap = process.env.ENCORE_MEDIA_MAX_GB;
	try {
		await space(lib.app);
		const once = lib.sized();
		process.env.ENCORE_MEDIA_MAX_GB = '50';
		await space(lib.app);
		expect(lib.sized(), 'cap set: sized again').toBeGreaterThan(once);
	} finally {
		if (cap === undefined) delete process.env.ENCORE_MEDIA_MAX_GB;
		else process.env.ENCORE_MEDIA_MAX_GB = cap;
	}
});

test('an unchanged library is sized again after 10 minutes, for files that changed with no song changing', async () => {
	const lib = library('a', 'b');
	await space(lib.app);
	const once = lib.sized();
	lib.later(10 * 60_000 - 1);
	await space(lib.app);
	expect(lib.sized(), 'just under 10 min: the last sizing').toBe(once);
	lib.later(1);
	await space(lib.app);
	expect(lib.sized(), 'at 10 min: sized again').toBeGreaterThan(once);
});
