// #3668: saved workers offline for 30 days drop off A-07, once a day, never a connected one.
import { test, expect } from 'bun:test';
import { migratedDb } from '$lib/server/db/test-db';
import { dailyWorkerPrune, SavedWorkers, WORKER_OFFLINE_KEEP_MS } from '$lib/server/jobs/saved-workers';
import type { WorkerSession } from '$lib/server/jobs/registry';

const DAY = 86_400_000;
const T0 = 1_700_000_000_000;
const hello = (workerId: string) => ({ workerId, capabilities: [], version: '1' }) as unknown as WorkerSession;

function box() {
	const saved = new SavedWorkers(migratedDb());
	saved.seen(hello('old'), T0);
	saved.seen(hello('recent'), T0 + 20 * DAY);
	saved.seen(hello('online'), T0);
	return saved;
}
const ids = (saved: SavedWorkers) => saved.all().map((w) => w.id);

test('a worker offline over 30 days is dropped; a recent or connected one is kept', () => {
	const saved = box();
	const now = T0 + 31 * DAY;
	expect(saved.pruneOffline(now - WORKER_OFFLINE_KEEP_MS, (id) => id === 'online')).toBe(1);
	expect(ids(saved)).toEqual(['recent', 'online']);
});

test('the prune runs at most once a day, the first a day after boot', () => {
	const saved = box();
	let clock = T0 + 40 * DAY;
	const tick = dailyWorkerPrune(
		saved,
		() => false,
		clock,
		() => clock
	);
	tick();
	expect(ids(saved)).toHaveLength(3);
	clock += DAY;
	tick();
	expect(ids(saved)).toEqual(['recent']);
	saved.seen(hello('back'), T0);
	clock += DAY - 1;
	tick();
	expect(ids(saved)).toEqual(['recent', 'back']);
	clock += 1;
	tick();
	expect(ids(saved)).toEqual(['recent']);
});
