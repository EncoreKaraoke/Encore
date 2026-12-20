// #4684: dispatch ranks every queued job on one scale. A song's readiness steps go by its place in line, then those of
// songs with no waiting turn, then background work (an upgrade, a host's lyrics remake) that no turn waits on. A
// retryable failure waits RETRY_BACKOFF_MS per attempt spent before it is offered again.
import { test, expect } from 'bun:test';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { WorkerHub } from '$lib/server/jobs/worker-hub';
import { RETRY_BACKOFF_MS } from '$lib/server/jobs/worker-dispatch';
import { WorkerRegistry } from '$lib/server/jobs/registry';
import { JobRepository } from '$lib/server/jobs/repository';
import { requiredCapability } from '$lib/server/jobs/dispatch';
import { NO_QUEUE_PRIORITY } from '$lib/server/jobs/process';
import { PROTOCOL, type Media, type QueueEntry, type WorkerCommand } from '$lib/contract';

const T0 = 1_700_000_000_000;
const CAPS = [requiredCapability('stems'), requiredCapability('stems-upgrade'), requiredCapability('align')];
const media = (id: string, ready = false): Media => ({
	id,
	source: 'youtube',
	sourceRef: 'vid-' + id,
	title: id,
	durationSec: 200,
	stemStatus: ready ? 'ready' : 'none',
	...(ready ? { instrumentalRef: `${id}/instrumental.m4a` } : {})
});
const entry = (id: string, mediaId: string, rotationSeq: number): QueueEntry => ({
	id,
	mediaId,
	singerId: 's0',
	status: 'queued',
	rotationSeq,
	addedAt: rotationSeq
});

function rig(line: QueueEntry[], songs: Media[]) {
	const jobs = new JobRepository(seedRows(migratedDb(), { media: songs.map((m) => m.id) }));
	const sent: WorkerCommand[] = [];
	const clock = { now: T0 };
	const hub = new WorkerHub({
		jobs,
		registry: new WorkerRegistry(),
		mediaById: new Map(songs.map((m) => [m.id, m])),
		toWorker: (_w, cmd) => sent.push(cmd),
		broadcast: () => {},
		now: () => clock.now,
		queueEntries: () => line
	});
	const join = () =>
		hub.handle({
			type: 'worker:hello',
			workerId: 'w1',
			capabilities: CAPS,
			concurrency: 1,
			version: '1',
			protocol: PROTOCOL
		});
	const assigned = () =>
		sent
			.filter((c) => c.type === 'job:assign')
			.map((c) => `${(c as { mediaId: string }).mediaId}:${(c as { jobType: string }).jobType}`);
	return { jobs, hub, clock, join, assigned, sent };
}

test("a ready song's upgrade waits behind the next song's first separation", () => {
	const r = rig([entry('t1', 'm1', 0), entry('t2', 'm2', 1)], [media('m1', true), media('m2')]);
	r.jobs.enqueue('m1', 'stems-upgrade', 0, T0);
	r.jobs.enqueue('m2', 'stems', 1, T0 + 1);
	r.join();
	expect(r.assigned()).toEqual(['m2:stems']);
});

test("a host's lyrics remake stays behind every guest's pick, as `requestRemake` files it", () => {
	const r = rig([entry('t1', 'm1', 0), entry('t2', 'm2', 1)], [media('m1', true), media('m2')]);
	r.jobs.enqueue('m1', 'align-remake', NO_QUEUE_PRIORITY, T0);
	r.jobs.enqueue('m2', 'stems', 1, T0 + 1);
	r.join();
	expect(r.assigned()).toEqual(['m2:stems']);
});

test('an upgrade for a song already sung, filed at its old turn number, waits behind a song at place 3', () => {
	const line = [entry('t4', 'a', 4), entry('t5', 'b', 5), entry('t6', 'c', 6), entry('t7', 'm2', 7)];
	const r = rig(line, [media('a', true), media('b', true), media('c', true), media('m2'), media('m3', true)]);
	r.jobs.enqueue('m3', 'stems-upgrade', 1, T0);
	r.jobs.enqueue('m2', 'stems', 7, T0 + 1);
	r.join();
	expect(r.assigned()).toEqual(['m2:stems']);
});

test('readiness steps still go in line order, and a song with no turn comes after the line', () => {
	const r = rig([entry('t1', 'm2', 0), entry('t2', 'm1', 1)], [media('m1'), media('m2'), media('m3')]);
	const picks = [
		r.jobs.enqueue('m3', 'stems', NO_QUEUE_PRIORITY, T0), // a Sing pick with no turn yet
		r.jobs.enqueue('m1', 'stems', 1, T0 + 1),
		r.jobs.enqueue('m2', 'stems', 0, T0 + 2)
	];
	r.join();
	// A failure frees the one slot without filing follow-ups, so each next offer is the rank alone.
	for (const id of [picks[2].id, picks[1].id]) {
		r.hub.handle({ type: 'job:accept', workerId: 'w1', jobId: id });
		r.hub.handle({ type: 'job:failed', workerId: 'w1', jobId: id, error: 'x', retryable: false });
		r.hub.dispatch();
	}
	expect(r.assigned()).toEqual(['m2:stems', 'm1:stems', 'm3:stems']);
});

test('a retryable failure is offered again only after its backoff', () => {
	const r = rig([entry('t1', 'm1', 0)], [media('m1')]);
	const job = r.jobs.enqueue('m1', 'stems', 0, T0);
	r.join();
	r.hub.handle({ type: 'job:accept', workerId: 'w1', jobId: job.id });
	r.hub.handle({ type: 'job:failed', workerId: 'w1', jobId: job.id, error: 'network blip', retryable: true });
	expect(r.jobs.byId(job.id)!.status).toBe('queued');
	r.clock.now = T0 + RETRY_BACKOFF_MS - 1;
	r.hub.dispatch();
	expect(r.jobs.byId(job.id)!.status).toBe('queued');
	r.clock.now = T0 + RETRY_BACKOFF_MS;
	r.hub.dispatch();
	expect(r.jobs.byId(job.id)!.status).toBe('assigned');
	expect(r.assigned()).toEqual(['m1:stems', 'm1:stems']);
});
