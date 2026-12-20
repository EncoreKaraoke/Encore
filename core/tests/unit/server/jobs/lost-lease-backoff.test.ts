// #4786: a lost lease backs off like a retryable failure, so a job that crashes its worker cannot spend all its
// attempts within seconds of reconnects; the wait is capped. #4785: a retried failure's reason is kept on the attempt
// it ends. #4786: a job cancelled while queued leaves no hub tracking behind once the queue is empty.
import { test, expect } from 'bun:test';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { RETRY_BACKOFF_MS, RETRY_BACKOFF_MAX_MS } from '$lib/server/jobs/worker-dispatch';
import { leasedHub } from './leased-hub';
import { WorkerRegistry } from '$lib/server/jobs/registry';
import { JobRepository } from '$lib/server/jobs/repository';
import { AttemptLedger } from '$lib/server/jobs/attempts-repository';
import { JobReaper } from '$lib/server/jobs/reaper';
import { DEFAULT_LEASE_CONFIG } from '$lib/server/jobs/leases';
import { requiredCapability } from '$lib/server/jobs/dispatch';
import type { Media } from '$lib/contract';

const T0 = 1_700_000_000_000;
const media: Media = {
	id: 'm1',
	source: 'youtube',
	sourceRef: 'v1',
	title: 'm1',
	durationSec: 200,
	stemStatus: 'none'
};

function rig() {
	const db = seedRows(migratedDb(), { media: ['m1'] });
	const attempts = new AttemptLedger(db);
	const jobs = new JobRepository(db, attempts);
	const clock = { now: T0 };
	const hub = leasedHub({
		jobs,
		attempts,
		registry: new WorkerRegistry(),
		mediaById: new Map([['m1', media]]),
		toWorker: () => {},
		broadcast: () => {},
		now: () => clock.now,
		queueEntries: () => []
	});
	const reaper = new JobReaper(jobs, {
		now: () => clock.now,
		onRequeued: (id, spent) => hub.backOff(id, spent),
		onReaped: () => hub.dispatch()
	});
	const hello = () =>
		hub.handle({
			type: 'worker:hello',
			workerId: 'w1',
			capabilities: [requiredCapability('stems')],
			concurrency: 1,
			version: '1'
		});
	return { jobs, attempts, hub, reaper, clock, hello };
}

test('a progress lease the reaper ends is offered again only after its backoff', () => {
	const r = rig();
	const job = r.jobs.enqueue('m1', 'stems', 0, T0);
	r.hello();
	r.hub.handle({ type: 'job:accept', workerId: 'w1', jobId: job.id });
	// The worker died mid-job: past the progress lease, the reaper requeues it with an attempt spent.
	const lost = T0 + DEFAULT_LEASE_CONFIG.progressLeaseMs + 1;
	r.clock.now = lost;
	r.reaper.tick();
	expect(r.jobs.byId(job.id)).toMatchObject({ status: 'queued', attempts: 1 });
	// The worker restarted and reports its slot free.
	r.hub.handle({ type: 'worker:heartbeat', workerId: 'w1', slotsFree: 1, runningJobIds: [] });
	r.clock.now = lost + RETRY_BACKOFF_MS - 1;
	r.hub.dispatch();
	expect(r.jobs.byId(job.id)!.status).toBe('queued');
	r.clock.now = lost + RETRY_BACKOFF_MS;
	r.hub.dispatch();
	expect(r.jobs.byId(job.id)!.status).toBe('assigned');
});

test("a reconnecting worker's hello takes back an unaccepted offer and backs it off", () => {
	const r = rig();
	const job = r.jobs.enqueue('m1', 'stems', 0, T0);
	r.hello(); // offered, never accepted: the worker crashed
	expect(r.jobs.byId(job.id)!.status).toBe('assigned');
	r.hello(); // it comes back at once
	expect(r.jobs.byId(job.id)).toMatchObject({ status: 'queued', attempts: 1 });
	r.clock.now = T0 + RETRY_BACKOFF_MS;
	r.hub.dispatch();
	expect(r.jobs.byId(job.id)!.status).toBe('assigned');
});

test('the backoff is capped', () => {
	const r = rig();
	const job = r.jobs.enqueue('m1', 'stems', 0, T0);
	r.hub.backOff(job.id, 1_000);
	r.hello();
	r.clock.now = T0 + RETRY_BACKOFF_MAX_MS - 1;
	r.hub.dispatch();
	expect(r.jobs.byId(job.id)!.status).toBe('queued');
	r.clock.now = T0 + RETRY_BACKOFF_MAX_MS;
	r.hub.dispatch();
	expect(r.jobs.byId(job.id)!.status).toBe('assigned');
});

test("a retried failure's reason is kept on the attempt it ends, and not on the queued job", () => {
	const r = rig();
	const job = r.jobs.enqueue('m1', 'stems', 0, T0);
	r.hello();
	r.hub.handle({ type: 'job:accept', workerId: 'w1', jobId: job.id });
	r.hub.handle({
		type: 'job:failed',
		workerId: 'w1',
		jobId: job.id,
		error: 'HTTP 429 from the source',
		retryable: true
	});
	const rows = r.attempts.byMedia('m1');
	expect(rows.find((a) => a.outcome === 'abandoned')?.error).toBe('HTTP 429 from the source');
	expect(r.jobs.byId(job.id)).toMatchObject({ status: 'queued', error: null });
});

test('a job cancelled while unservable leaves no stamp once the queue is empty', () => {
	const r = rig();
	const job = r.jobs.enqueue('m1', 'align', 0, T0); // no worker can run align
	r.hello();
	expect(r.hub.isUnservable(job.id)).toBe(true);
	r.jobs.cancel(job.id, T0); // the guest removed the song: the hub is not told
	r.hub.dispatch(); // nothing is queued now
	expect(r.hub.isUnservable(job.id)).toBe(false);
});
