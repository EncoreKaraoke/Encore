// #3803: a job waiting only for a busy capable worker's slot is not unservable, and its TTL clock restarts.
import { test, expect } from 'bun:test';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { WorkerHub } from '$lib/server/jobs/worker-hub';
import { WorkerRegistry } from '$lib/server/jobs/registry';
import { JobRepository } from '$lib/server/jobs/repository';
import { AttemptLedger } from '$lib/server/jobs/attempts-repository';
import { PROTOCOL, type Media } from '$lib/contract';

const T0 = 1_700_000_000_000;
const media = (id: string): Media => ({
	id,
	source: 'youtube',
	sourceRef: 'vid-' + id,
	title: id,
	durationSec: 200,
	stemStatus: 'none'
});

function setup() {
	const db = seedRows(migratedDb(), { media: ['m1', 'm2'] });
	const attempts = new AttemptLedger(db);
	const jobs = new JobRepository(db, attempts);
	const registry = new WorkerRegistry();
	let clock = T0;
	const hub = new WorkerHub({
		jobs,
		attempts,
		registry,
		mediaById: new Map([
			['m1', media('m1')],
			['m2', media('m2')]
		]),
		toWorker: () => {},
		broadcast: () => {},
		now: () => clock,
		queueEntries: () => []
	});
	const first = jobs.enqueue('m1', 'align', 0, T0);
	const second = jobs.enqueue('m2', 'align', 1, T0);
	hub.dispatch(); // no worker at all: both stamped unservable at T0
	expect(hub.isUnservable(second.id)).toBe(true);
	clock = T0 + 60_000;
	hub.handle({
		type: 'worker:hello',
		workerId: 'w1',
		capabilities: ['align'],
		concurrency: 1,
		version: '1',
		protocol: PROTOCOL
	});
	expect(jobs.byId(first.id)!.status).toBe('assigned');
	expect(jobs.byId(second.id)!.status).toBe('queued');
	return { hub, jobs, registry, second, setClock: (t: number) => (clock = t) };
}

test('a job waiting only for a busy capable worker is not reported unservable', () => {
	const { hub, second } = setup();
	expect(hub.isUnservable(second.id)).toBe(false);
});

test('a capable worker blipping does not instantly TTL-fail a job that was only waiting for its slot', () => {
	const { hub, jobs, registry, setClock, second } = setup();
	setClock(T0 + 125_000);
	hub.workerLeft(() => registry.remove('w1'), 'w1');
	hub.dispatch();
	expect(jobs.byId(second.id)!.status).toBe('queued');
});
