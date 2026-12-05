// D-16 (A-24): one song's log holds only finished attempts, so a song being made never reads as Couldn't be made.
import { describe, expect, test } from 'bun:test';
import type { JobAttempt, Song } from '$lib/contract';
import { songLog, type SongLogDeps } from '$lib/server/jobs/song-log';

const T0 = 1_700_000_000_000;
const SONG: Song = {
	id: 'm1',
	title: 'Song',
	artist: 'Artist',
	durationSec: 200,
	state: 'ready',
	duet: false,
	hasGuide: false
};

function attempt(over: Partial<JobAttempt>): JobAttempt {
	return {
		id: 'a1',
		jobId: 'j1',
		mediaId: 'm1',
		processingId: 'p1',
		jobType: 'stems',
		attempt: 1,
		workerId: 'w1',
		enqueuedAt: T0,
		assignedAt: T0,
		startedAt: T0,
		finishedAt: T0 + 1_000,
		outcome: 'ready',
		error: null,
		engine: null,
		model: null,
		backend: null,
		device: null,
		threads: null,
		asrModel: null,
		syncMode: null,
		aligner: null,
		audioSec: null,
		stages: null,
		selection: null,
		trail: null,
		lyricsNote: null,
		concurrency: null,
		demucsJobs: null,
		asrCompute: null,
		handSet: null,
		vadThreads: null,
		warmSeparator: null,
		...over
	};
}

const deps = (attempts: JobAttempt[]): SongLogDeps => ({
	song: (id) => (id === 'm1' ? SONG : null),
	attempts: () => attempts,
	sung: () => 3,
	askedBy: () => ({ singerId: 'kai', name: 'Kai' }),
	ctx: { nameOf: () => 'Stage GPU', titleOf: () => 'Song', hidden: new Set() }
});

describe('songLog', () => {
	test('an attempt still running is left out, and raises no failure', () => {
		const open = attempt({ id: 'a2', jobId: 'j2', enqueuedAt: T0 + 5_000, finishedAt: null, outcome: null });
		const log = songLog(deps([attempt({}), open]), 'm1');
		expect(log?.attempts.map((a) => a.id)).toEqual(['a1']);
		expect(log?.failure).toBeUndefined();
	});

	test('a newest attempt that failed names its job, worker, reason and who was waiting', () => {
		const oom = attempt({ id: 'a2', enqueuedAt: T0 + 5_000, outcome: 'failed', error: 'CUDA out of memory' });
		expect(songLog(deps([attempt({}), oom]), 'm1')?.failure).toEqual({
			job: 'stems',
			worker: 'Stage GPU',
			reason: 'out-of-memory',
			by: { singerId: 'kai', name: 'Kai' }
		});
	});

	test('after retries the sentence names what first went wrong in that run, not the last hung try', () => {
		const old = attempt({ id: 'a0', processingId: 'p0', enqueuedAt: T0 - 9_000, outcome: 'failed', error: 'x' });
		const oom = attempt({ id: 'a1', enqueuedAt: T0, outcome: 'failed', error: 'CUDA out of memory' });
		const hung = attempt({
			id: 'a2',
			attempt: 2,
			workerId: 'w2',
			enqueuedAt: T0 + 5_000,
			outcome: 'failed',
			error: 'stopped as hung: no progress for 600 s'
		});
		const ctx = { nameOf: (w: string) => (w === 'w2' ? 'Kitchen laptop' : 'Stage GPU') };
		const log = songLog({ ...deps([old, oom, hung]), ctx: { ...deps([]).ctx, ...ctx } }, 'm1');
		expect(log?.failure).toMatchObject({ worker: 'Stage GPU', reason: 'out-of-memory' });
	});

	test('a song not in the library has no log', () => {
		expect(songLog(deps([]), 'nope')).toBeNull();
	});
});
