// #3987: a worker that refused a job as an "unknown action" is not capable of it, so once the other capable worker
// leaves the job reads unservable and ends saying what to do, instead of sitting queued forever.
import { test, expect } from 'bun:test';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { leasedHub } from './leased-hub';
import { WorkerRegistry } from '$lib/server/jobs/registry';
import { JobRepository } from '$lib/server/jobs/repository';
import { AttemptLedger } from '$lib/server/jobs/attempts-repository';
import type { Media } from '$lib/contract';

const T0 = 1_700_000_000_000;

function setup() {
	const db = seedRows(migratedDb(), { media: ['m1'] });
	const attempts = new AttemptLedger(db);
	const jobs = new JobRepository(db, attempts);
	const registry = new WorkerRegistry();
	const m: Media = { id: 'm1', source: 'youtube', sourceRef: 'v', title: 'm1', durationSec: 200, stemStatus: 'none' };
	const t = { now: T0 };
	const hub = leasedHub({
		jobs,
		attempts,
		registry,
		mediaById: new Map([['m1', m]]),
		toWorker: () => {},
		broadcast: () => {},
		now: () => t.now,
		queueEntries: () => []
	});
	const hello = (workerId: string) =>
		hub.handle({ type: 'worker:hello', workerId, capabilities: ['align'], concurrency: 1, version: '1' });
	return { jobs, registry, hub, hello, t };
}

test('a job only its refusers could run is unservable, then fails asking for a worker update', () => {
	const { jobs, registry, hub, hello, t } = setup();
	hello('A');
	const job = jobs.enqueue('m1', 'align', 0, T0);
	hub.dispatch();
	expect(jobs.byId(job.id)!.workerId).toBe('A');
	hello('B');
	hub.handle({ type: 'job:reject', workerId: 'A', jobId: job.id, reason: 'unknown action: align' });
	expect(jobs.byId(job.id)!.workerId).toBe('B');

	// B leaves before taking it; A is still connected but has refused it.
	hub.workerLeft(() => registry.remove('B'), 'B');
	jobs.requeue(job.id, 0, T0, 'LEASE_EXPIRED'); // the reaper, once B's ack lease runs out
	hub.dispatch();
	expect(jobs.byId(job.id)!.status).toBe('queued');
	expect(hub.isUnservable(job.id)).toBe(true);

	t.now = T0 + 121_000;
	hub.dispatch();
	const after = jobs.byId(job.id)!;
	expect(after.status).toBe('failed');
	expect(after.error).toContain('update the worker');
});

test('a remake pinned to a worker that refused it is not held as if that worker were away', () => {
	const { jobs, hub, hello, t } = setup();
	hello('A');
	hello('B');
	const job = jobs.enqueue('m1', 'align', 0, T0, undefined, undefined, { workerId: 'A' });
	hub.dispatch();
	expect(jobs.byId(job.id)!.workerId).toBe('A');
	hub.handle({ type: 'job:reject', workerId: 'A', jobId: job.id, reason: 'unknown action: align' });
	hub.dispatch();
	expect(jobs.byId(job.id)!.status).toBe('queued');
	expect(hub.isUnservable(job.id)).toBe(true);

	t.now = T0 + 121_000;
	hub.dispatch();
	const after = jobs.byId(job.id)!;
	expect(after.status).toBe('failed');
	expect(after.error).toContain('update the worker');
});
