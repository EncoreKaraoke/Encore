/*
 * THE BOOT PASSES LET PHONES AND THE TV IN ON A LARGE LIBRARY (#1297).
 *
 * With a retention cap set, the boot eviction pass counts every ready song's bytes. Counted in one synchronous map,
 * 3,000 songs held the event loop for 28 s, and every request waited behind it. The meta/ import before it writes one
 * SQLite row per song the same way. This boots core on 3,000 made songs under a cap they overflow, asks /health every
 * 50 ms from boot until the eviction pass logs what it evicted, and requires every answer to come back quickly.
 *
 * Repeat it with `--workers=1`: `--repeat-each` gives each copy its own worker, so with more than one worker two
 * boots run side by side and break the one-at-a-time rule below.
 */
import { test, expect } from '../../world/fixtures';

// One at a time: two 3,000-song boots side by side starve each other and the 500 ms bar fails on load, not on code.
test.describe.configure({ mode: 'serial' });

// About 1.5 MB of derived files (seedMadeLibrary), which the 0.001 GB cap overflows.
test.use({ madeSongs: [3000, { scope: 'test' }], coreEnv: { ENCORE_MEDIA_MAX_GB: '0.001' } });

test('a request is answered within 500 ms all through the boot eviction pass on 3,000 songs', async ({ world }) => {
	test.setTimeout(180_000);
	const evicted = /retention: evicted derived artifacts for (\d+) songs/;
	const waits: number[] = [];
	const deadline = Date.now() + 150_000;
	while (!evicted.test(world.core.log()) && Date.now() < deadline) {
		const t0 = Date.now();
		const res = await fetch(`${world.baseURL}/health`);
		expect(res.ok).toBe(true);
		waits.push(Date.now() - t0);
		await new Promise((r) => setTimeout(r, 50));
	}
	const done = evicted.exec(world.core.log());
	expect(done, 'the eviction pass never finished').not.toBeNull();
	expect(Number(done![1]), 'the cap evicted nothing, so the pass did not count the library').toBeGreaterThan(0);
	expect(waits.length, 'no request reached core while the pass ran').toBeGreaterThan(5);
	console.log(`[p-eviction] ${waits.length} answers through boot, slowest ${Math.max(...waits)} ms`);
	expect(Math.max(...waits), `slowest of ${waits.length} answers`).toBeLessThan(500);
});
