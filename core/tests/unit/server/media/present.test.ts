// Core's check that every stem a worker reported can be served, before the song goes ready: asked again while
// an object store's read lags its write, bounded at 2 s, and never a refusal for a store that cannot answer.
import { describe, expect, test } from 'bun:test';
import { artifactsPresent, PRESENT_BOUND_MS } from '$lib/server/media/present';

/** A fake clock the check's pauses move, and a store whose answers are scripted per ref. */
function rig(answer: (ref: string, ask: number) => boolean | 'throw') {
	let t = 0;
	const asked = new Map<string, number>();
	const store = {
		exists: async (ref: string) => {
			const n = asked.get(ref) ?? 0;
			asked.set(ref, n + 1);
			const a = answer(ref, n);
			if (a === 'throw') throw new Error('store unreachable');
			return a;
		}
	};
	const opts = { now: () => t, sleep: async (ms: number) => void (t += ms) };
	return { store, opts, asked, elapsed: () => t };
}

describe('artifactsPresent', () => {
	test('every ref there at once: present, asked once each, no wait', async () => {
		const r = rig(() => true);
		expect(await artifactsPresent(r.store, ['derived/stems/a.flac', 'derived/stems/b.flac'], r.opts)).toBe('present');
		expect([...r.asked.values()]).toEqual([1, 1]);
		expect(r.elapsed()).toBe(0);
	});

	test('a ref the store shows a moment after the write: present, without failing the job', async () => {
		const r = rig((ref, ask) => ref !== 'derived/stems/b.flac' || ask >= 2);
		expect(await artifactsPresent(r.store, ['derived/stems/a.flac', 'derived/stems/b.flac'], r.opts)).toBe('present');
		expect(r.asked.get('derived/stems/a.flac')).toBe(1); // a found ref is not asked again
		expect(r.elapsed()).toBeLessThan(PRESENT_BOUND_MS);
	});

	test('a ref that never appears: missing, once the 2 s bound is spent and not before', async () => {
		const r = rig((ref) => ref !== 'derived/stems/b.flac');
		expect(await artifactsPresent(r.store, ['derived/stems/a.flac', 'derived/stems/b.flac'], r.opts)).toBe('missing');
		expect(r.elapsed()).toBe(PRESENT_BOUND_MS);
	});

	test('a store that throws until the bound: unknown, so nothing is refused for an outage', async () => {
		const r = rig(() => 'throw');
		expect(await artifactsPresent(r.store, ['derived/stems/a.flac'], r.opts)).toBe('unknown');
	});

	test('a store whose exists() never answers: unknown once the time left is spent, not held forever', async () => {
		const hung = { exists: () => new Promise<boolean>(() => {}) };
		const start = performance.now();
		expect(await artifactsPresent(hung, ['derived/stems/a.flac'], { boundMs: 0 })).toBe('unknown');
		// Bound 0: one ask, cut off at the 250 ms floor the ask at the bound gets.
		expect(performance.now() - start).toBeLessThan(1_000);
	});

	test('no refs, and empty ones: present', async () => {
		const r = rig(() => false);
		expect(await artifactsPresent(r.store, [undefined, ''], r.opts)).toBe('present');
		expect(r.asked.size).toBe(0);
	});
});
