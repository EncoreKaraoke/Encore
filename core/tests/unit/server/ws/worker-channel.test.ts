// ENC-API-151 (D-15, DL-BLD-35): a worker socket speaks for one id, bound at its first hello, and the
// box caps what a worker can make it hold: the id, the hello, and the saved rows.
import { test, expect, spyOn, afterEach } from 'bun:test';
import { migratedDb } from '$lib/server/db/test-db';
import { WorkerRegistry } from '$lib/server/jobs/registry';
import { SavedWorkers, WORKER_ROWS_MAX } from '$lib/server/jobs/saved-workers';
import { HELLO_MAX_BYTES } from '$lib/server/jobs/worker-hub';
import { createWorkerChannel } from '$lib/server/ws/worker';
import type { WorkerMessage } from '$lib/contract';

const T0 = 1_700_000_000_000;
let warn: ReturnType<typeof spyOn>;
afterEach(() => warn?.mockRestore());

function channel() {
	warn = spyOn(console, 'warn').mockImplementation(() => {});
	const handled: WorkerMessage[] = [];
	const app = {
		workers: new WorkerRegistry(),
		savedWorkers: new SavedWorkers(migratedDb()),
		now: () => T0,
		workerHub: { handle: (m: WorkerMessage) => void handled.push(m), workerLeft: (release: () => void) => release() }
	};
	const ch = createWorkerChannel(app as never);
	const socket = () => ({ data: {} as { workerId?: string }, send: () => {} });
	const send = (ws: ReturnType<typeof socket>, frame: unknown) => ch.message(ws as never, JSON.stringify(frame));
	const warned = () => warn.mock.calls.flat().join('\n');
	return { handled, send, socket, warned };
}

const hello = (workerId: string, extra: Record<string, unknown> = {}) => ({
	type: 'worker:hello',
	workerId,
	capabilities: ['fetch'],
	concurrency: 1,
	version: '1',
	...extra
});
const heartbeat = (workerId: string) => ({ type: 'worker:heartbeat', workerId, slotsFree: 1, runningJobIds: [] });

test('after a hello as A, a frame on the same socket claiming B is refused, logged, and changes nothing for B', () => {
	const { handled, send, socket, warned } = channel();
	const ws = socket();
	send(ws, hello('A'));
	send(ws, heartbeat('B'));
	send(ws, hello('B'));
	send(ws, { type: 'job:accept', workerId: 'B', jobId: 'j1' });
	send(ws, heartbeat('A'));
	expect(handled.map((m) => `${m.type}:${m.workerId}`)).toEqual(['worker:hello:A', 'worker:heartbeat:A']);
	expect(ws.data.workerId).toBe('A');
	expect(warned()).toContain('worker:heartbeat as B on a socket bound to A');
	expect(warned()).toContain('hello as B on a socket bound to A');
});

test('a frame before any hello is refused and logged', () => {
	const { handled, send, socket, warned } = channel();
	const ws = socket();
	send(ws, heartbeat('A'));
	expect(handled).toEqual([]);
	expect(ws.data.workerId).toBeUndefined();
	expect(warned()).toContain('worker:heartbeat before hello');
});

test('an id over 64 chars and a hello over 16 KB are dropped and logged; the box keeps running', () => {
	const { handled, send, socket, warned } = channel();
	send(socket(), hello('w'.repeat(65)));
	expect(warned()).toContain('workerId over 64 chars');
	const big = hello('big', { capabilities: Array.from({ length: 1000 }, (_, i) => `stems:model-${i}`) });
	expect(JSON.stringify(big).length).toBeGreaterThan(HELLO_MAX_BYTES);
	send(socket(), big);
	expect(warned()).toContain(`over ${HELLO_MAX_BYTES}`);
	expect(handled).toEqual([]);
	const ws = socket();
	send(ws, hello('w'.repeat(64)));
	expect(handled.map((m) => m.workerId)).toEqual(['w'.repeat(64)]);
});

test('the registry never holds more than 64 workers rows; a 65th new worker is not saved, known ones still update', () => {
	const saved = new SavedWorkers(migratedDb());
	const registry = new WorkerRegistry();
	const session = (id: string) => registry.hello(id, ['fetch'], 1, '1', T0);
	for (let i = 0; i < WORKER_ROWS_MAX; i++) expect(saved.seen(session(`w${i}`), T0)).toBe(true);
	expect(saved.seen(session('w64'), T0)).toBe(false);
	expect(saved.all()).toHaveLength(WORKER_ROWS_MAX);
	expect(saved.get('w64')).toBeNull();
	expect(saved.seen(session('w0'), T0 + 1)).toBe(true);
	expect(saved.get('w0')!.lastSeen).toBe(T0 + 1);
	saved.forget('w1');
	expect(saved.seen(session('w64'), T0)).toBe(true);
	expect(saved.all()).toHaveLength(WORKER_ROWS_MAX);
});
