// #4030: a host's Make it again (stems-remake / align-remake) is library work, not the turn's process. A guest
// removing their turn for that song leaves it; deleting the song still stops it.
import { test, expect } from 'bun:test';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { cancelJobsForMedia } from '$lib/server/jobs/cancel';
import { JobRepository } from '$lib/server/jobs/repository';
import { requestRemake } from '$lib/server/jobs/process';
import { waitsForTurn } from '$lib/server/jobs/dispatch';
import type { Media } from '$lib/contract';

const T0 = 1_700_000_000_000;

const readySong: Media = {
	id: 'm1',
	source: 'youtube',
	sourceRef: 'vid-m1',
	title: 'm1',
	durationSec: 200,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: 'derived/stems/m1-instrumental.flac',
	vocalsRef: 'derived/stems/m1-vocals.flac'
};

test('a queued sound remake survives a guest removing the turn it was waiting behind', () => {
	const jobs = new JobRepository(seedRows(migratedDb(), { media: ['m1'] }));
	const mediaById = new Map([['m1', { ...readySong }]]);
	const remake = requestRemake(mediaById.get('m1')!, { jobs, now: () => T0 }, 'stems-remake');
	// It waits for the song's turn (proposal 33), so it is queued while the turn is in line.
	expect(waitsForTurn(remake, [{ id: 'e1', mediaId: 'm1', status: 'queued' }], null)).toBe(true);

	// The guest removes that turn: nothing else in the queue names m1.
	const res = cancelJobsForMedia('m1', { jobs, remainingEntries: [], now: () => T0 + 1, mediaById });

	expect(res.canceled).not.toContain(remake.id);
	expect(jobs.byId(remake.id)?.status).toBe('queued');
});

test('a lyrics remake survives the same remove', () => {
	const jobs = new JobRepository(seedRows(migratedDb(), { media: ['m1'] }));
	const mediaById = new Map([['m1', { ...readySong }]]);
	const remake = requestRemake(mediaById.get('m1')!, { jobs, now: () => T0 }, 'align-remake');
	cancelJobsForMedia('m1', { jobs, remainingEntries: [], now: () => T0 + 1, mediaById });
	expect(jobs.byId(remake.id)?.status).toBe('queued');
});

test('deleting the song still cancels both remakes', () => {
	const jobs = new JobRepository(seedRows(migratedDb(), { media: ['m1'] }));
	const mediaById = new Map([['m1', { ...readySong }]]);
	const sound = requestRemake(mediaById.get('m1')!, { jobs, now: () => T0 }, 'stems-remake');
	const words = requestRemake(mediaById.get('m1')!, { jobs, now: () => T0 }, 'align-remake');
	const res = cancelJobsForMedia('m1', { jobs, remainingEntries: [], now: () => T0 + 1, mediaById, songGone: true });
	expect(res.canceled.sort()).toEqual([sound.id, words.id].sort());
});
