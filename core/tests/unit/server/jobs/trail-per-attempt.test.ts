// #3805: a job's streamed `job:state` trail belongs to one attempt, so closing the attempt clears it.
import { test, expect } from 'bun:test';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { RETRY_BACKOFF_MS } from '$lib/server/jobs/worker-dispatch';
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
	const m: Media = { id: 'm1', source: 'youtube', sourceRef: 'v', title: 'm1', durationSec: 200, stemStatus: 'none' };
	let clock = T0;
	const hub = leasedHub({
		jobs,
		attempts,
		registry: new WorkerRegistry(),
		mediaById: new Map([['m1', m]]),
		toWorker: () => {},
		broadcast: () => {},
		now: () => (clock += 1_000),
		queueEntries: () => []
	});
	const job = jobs.enqueue('m1', 'stems', 0, T0);
	hub.handle({ type: 'worker:hello', workerId: 'w1', capabilities: ['stems'], concurrency: 1, version: '1' });
	hub.handle({ type: 'job:accept', workerId: 'w1', jobId: job.id });
	hub.handle({ type: 'job:state', workerId: 'w1', jobId: job.id, state: 'separating', attempt: 1 } as never);
	return { hub, jobs, attempts, job, wait: (ms: number) => (clock += ms) };
}

test("a retry's attempt row does not carry the failed attempt's streamed trail", () => {
	const { hub, jobs, attempts, job, wait } = setup();
	hub.handle({ type: 'job:failed', workerId: 'w1', jobId: job.id, error: 'cuda oom', retryable: true });
	wait(RETRY_BACKOFF_MS); // the retry's backoff (#4684)
	hub.dispatch();
	expect(jobs.byId(job.id)!.status).toBe('assigned');
	hub.handle({ type: 'job:accept', workerId: 'w1', jobId: job.id });
	hub.handle({
		type: 'job:complete',
		workerId: 'w1',
		jobId: job.id,
		mediaUri: '',
		artifacts: { stems: { instrumental: 'derived/stems/m1-instrumental.ogg' } }
	} as never);
	const rows = attempts.byMedia('m1').filter((r) => r.jobId === job.id);
	expect(rows.map((r) => r.outcome)).toEqual(['abandoned', 'ready']);
	expect(rows[1]!.trail).toBeNull();
});

test('a terminal failure drops the trail', () => {
	const { hub, job } = setup();
	expect(hub.trailOf(job.id)).toHaveLength(1);
	hub.handle({ type: 'job:failed', workerId: 'w1', jobId: job.id, error: 'bad file', retryable: false });
	expect(hub.trailOf(job.id)).toEqual([]);
});
