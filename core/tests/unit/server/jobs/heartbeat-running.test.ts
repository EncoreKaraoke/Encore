// #3844: a worker's heartbeat names the jobs it holds (`runningJobIds`). A `running` job of its own that it no longer
// names is one it let go of, so its lease ends at once and the reaper's next tick requeues it, rather than after the
// whole progress lease. A completion core is still verifying is the worker's to drop, and stays as it is.
import { expect, test } from 'bun:test';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { leasedHub } from './leased-hub';
import { WorkerRegistry } from '$lib/server/jobs/registry';
import { JobRepository } from '$lib/server/jobs/repository';
import { AttemptLedger } from '$lib/server/jobs/attempts-repository';
import { sweep } from '$lib/server/jobs/leases';
import type { Media } from '$lib/contract';

const T0 = 1_700_000_000_000;
const media = (id: string): Media => ({
	id,
	source: 'youtube',
	sourceRef: 'vid-' + id,
	title: id,
	durationSec: 200,
	stemStatus: 'none'
});

function harness(verify?: Promise<'audible'>) {
	const db = seedRows(migratedDb(), { media: ['m1', 'm2'] });
	const attempts = new AttemptLedger(db);
	const jobs = new JobRepository(db, attempts);
	const hub = leasedHub({
		queueEntries: () => [],
		jobs,
		attempts,
		registry: new WorkerRegistry(),
		mediaById: new Map([
			['m1', media('m1')],
			['m2', media('m2')]
		]),
		toWorker: () => {},
		broadcast: () => {},
		now: () => T0,
		...(verify ? { verifyInstrumental: () => verify } : {})
	});
	const run = (mediaId: string, workerId: string) => {
		const job = jobs.enqueue(mediaId, 'stems', 0, T0);
		hub.handle({ type: 'worker:hello', workerId, capabilities: ['stems'], concurrency: 1, version: '1' });
		hub.handle({ type: 'job:accept', workerId, jobId: job.id });
		return job.id;
	};
	const beat = (workerId: string, runningJobIds: string[]) =>
		hub.handle({ type: 'worker:heartbeat', workerId, slotsFree: 0, runningJobIds });
	const reaped = () => sweep(jobs.listByStatus('assigned', 'running'), T0).map((a) => a.id);
	return { hub, jobs, run, beat, reaped };
}

test('a running job its own worker no longer lists is due to the reaper now; a listed one and another worker’s are not', () => {
	const h = harness();
	const kept = h.run('m1', 'w1');
	const theirs = h.run('m2', 'w2');
	h.beat('w1', [kept]);
	expect(h.reaped()).toEqual([]);

	h.beat('w1', []);
	expect(h.reaped()).toEqual([kept]);
	expect(h.jobs.byId(theirs)!.leaseExpiresAt).toBeGreaterThan(T0);
});

test('a completion core is still verifying is left alone when the worker’s heartbeat drops it', () => {
	let audible!: () => void;
	const h = harness(new Promise<'audible'>((r) => (audible = () => r('audible'))));
	const id = h.run('m1', 'w1');
	h.hub.handle({
		type: 'job:complete',
		workerId: 'w1',
		jobId: id,
		mediaUri: 'media/m1.mp3',
		artifacts: { stems: { instrumental: 'derived/stems/m1-instrumental.flac' } }
	});
	h.beat('w1', []);
	expect(h.reaped()).toEqual([]);
	audible();
});
