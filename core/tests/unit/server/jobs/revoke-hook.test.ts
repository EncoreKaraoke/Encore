// #3845: every path that takes a held job from its worker tells that worker, through the one revoke hook the
// WorkerHub wires on the repository. A worker's own report (its fail, its reject) sends it nothing back.
import { test, expect } from 'bun:test';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { WorkerHub } from '$lib/server/jobs/worker-hub';
import { RETRY_BACKOFF_MS } from '$lib/server/jobs/worker-dispatch';
import { WorkerRegistry } from '$lib/server/jobs/registry';
import { JobRepository } from '$lib/server/jobs/repository';
import { JobReaper } from '$lib/server/jobs/reaper';
import { retimeLyrics } from '$lib/server/jobs/process';
import { AuthoritativeState } from '$lib/server/state/store';
import { PROTOCOL, type JobType, type Media, type WorkerCommand } from '$lib/contract';

const T0 = 1_700_000_000_000;
const DAY = 86_400_000;

function harness() {
	const jobs = new JobRepository(seedRows(migratedDb(), { media: ['m1'] }));
	const m1: Media = { id: 'm1', source: 'youtube', sourceRef: 'v', title: 'm1', durationSec: 200, stemStatus: 'ready' };
	const sent: { workerId: string; cmd: WorkerCommand }[] = [];
	let clock = T0;
	const hub = new WorkerHub({
		jobs,
		registry: new WorkerRegistry(),
		mediaById: new Map([['m1', m1]]),
		toWorker: (workerId, cmd) => sent.push({ workerId, cmd }),
		broadcast: () => {},
		now: () => clock,
		queueEntries: () => []
	});
	const reaper = new JobReaper(jobs, { now: () => clock });
	/** A `jobType` job on m1, assigned to w1, and accepted unless `accept` is false. */
	const held = (jobType: JobType, accept = true) => {
		const job = jobs.enqueue('m1', jobType, 0, clock);
		hub.handle({
			type: 'worker:hello',
			workerId: 'w1',
			capabilities: [jobType],
			concurrency: 1,
			version: '1',
			protocol: PROTOCOL
		});
		if (accept) hub.handle({ type: 'job:accept', workerId: 'w1', jobId: job.id });
		sent.length = 0;
		return job.id;
	};
	return { jobs, hub, reaper, m1, sent, held, setClock: (t: number) => (clock = t) };
}

const toW1 = (sent: { workerId: string; cmd: WorkerCommand }[]) =>
	sent.filter((s) => s.cmd.type === 'job:cancel' || s.cmd.type === 'job:revoked').map((s) => [s.workerId, s.cmd]);

test('a lyrics re-time during a running align tells the worker to stop it (the #3845 bug)', () => {
	const h = harness();
	const jobId = h.held('align');
	retimeLyrics(h.m1, { jobs: h.jobs, state: new AuthoritativeState(), now: () => T0 + 1 });
	expect(toW1(h.sent)).toEqual([['w1', { type: 'job:cancel', jobId, reason: 'cancelled' }]]);
});

test('a lease the reaper expires is revoked with the reason it always sent', () => {
	const h = harness();
	const assigned = h.held('stems', false);
	h.setClock(T0 + DAY);
	h.reaper.tick();
	expect(toW1(h.sent)).toEqual([['w1', { type: 'job:revoked', jobId: assigned, reason: 'ack-timeout' }]]);

	const g = harness();
	const running = g.held('stems');
	g.setClock(T0 + DAY);
	g.reaper.tick();
	expect(toW1(g.sent)).toEqual([['w1', { type: 'job:revoked', jobId: running, reason: 'progress-lease-expired' }]]);
});

test('a boot recovery revokes the job it requeues', () => {
	const h = harness();
	const jobId = h.held('stems');
	h.reaper.recoverOnBoot();
	expect(toW1(h.sent)).toEqual([['w1', { type: 'job:revoked', jobId, reason: 'core restarted' }]]);
});

test("the worker's own failure, retried or final, sends it nothing back", () => {
	const h = harness();
	const jobId = h.held('stems');
	h.hub.handle({ type: 'job:failed', workerId: 'w1', jobId, error: 'oom', retryable: true });
	h.setClock(T0 + RETRY_BACKOFF_MS); // past the retry's backoff (#4684)
	h.hub.dispatch();
	expect(h.jobs.byId(jobId)!.status).toBe('assigned'); // requeued and offered to w1 again
	h.hub.handle({ type: 'job:accept', workerId: 'w1', jobId });
	h.hub.handle({ type: 'job:failed', workerId: 'w1', jobId, error: 'bad file', retryable: false });
	expect(h.jobs.byId(jobId)!.status).toBe('failed');
	expect(toW1(h.sent)).toEqual([]);
});

test('a queued job has no worker to tell', () => {
	const h = harness();
	const job = h.jobs.enqueue('m1', 'stems', 0, T0);
	h.jobs.cancel(job.id, T0 + 1);
	expect(toW1(h.sent)).toEqual([]);
});
