// #3668: saved workers offline for 30 days drop off A-07, once a day, never a connected one.
import { test, expect } from 'bun:test';
import { migratedDb } from '$lib/server/db/test-db';
import { dailyWorkerPrune, listWorkers, WORKER_OFFLINE_KEEP_MS } from '$lib/server/jobs/saved-workers';
import { SavedWorkers } from '$lib/server/jobs/saved-workers-repository';
import { workers } from '$lib/server/db/schema';
import { eq } from 'drizzle-orm';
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
	expect(saved.pruneOffline(T0 + 31 * DAY, (id) => id === 'online')).toBe(1);
	expect(ids(saved)).toEqual(['recent', 'online']);
});

test('with no worker connected, every one offline over 30 days is dropped (#5462)', () => {
	const saved = box();
	expect(saved.pruneOffline(T0 + 31 * DAY, () => false)).toBe(2);
	expect(ids(saved)).toEqual(['recent']);
});

test('a forgotten worker is left to its Undo window and purge', () => {
	const saved = box();
	saved.forget('old', T0 + 31 * DAY);
	expect(saved.pruneOffline(T0 + 31 * DAY, (id) => id === 'online')).toBe(0);
	expect(saved.restore('old')).toBe(true);
});

test('a worker connected through a crash (no left) keeps 30 days from the last tick it was live at', () => {
	const saved = new SavedWorkers(migratedDb());
	saved.seen(hello('pc'), T0);
	let clock = T0 + 31 * DAY;
	// Live at this tick: its hello is 31 days old, so the tick stamps it now.
	dailyWorkerPrune(
		saved,
		() => true,
		T0 + 30 * DAY,
		() => clock
	)();
	// Core crashes; the PC stays off. The new boot's ticks, a day after it and later.
	const tick = dailyWorkerPrune(
		saved,
		() => false,
		T0 + 32 * DAY,
		() => clock
	);
	clock = T0 + 33 * DAY;
	tick();
	expect(ids(saved)).toEqual(['pc']);
	clock = T0 + 31 * DAY + WORKER_OFFLINE_KEEP_MS - DAY;
	tick();
	expect(ids(saved)).toEqual(['pc']);
	clock += DAY;
	tick();
	expect(ids(saved)).toEqual([]);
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

test('a forgotten worker inside its Undo window is neither renamed nor reconfigured (#4786)', () => {
	const saved = box();
	saved.forget('old', T0 + DAY);
	expect(saved.rename('old', 'Den PC')).toBe(false);
	expect(saved.setSettings('old', { overrides: {}, off: ['fetch'] })).toBe(false);
	expect(saved.restore('old')).toBe(true);
	expect(saved.get('old')).toMatchObject({ name: 'old' });
	expect(saved.settings('old')?.off).toEqual([]);
});

test('a saved hello that does not parse leaves that row bare, not the whole list down (#4786)', () => {
	const db = migratedDb();
	const saved = new SavedWorkers(db);
	saved.seen(hello('ok'), T0);
	saved.seen(hello('bad'), T0);
	db.update(workers).set({ lastHello: '{"capabilities":' }).where(eq(workers.id, 'bad')).run();
	const rows = listWorkers(saved, { get: () => null }, new Set());
	expect(rows.map((w) => [w.id, w.machine.platform])).toEqual([
		['ok', 'unknown'],
		['bad', 'unknown']
	]);
	expect(() => saved.catalogued('bad', { aligners: [], asr: [] })).not.toThrow();
});
