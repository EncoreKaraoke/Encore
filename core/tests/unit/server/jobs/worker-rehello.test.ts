// A worker's hello resets what core knows of it, and the hello's own dispatch runs before the worker's first
// heartbeat. #4166: the jobs it still runs keep their slots, and one offered and not accepted is offered again. #4167:
// its "unknown action" refusals go when it says hello as another version.
import { expect, test } from 'bun:test';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { RETRY_BACKOFF_MS, RETRY_BACKOFF_MAX_MS } from '$lib/server/jobs/worker-dispatch';
import { leasedHub } from './leased-hub';
import { WorkerRegistry } from '$lib/server/jobs/registry';
import { JobRepository } from '$lib/server/jobs/repository';
import { AttemptLedger } from '$lib/server/jobs/attempts-repository';
import { JobReaper } from '$lib/server/jobs/reaper';
import type { Media, ServerEvent, WorkerCommand } from '$lib/contract';

const T0 = 1_700_000_000_000;
const media = (id: string): Media => ({
	id,
	source: 'youtube',
	sourceRef: 'vid-' + id,
	title: id,
	durationSec: 200,
	stemStatus: 'none'
});

function harness() {
	const db = seedRows(migratedDb(), { media: ['m1', 'm2'] });
	const attempts = new AttemptLedger(db);
	const jobs = new JobRepository(db, attempts);
	const registry = new WorkerRegistry();
	const sent: Array<{ to: string; cmd: WorkerCommand }> = [];
	const broadcasts: ServerEvent[] = [];
	const clock = { now: T0 };
	const hub = leasedHub({
		queueEntries: () => [],
		jobs,
		attempts,
		registry,
		mediaById: new Map(['m1', 'm2'].map((id) => [id, media(id)])),
		toWorker: (to, cmd) => sent.push({ to, cmd }),
		broadcast: (e) => void broadcasts.push(e),
		now: () => clock.now
	});
	const hello = (workerId: string, version = '1') =>
		hub.handle({ type: 'worker:hello', workerId, capabilities: ['stems'], concurrency: 1, version });
	const assigned = (to: string) =>
		sent.flatMap((s) => (s.to === to && s.cmd.type === 'job:assign' ? [s.cmd.jobId] : []));
	/** `mediaId`'s stems job, dispatched and accepted by `workerId`. */
	const running = (mediaId: string, workerId: string) => {
		const job = jobs.enqueue(mediaId, 'stems', 0, T0);
		hub.dispatch();
		hub.handle({ type: 'job:accept', workerId, jobId: job.id });
		expect(jobs.byId(job.id)!.status).toBe('running');
		return job.id;
	};
	return { hub, jobs, registry, hello, assigned, running, broadcasts, clock };
}

test('a worker back mid-job is not offered a job for the slot its running one holds', () => {
	const h = harness();
	h.hello('w1');
	const held = h.running('m1', 'w1');
	h.registry.remove('w1'); // the socket dropped: the job keeps its lease
	const next = h.jobs.enqueue('m2', 'stems', 0, T0).id;
	h.hello('w1');
	expect(h.jobs.byId(held)!.workerId).toBe('w1');
	expect(h.assigned('w1')).toEqual([held]);
	expect(h.jobs.byId(next)!.status).toBe('queued');

	// A free second worker takes it, rather than waiting behind the busy one's refusal.
	h.hello('w2');
	expect(h.assigned('w2')).toEqual([next]);
});

test('a restarted worker that lost its job gets work once its heartbeat says it is free', () => {
	const h = harness();
	h.hello('w1');
	const lost = h.running('m1', 'w1');
	h.hello('w1'); // the new process: its slot still counts the old job until it says otherwise
	expect(h.assigned('w1')).toEqual([lost]);
	h.hub.handle({ type: 'worker:heartbeat', workerId: 'w1', slotsFree: 1, runningJobIds: [] });
	new JobReaper(h.jobs, { now: () => T0, onReaped: () => h.hub.dispatch() }).tick();
	expect(h.assigned('w1')).toEqual([lost, lost]);
	expect(h.jobs.byId(lost)!.status).toBe('assigned');
});

test('a job offered to a worker that reconnects before accepting is taken back at once, then offered after its backoff', () => {
	const h = harness();
	h.hello('w1');
	const job = h.jobs.enqueue('m1', 'stems', 0, T0).id;
	h.hub.dispatch();
	expect(h.assigned('w1')).toEqual([job]);
	h.registry.remove('w1'); // the socket dropped, maybe with the offer on it
	h.hello('w1');
	expect(h.jobs.byId(job)!.status).toBe('queued'); // not held for its 10 s ack timeout
	expect(h.jobs.byId(job)!.attempts).toBe(1); // a missed accept costs an attempt (#4573)
	h.clock.now = T0 + RETRY_BACKOFF_MS; // and backs off like any lost lease (#4786)
	h.hub.dispatch();
	expect(h.assigned('w1')).toEqual([job, job]);
	expect(h.jobs.byId(job)!.status).toBe('assigned');
});

test('a job whose offer crashes its worker every time fails at the attempt cap (#4573)', () => {
	const h = harness();
	h.hello('w1');
	const job = h.jobs.enqueue('m1', 'stems', 0, T0);
	h.hub.dispatch();
	for (let i = 0; i < 10 && h.jobs.byId(job.id)!.status !== 'failed'; i++) {
		h.registry.remove('w1'); // the worker dies on the offer and comes back, once its backoff is past
		h.hello('w1');
		h.clock.now += RETRY_BACKOFF_MAX_MS;
		h.hub.dispatch();
	}
	expect(h.jobs.byId(job.id)!.status).toBe('failed');
	expect(h.jobs.byId(job.id)!.attempts).toBe(job.maxAttempts);
	// The room hears it, as a reaper-killed job's does, so the phone shows Try again.
	const statuses = h.broadcasts.filter((e) => e.type === 'media:status');
	expect(statuses.at(-1)).toMatchObject({ type: 'media:status', mediaId: 'm1', status: 'failed' });
});

test('a refusal as an unknown action outlives a hello from the same version', () => {
	const h = harness();
	h.hello('w2');
	h.running('m2', 'w2');
	h.hello('w1');
	const job = h.jobs.enqueue('m1', 'stems', 0, T0);
	h.hub.dispatch();
	h.hub.handle({ type: 'job:reject', workerId: 'w1', jobId: job.id, reason: 'unknown action: stems' });
	h.registry.remove('w1');
	h.hello('w1'); // reconnected, not updated
	expect(h.assigned('w1')).toEqual([job.id]);
});

test('a worker that refused a job as an unknown action is offered it again after a hello as a new version', () => {
	const h = harness();
	h.hello('w2');
	h.running('m2', 'w2'); // capable, and busy, so the refusal does not end the job
	h.hello('w1');
	const job = h.jobs.enqueue('m1', 'stems', 0, T0);
	h.hub.dispatch();
	expect(h.assigned('w1')).toEqual([job.id]);
	h.hub.handle({ type: 'job:reject', workerId: 'w1', jobId: job.id, reason: 'unknown action: stems' });
	h.hub.dispatch();
	expect(h.assigned('w1')).toEqual([job.id]);

	h.registry.remove('w1');
	h.hello('w1', '2'); // updated
	expect(h.assigned('w1')).toEqual([job.id, job.id]);
});
