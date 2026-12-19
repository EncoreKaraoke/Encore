// #3807, core's half: the frames the worker sends for one leased assignment (`worker-lease-frames.json`, written
// by worker/tests/test_lease.py) pass the gate, and the hub takes them for that assignment and no other.
import { test, expect } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { WorkerHub } from '$lib/server/jobs/worker-hub';
import { validateWorkerMessage } from '$lib/server/jobs/worker-wire';
import { WorkerRegistry } from '$lib/server/jobs/registry';
import { JobRepository } from '$lib/server/jobs/repository';
import { AttemptLedger } from '$lib/server/jobs/attempts-repository';
import { PROTOCOL, type Media, type WorkerCommand, type WorkerMessage } from '$lib/contract';

const T0 = 1_700_000_000_000;
const fixture = JSON.parse(readFileSync(join(import.meta.dir, 'worker-lease-frames.json'), 'utf8')) as {
	jobId: string;
	lease: string;
	frames: Record<string, unknown>[];
};

function replay(asLease: (current: string) => string) {
	const db = seedRows(migratedDb(), { media: ['m1'] });
	const attempts = new AttemptLedger(db);
	const jobs = new JobRepository(db, attempts);
	const m: Media = { id: 'm1', source: 'youtube', sourceRef: 'v', title: 'm1', durationSec: 200, stemStatus: 'none' };
	const sent: WorkerCommand[] = [];
	const hub = new WorkerHub({
		jobs,
		attempts,
		registry: new WorkerRegistry(),
		mediaById: new Map([['m1', m]]),
		toWorker: (_, cmd) => sent.push(cmd),
		broadcast: () => {},
		now: () => T0,
		queueEntries: () => []
	});
	const job = jobs.enqueue('m1', 'align', 0, T0);
	hub.handle({
		type: 'worker:hello',
		workerId: 'w1',
		capabilities: ['align'],
		concurrency: 1,
		version: '1',
		protocol: PROTOCOL
	});
	const assign = sent.find((c) => c.type === 'job:assign') as { lease?: string };
	const lease = asLease(assign.lease!);
	// The fixture's ids are the worker's; the job and lease are this core's.
	const swap = (s: string) =>
		JSON.parse(s.replaceAll(`"${fixture.jobId}"`, `"${job.id}"`).replaceAll(`"${fixture.lease}"`, `"${lease}"`));
	for (const raw of fixture.frames) {
		const frame = swap(JSON.stringify(raw));
		expect([frame.type, validateWorkerMessage(frame)]).toEqual([frame.type, null]);
		hub.handle(frame as WorkerMessage);
	}
	const ack = sent.find((c) => c.type === 'job:claim-ack') as Extract<WorkerCommand, { type: 'job:claim-ack' }>;
	return { status: jobs.byId(job.id)!.status, owned: ack.owned.includes(job.id), trail: hub.trailOf(job.id) };
}

test('every job frame the worker sends carries a lease', () => {
	for (const frame of fixture.frames) {
		if (frame.type === 'job:claim') expect(frame.leases).toEqual({ [fixture.jobId]: fixture.lease });
		else expect(frame.lease).toBe(fixture.lease);
	}
});

test("the worker's frames for the current assignment are taken: owned, then ready", () => {
	expect(replay((current) => current)).toMatchObject({ status: 'ready', owned: true });
});

test("the same frames from an earlier assignment's run are refused: revoked, and the job is not touched", () => {
	expect(replay(() => 'an-earlier-attempt')).toEqual({ status: 'assigned', owned: false, trail: [] });
});
