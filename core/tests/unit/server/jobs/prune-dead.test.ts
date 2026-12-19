// #3981: job rows that are nobody's live job any more go; a live song's ready job and a held completion stay.
import { test, expect } from 'bun:test';
import { eq } from 'drizzle-orm';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { media } from '$lib/server/db/schema';
import { JobRepository } from '$lib/server/jobs/repository';
import { ATTEMPT_RETENTION_MS } from '$lib/server/jobs/attempts-repository';

const T0 = 1_700_000_000_000;
const NOW = T0 + ATTEMPT_RETENTION_MS + 1;

test('pruneDead drops old failed or canceled jobs and keeps everything live; a deleted song takes its jobs', () => {
	const db = seedRows(migratedDb(), { media: ['kept', 'gone'] });
	const jobs = new JobRepository(db);
	const done = (mediaId: string, type: 'stems' | 'align' | 'fetch', at: number) => {
		const j = jobs.enqueue(mediaId, type, 0, at);
		jobs.assign(j.id, 'w1', null, at);
		jobs.accept(j.id, null, at);
		return j;
	};

	const gone = done('gone', 'stems', NOW);
	jobs.complete(gone.id, NOW);
	const goneQueued = jobs.enqueue('gone', 'align', 0, NOW);
	const ready = done('kept', 'stems', T0);
	jobs.complete(ready.id, T0); // old, but still the song's live stems job
	const oldFail = done('kept', 'align', T0);
	jobs.fail(oldFail.id, 'x', T0);
	const newFail = done('kept', 'fetch', NOW - 1);
	jobs.fail(newFail.id, 'x', NOW - 1);
	const held = done('kept', 'fetch', NOW);
	jobs.completeHeld(held.id, '{}', NOW);

	// The song's row goes and its jobs, live or not, go with it (#5429).
	db.delete(media).where(eq(media.id, 'gone')).run();
	expect(jobs.pruneDead(NOW)).toBe(1);
	const left = (id: string) => jobs.byId(id) !== null;
	expect([gone, goneQueued, ready, oldFail, newFail, held].map((j) => left(j.id))).toEqual([
		false,
		false,
		true,
		false,
		true,
		true
	]);
});
