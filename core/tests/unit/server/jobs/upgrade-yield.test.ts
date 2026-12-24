// #6015: a background `stems-upgrade` never holds a slot a live pick is waiting for. It gives way (YIELD), its attempt
// unspent, and the worker's heartbeat once it has stopped lets the live job in ahead of it.
import { expect, test } from 'bun:test';
import type { Media, WorkerCommand } from '$lib/contract';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { AttemptLedger } from '$lib/server/jobs/attempts-repository';
import { WorkerRegistry } from '$lib/server/jobs/registry';
import { JobRepository } from '$lib/server/jobs/repository';
import { YIELD_BACKOFF_MS } from '$lib/server/jobs/worker-dispatch';
import { leasedHub } from './leased-hub';

const T0 = 1_700_000_000_000;

function hub(now: () => number = () => T0) {
	const db = seedRows(migratedDb(), { media: ['m1', 'm2'] });
	const attempts = new AttemptLedger(db);
	const jobs = new JobRepository(db, attempts);
	const registry = new WorkerRegistry();
	const song = (id: string): Media => ({
		id,
		source: 'youtube',
		sourceRef: 'v-' + id,
		title: id,
		durationSec: 200,
		stemStatus: 'none'
	});
	const sent: { workerId: string; cmd: WorkerCommand }[] = [];
	const h = leasedHub({
		jobs,
		attempts,
		registry,
		mediaById: new Map(['m1', 'm2'].map((id) => [id, song(id)])),
		toWorker: (workerId, cmd) => sent.push({ workerId, cmd }),
		broadcast: () => {},
		onMediaReady: () => {},
		now,
		queueEntries: () => []
	});
	const of = (type: string) =>
		sent.filter((s) => s.cmd.type === type).map((s) => s.cmd as { type: string; jobId: string; reason?: string });
	const beat = (running: string[]) =>
		h.handle({
			type: 'worker:heartbeat',
			workerId: 'w1',
			slotsFree: 1,
			runningJobIds: running,
			lanesFree: { fetch: 1, compute: 1 }
		});
	const hello = (caps: string[]) =>
		h.handle({
			type: 'worker:hello',
			workerId: 'w1',
			capabilities: caps,
			concurrency: 1,
			version: '1',
			lanes: { fetch: 1, compute: 1 }
		});
	return { hub: h, jobs, of, hello, beat };
}

test('a live pick takes the slot of the upgrade running on a full worker, which goes back to the queue', () => {
	const { hub: h, jobs, of, hello, beat } = hub();
	const up = jobs.enqueue('m1', 'stems-upgrade', 9, T0);
	hello(['stems', 'stems:melband', 'align']);
	h.handle({ type: 'job:accept', workerId: 'w1', jobId: up.id });
	const pick = jobs.enqueue('m2', 'stems', 0, T0);
	h.dispatch();
	expect([jobs.byId(up.id)!.status, jobs.byId(up.id)!.attempts]).toEqual(['queued', 0]);
	expect(of('job:revoked')).toEqual([{ type: 'job:revoked', jobId: up.id, reason: 'gave way to a pick' }]);
	// Its slot is the worker's until it says it has stopped.
	expect(of('job:assign').map((a) => a.jobId)).toEqual([up.id]);
	beat([]);
	h.dispatch();
	expect(of('job:assign').map((a) => a.jobId)).toEqual([up.id, pick.id]);
	expect(jobs.byId(up.id)!.status).toBe('queued');
});

test('a yielded upgrade waits a backoff before it is offered again, so steady picks cannot churn it', () => {
	let now = T0;
	const { hub: h, jobs, of, hello, beat } = hub(() => now);
	const up = jobs.enqueue('m1', 'stems-upgrade', 9, T0);
	hello(['stems', 'stems:melband']);
	h.handle({ type: 'job:accept', workerId: 'w1', jobId: up.id });
	const pick = jobs.enqueue('m2', 'stems', 0, T0);
	h.dispatch();
	expect(jobs.byId(up.id)!.status).toBe('queued');
	// The pick ends; the worker is idle again well before the backoff is over.
	jobs.cancel(pick.id, T0);
	beat([]);
	const offers = () => of('job:assign').filter((a) => a.jobId === up.id).length;
	now = T0 + YIELD_BACKOFF_MS - 1;
	h.dispatch();
	expect(offers()).toBe(1);
	now = T0 + YIELD_BACKOFF_MS;
	h.dispatch();
	expect(offers()).toBe(2);
});

test('a worker with a free slot takes the live pick, and the upgrade running beside it gives way', () => {
	const { hub: h, jobs, of, beat } = hub();
	const up = jobs.enqueue('m1', 'stems-upgrade', 9, T0);
	h.handle({
		type: 'worker:hello',
		workerId: 'w1',
		capabilities: ['stems', 'stems:melband'],
		concurrency: 2,
		version: '1',
		lanes: { fetch: 1, compute: 2 }
	});
	h.handle({ type: 'job:accept', workerId: 'w1', jobId: up.id });
	const pick = jobs.enqueue('m2', 'stems', 0, T0);
	h.dispatch();
	expect(of('job:assign').map((a) => a.jobId)).toEqual([up.id, pick.id]);
	expect(jobs.byId(up.id)!.status).toBe('queued');
	// While the pick runs, the upgrade is not offered the slot it left.
	beat([pick.id]);
	h.dispatch();
	expect(of('job:assign').map((a) => a.jobId)).toEqual([up.id, pick.id]);
});

test('an upgrade keeps its slot when the waiting job could not run on that worker anyway', () => {
	const { hub: h, jobs, of, hello } = hub();
	const up = jobs.enqueue('m1', 'stems-upgrade', 9, T0);
	hello(['stems', 'stems:melband']);
	h.handle({ type: 'job:accept', workerId: 'w1', jobId: up.id });
	jobs.enqueue('m2', 'align', 0, T0);
	h.dispatch();
	expect(jobs.byId(up.id)!.status).toBe('running');
	expect(of('job:revoked')).toEqual([]);
});
