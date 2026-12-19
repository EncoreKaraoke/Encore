// #3808: a throw on a socket frame or a room timer is logged and the party carries on. Nothing else catches it: core
// has no `uncaughtException` handler, so one SQLITE_BUSY in a beat tick used to stop the server mid-song.
import { afterAll, afterEach, expect, spyOn, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { guarded } from '$lib/server/guarded';
import { AttemptLedger } from '$lib/server/jobs/attempts-repository';
import { WorkerRegistry } from '$lib/server/jobs/registry';
import { JobRepository } from '$lib/server/jobs/repository';
import { SavedWorkers } from '$lib/server/jobs/saved-workers-repository';
import { leasedHub } from './jobs/leased-hub';
import { createWorkerChannel } from '$lib/server/ws/worker';
import type { Media } from '$lib/contract';

// getApp() opens DATA_DIR: a temp one, never the checkout's ./data.
const envBefore = process.env.DATA_DIR;
const dataDir = mkdtempSync(join(tmpdir(), 'enc-guards-'));
process.env.DATA_DIR = dataDir;
(await import('./own-app')).ownApp();
afterAll(() => {
	if (envBefore === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore;
	rmSync(dataDir, { recursive: true, force: true });
});

const T0 = 1_700_000_000_000;
const spies: { mockRestore(): void }[] = [];
afterEach(() => spies.splice(0).forEach((s) => s.mockRestore()));
/** Every console.error and console.warn line, joined, so a test reads what was logged. */
function logged() {
	const err = spyOn(console, 'error').mockImplementation(() => {});
	const warn = spyOn(console, 'warn').mockImplementation(() => {});
	spies.push(err, warn);
	return () => [...err.mock.calls, ...warn.mock.calls].map((c) => c.map(String).join(' ')).join('\n');
}

test('guarded logs a throw under its label and returns, so the caller carries on', () => {
	const lines = logged();
	const run = guarded('room:beat', () => {
		throw new Error('SQLITE_BUSY: database is locked');
	});
	expect(() => run()).not.toThrow();
	expect(lines()).toContain('[room:beat]');
	expect(lines()).toContain('SQLITE_BUSY');
});

function workerChannel(handle: () => void) {
	const app = {
		workers: new WorkerRegistry(),
		savedWorkers: new SavedWorkers(migratedDb()),
		now: () => T0,
		workerHub: { handle, workerLeft: (release: () => void) => release() }
	};
	const ch = createWorkerChannel(app as never);
	const ws = { data: {} as { workerId?: string }, send: () => {} };
	return (frame: string) => ch.message(ws as never, frame);
}
const hello = JSON.stringify({
	type: 'worker:hello',
	workerId: 'w1',
	capabilities: ['stems'],
	concurrency: 1,
	version: '1'
});

test("a worker frame the hub throws on is logged, and the socket's next frame is still heard", () => {
	const lines = logged();
	let calls = 0;
	const send = workerChannel(() => {
		calls += 1;
		if (calls === 1) throw new Error('SQLITE_FULL: database or disk is full');
	});
	expect(() => send(hello)).not.toThrow();
	send(hello);
	expect(calls).toBe(2);
	expect(lines()).toContain('SQLITE_FULL');
});

test('a worker frame that is not JSON is refused and logged, not dropped in silence', () => {
	const lines = logged();
	const send = workerChannel(() => {});
	send('{not json');
	expect(lines()).toContain('[worker-ws] refused a frame: not JSON');
});

const media = (id: string): Media => ({
	id,
	source: 'youtube',
	sourceRef: 'vid-' + id,
	title: id,
	durationSec: 200,
	stemStatus: 'none'
});

test('a completion that throws after its instrumental is measured is logged, not an unhandled rejection', async () => {
	const lines = logged();
	const unhandled: unknown[] = [];
	const onUnhandled = (why: unknown) => void unhandled.push(why);
	process.on('unhandledRejection', onUnhandled);
	try {
		const db = seedRows(migratedDb(), { media: ['m1'] });
		const attempts = new AttemptLedger(db);
		const jobs = new JobRepository(db, attempts);
		const hub = leasedHub({
			queueEntries: () => [],
			jobs,
			attempts,
			registry: new WorkerRegistry(),
			mediaById: new Map([['m1', media('m1')]]),
			toWorker: () => {},
			broadcast: () => {},
			onMediaReady: () => {
				throw new Error('SQLITE_BUSY: database is locked');
			},
			now: () => T0,
			verifyInstrumental: async () => 'audible'
		});
		const job = jobs.enqueue('m1', 'stems', 0, T0);
		hub.handle({ type: 'worker:hello', workerId: 'w1', capabilities: ['stems'], concurrency: 1, version: '1' });
		hub.handle({ type: 'job:accept', workerId: 'w1', jobId: job.id });
		hub.handle({
			type: 'job:complete',
			workerId: 'w1',
			jobId: job.id,
			mediaUri: 'media/m1-instrumental.mp3',
			artifacts: { stems: { instrumental: 'derived/stems/m1-instrumental.wav' } }
		});
		for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
		expect(unhandled).toEqual([]);
		expect(lines()).toContain('SQLITE_BUSY');
	} finally {
		process.off('unhandledRejection', onUnhandled);
	}
});

test("the room's timers log a throw and keep ticking, and a timer's broadcast only reads", async () => {
	const lines = logged();
	const { getApp } = await import('$lib/server/app');
	const { createTvChannel } = await import('$lib/server/ws/tv');
	const { createRoomChannel } = await import('$lib/server/ws/room');
	const app = getApp();
	const room = createRoomChannel(app, createTvChannel(app));
	const ticks: (() => void)[] = [];
	const interval = spyOn(globalThis, 'setInterval').mockImplementation(((fn: () => void) => {
		ticks.push(fn);
		return { unref() {} };
	}) as never);
	spies.push(interval);
	room.bind({} as never);
	interval.mockRestore();
	const tick = spyOn(app.phases, 'tick').mockImplementation(() => {
		throw new Error('SQLITE_BUSY: database is locked');
	});
	spies.push(tick);
	expect(ticks.length).toBeGreaterThan(0);
	for (const fn of ticks) expect(() => fn()).not.toThrow();
	expect(tick).toHaveBeenCalled();
	expect(lines()).toContain('SQLITE_BUSY');
	// A broadcast is a read of the room: the D-39 settle (it writes the room's row) runs where the line changes, so
	// a timer's broadcast over a One more song whose turn has left the line writes nothing.
	const asker = app.singers.create('Asker', 1, app.now(), app.activeRoomId);
	app.rooms.setEndAfter(app.activeRoomId, { turnId: 'gone', bySingerId: asker.id, at: app.now() });
	const wrote = [spyOn(app.rooms, 'setEndAfter'), spyOn(app.rooms, 'setEndedAt')];
	spies.push(...wrote);
	room.broadcast(null);
	for (const write of wrote) expect(write).not.toHaveBeenCalled();
	// A published event is the line changing: it settles first, and with nothing waiting the night ends at once.
	app.publish?.({ type: 'singer:presence', online: [], away: [] });
	expect(app.rooms.endAfter(app.activeRoomId)).toBeNull();
	expect(wrote.some((write) => write.mock.calls.length > 0)).toBe(true);
});
