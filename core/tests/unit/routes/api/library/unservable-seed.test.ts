// A client that loads INSIDE the 120s window must still hear "no worker can run this". The hub's sweep says it once,
// on first sight, and a phone or TV that loads after that seeds its live statuses from /api/library's `processing`
// rows — which carried no verdict, so the reload drew "Making karaoke… 20%" and the TV "this takes a minute" again.
import { test, expect, afterEach } from 'bun:test';
import { GET } from '$routes/api/library/+server';
import { JobRepository } from '$lib/server/jobs/repository';
import { MediaRepository } from '$lib/server/media/repository';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { AuthoritativeState } from '$lib/server/state/store';
import { WorkerHub } from '$lib/server/jobs/worker-hub';
import { UNSERVABLE_ERROR_PREFIX } from '$lib/server/jobs/worker-dispatch';
import { WorkerRegistry } from '$lib/server/jobs/registry';
import { requiredCapability } from '$lib/server/jobs/dispatch';
import type { Media, QueueEntry } from '$lib/contract';

const APP_KEY = Symbol.for('encore.app');

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

const cooking = (id: string): Media => ({
	id,
	source: 'youtube',
	sourceRef: 'vid-' + id,
	title: id,
	durationSec: 200,
	stemStatus: 'queued'
});

async function processingRows(unservableJobs: (jobId: string) => boolean) {
	const db = seedRows(migratedDb(), { media: ['dead', 'live'] });
	const jobs = new JobRepository(db);
	jobs.enqueue('dead', 'stems', 0, 1_700_000_000_000);
	jobs.enqueue('live', 'stems', 0, 1_700_000_000_000);
	const deadJob = jobs.findOutstandingForMedia('dead')!.id;
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = {
		mediaById: new Map([
			['dead', cooking('dead')],
			['live', cooking('live')]
		]),
		media: new MediaRepository(db),
		jobs,
		state: new AuthoritativeState(),
		workerHub: { isUnservable: (id: string) => id === deadJob && unservableJobs(id), noMakerMedia: () => [] },
		pendingDeletes: { has: () => false }
	};
	const res = await GET({
		url: new URL('http://x/api/library'),
		request: new Request('http://x/api/library')
	} as never);
	const body = (await res.json()) as { processing: { media: Media; unservable?: boolean }[] };
	return Object.fromEntries(body.processing.map((p) => [p.media.id, p]));
}

test("the library's processing row carries the hub's unservable verdict, and only for the job it names", async () => {
	const rows = await processingRows(() => true);
	expect(rows.dead).toMatchObject({ unservable: true });
	expect(rows.live!.unservable).toBeUndefined();
});

test('a job the sweep has not condemned seeds no verdict', async () => {
	const rows = await processingRows(() => false);
	expect(rows.dead!.unservable).toBeUndefined();
});

/* AFTER THE TTL: the job is terminal and the media settled back to un-processed, so it is in no `processing` row.
   The reason it died is only in `jobs.error`, and a client that loads now must still say "no maker". */
const settled = (id: string): Media => ({ ...cooking(id), stemStatus: 'none' });
const queued = (id: string, mediaId: string): QueueEntry => ({
	id,
	mediaId,
	singerId: 's1',
	status: 'queued',
	rotationSeq: 0,
	addedAt: 1
});

/** The route against a REAL hub, with one connected worker offering `caps` (none when empty). */
async function noMakerFailed(caps: string[] = []) {
	const db = seedRows(migratedDb(), { media: ['nomaker', 'broke', 'unqueued', 'sung', 'retried'] });
	const jobs = new JobRepository(db);
	const T = 1_700_000_000_000;
	jobs.fail(jobs.enqueue('nomaker', 'stems', 0, T).id, `${UNSERVABLE_ERROR_PREFIX} 'stems' within 120s`, T);
	// A real failure that happens to quote a name: only the TTL's own prefix makes a death "no maker".
	jobs.fail(jobs.enqueue('broke', 'stems', 0, T).id, "worker 'w1' ran out of memory", T);
	// Died for want of a worker, but nobody holds a turn for it: not the room's business.
	jobs.fail(jobs.enqueue('unqueued', 'stems', 0, T).id, `${UNSERVABLE_ERROR_PREFIX} 'stems' within 120s`, T);
	// Same death, but its turn is not a waiting one: the list names turns that are WAITING on a maker.
	jobs.fail(jobs.enqueue('sung', 'stems', 0, T).id, `${UNSERVABLE_ERROR_PREFIX} 'stems' within 120s`, T);
	// Same death, but a Try again has the song cooking again: its live row speaks for it, not this list.
	jobs.fail(jobs.enqueue('retried', 'stems', 0, T).id, `${UNSERVABLE_ERROR_PREFIX} 'stems' within 120s`, T);
	const state = new AuthoritativeState();
	state.hydrate(
		[
			queued('e1', 'nomaker'),
			queued('e2', 'broke'),
			{ ...queued('e3', 'sung'), status: 'playing' },
			queued('e4', 'retried')
		],
		null
	);
	const mediaById = new Map([
		...['nomaker', 'broke', 'unqueued', 'sung'].map((id) => [id, settled(id)] as const),
		['retried', cooking('retried')]
	]);
	const registry = new WorkerRegistry();
	if (caps.length) registry.hello('w1', caps, 1, '1', T);
	const workerHub = new WorkerHub({
		queueEntries: () => [],
		jobs,
		registry,
		mediaById,
		toWorker: () => {},
		broadcast: () => {},
		now: () => T
	});
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = {
		mediaById,
		media: new MediaRepository(db),
		jobs,
		state,
		workerHub,
		pendingDeletes: { has: () => false }
	};
	const res = await GET({
		url: new URL('http://x/api/library'),
		request: new Request('http://x/api/library')
	} as never);
	return ((await res.json()) as { noMakerFailed: string[] }).noMakerFailed;
}

test('after the TTL the library names the queued turns that died for want of a worker, and only those', async () => {
	expect(await noMakerFailed()).toEqual(['nomaker']);
});

const STEMS = requiredCapability('stems');
const ALIGN = requiredCapability('align');

test('"no maker" is about now: once workers bring every step from the dead one on, the list is empty', async () => {
	expect(await noMakerFailed([STEMS, ALIGN])).toEqual([]);
	// The dead step alone does not make the song singable: its lyrics still have no maker.
	expect(await noMakerFailed([STEMS])).toEqual(['nomaker']);
	// A worker that brings something else changes nothing.
	expect(await noMakerFailed([ALIGN])).toEqual(['nomaker']);
});
