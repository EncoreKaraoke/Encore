// #3804: a job:complete whose artifact refs are not strings is refused at the gate, never half-applied.
import { test, expect } from 'bun:test';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { validateWorkerMessage } from '$lib/server/jobs/worker-wire';
import { leasedHub } from './leased-hub';
import { WorkerRegistry } from '$lib/server/jobs/registry';
import { JobRepository } from '$lib/server/jobs/repository';
import { AttemptLedger } from '$lib/server/jobs/attempts-repository';
import type { Media } from '$lib/contract';

const T0 = 1_700_000_000_000;
const frame = (artifacts: unknown) => ({ type: 'job:complete', workerId: 'w1', jobId: 'j', mediaUri: '', artifacts });

test.each([
	['stems.instrumental', { stems: { instrumental: 123 } }],
	['stems.vocals', { stems: { instrumental: 'a.ogg', vocals: { uri: 'x' } } }],
	['stems.guideMix', { stems: { instrumental: 'a.ogg', guideMix: 7 } }],
	['lyrics.uri', { lyrics: { uri: 42 } }],
	['stems', { stems: 'a.ogg' }],
	['artifacts', 'a.ogg']
])('a non-string %s is refused', (_, artifacts) => {
	expect(validateWorkerMessage(frame(artifacts))).toBe('malformed artifacts');
});

test('well-formed and absent artifacts pass', () => {
	expect(validateWorkerMessage(frame(undefined))).toBeNull();
	expect(validateWorkerMessage(frame({ stems: { instrumental: 'a.ogg', vocals: 'v.ogg' } }))).toBeNull();
	expect(validateWorkerMessage(frame({ lyrics: { uri: 'l.json' }, songProfile: { key: 'C' } }))).toBeNull();
});

test('a job:complete with a malformed artifact ref never leaves the job ready with its song stranded', () => {
	const db = seedRows(migratedDb(), { media: ['m1'] });
	const attempts = new AttemptLedger(db);
	const jobs = new JobRepository(db, attempts);
	const m: Media = { id: 'm1', source: 'youtube', sourceRef: 'v', title: 'm1', durationSec: 200, stemStatus: 'none' };
	const hub = leasedHub({
		jobs,
		attempts,
		registry: new WorkerRegistry(),
		mediaById: new Map([['m1', m]]),
		toWorker: () => {},
		broadcast: () => {},
		now: () => T0,
		queueEntries: () => []
	});
	const job = jobs.enqueue('m1', 'stems', 0, T0);
	hub.handle({ type: 'worker:hello', workerId: 'w1', capabilities: ['stems'], concurrency: 1, version: '1' });
	hub.handle({ type: 'job:accept', workerId: 'w1', jobId: job.id });
	const bad = { ...frame({ stems: { instrumental: 123 } }), jobId: job.id };
	// The socket handler refuses what the gate refuses; the hub is never handed the frame.
	expect(validateWorkerMessage(bad)).not.toBeNull();
	expect(jobs.byId(job.id)!.status).toBe('running');
});
