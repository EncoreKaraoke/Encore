// #4134: a worker's hello names the wire revision it speaks. An older one is told apart, warned about once and shown
// on A-07, never refused. And the build's version: stamped, else described, else `dev`.
import { afterAll, afterEach, expect, spyOn, test } from 'bun:test';
import { PROTOCOL, type WorkerCommand } from '$lib/contract';
import { versionOf } from '$lib/server/release-version';
import { migratedDb } from '$lib/server/db/test-db';
import { AttemptLedger } from '$lib/server/jobs/attempts-repository';
import { WorkerRegistry } from '$lib/server/jobs/registry';
import { JobRepository } from '$lib/server/jobs/repository';
import { listWorkers } from '$lib/server/jobs/saved-workers';
import { SavedWorkers } from '$lib/server/jobs/saved-workers-repository';
import { WorkerHub } from '$lib/server/jobs/worker-hub';

// Restored after: bun runs every file in one process, and another file's spy counts its own calls.
const warn = spyOn(console, 'warn').mockImplementation(() => {});
const log = spyOn(console, 'log').mockImplementation(() => {});
afterEach(() => warn.mockClear());
afterAll(() => {
	warn.mockRestore();
	log.mockRestore();
});

function box() {
	const db = migratedDb();
	const attempts = new AttemptLedger(db);
	const registry = new WorkerRegistry();
	const savedWorkers = new SavedWorkers(db);
	const sent: { workerId: string; cmd: WorkerCommand }[] = [];
	const hub = new WorkerHub({
		jobs: new JobRepository(db, attempts),
		attempts,
		registry,
		savedWorkers,
		mediaById: new Map(),
		toWorker: (workerId, cmd) => sent.push({ workerId, cmd }),
		broadcast: () => {},
		onMediaReady: () => {},
		now: () => 1_700_000_000_000,
		queueEntries: () => []
	});
	const hello = (workerId: string, protocol?: unknown) =>
		hub.handle({
			type: 'worker:hello',
			workerId,
			capabilities: ['stems'],
			concurrency: 1,
			version: 'v0.2.0',
			...(protocol === undefined ? {} : { protocol })
		} as never);
	const view = (id: string) => listWorkers(savedWorkers, registry, new Set()).find((w) => w.id === id)!;
	const older = () => warn.mock.calls.filter(([line]) => String(line).includes('older than core'));
	return { hello, registry, sent, view, older };
}

test("a worker on core's protocol is current: no warning, no badge", () => {
	const { hello, registry, view, older } = box();
	hello('w1', PROTOCOL);
	expect(registry.get('w1')!.protocol).toBe(PROTOCOL);
	expect(older()).toEqual([]);
	expect(view('w1').outdated).toBeUndefined();
});

test('a worker that predates the field is older: welcomed all the same, warned about once, badged on A-07', () => {
	const { hello, registry, sent, view, older } = box();
	hello('w1');
	hello('w1'); // a reconnect is not logged again
	expect(registry.get('w1')!.protocol).toBe(0);
	expect(sent.filter((s) => s.cmd.type === 'worker:welcome')).toHaveLength(2);
	expect(older()).toHaveLength(1);
	expect(String(older()[0]![0])).toContain(`worker w1 speaks protocol 0, older than core's ${PROTOCOL}`);
	expect(view('w1').outdated).toBe(true);
});

test('a protocol that is no whole number counts as 0', () => {
	const { hello, registry } = box();
	for (const [id, p] of [
		['a', '1'],
		['b', 1.5],
		['c', -1]
	] as const) {
		hello(id, p);
		expect(registry.get(id)!.protocol).toBe(0);
	}
});

test('the version is the stamped one, else the described one, else dev', () => {
	const described = () => 'v0.2.0-148-gef83168';
	expect(versionOf('v0.3.0', described)).toBe('v0.3.0');
	expect(versionOf(' v0.3.0\n', described)).toBe('v0.3.0');
	expect(versionOf(undefined, described)).toBe('v0.2.0-148-gef83168');
	// Not a version (a line break could forge a log line): the described one stands.
	expect(versionOf('v1\nfake', described)).toBe('v0.2.0-148-gef83168');
	expect(versionOf('', () => null)).toBe('dev');
	expect(versionOf('', () => 'fatal: no names found')).toBe('dev');
});
