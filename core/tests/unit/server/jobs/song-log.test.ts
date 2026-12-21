// D-16 (A-24): one song's log holds only finished attempts, so a song being made never reads as Couldn't be made.
import { describe, expect, test } from 'bun:test';
import type { JobAttempt, Song } from '$lib/contract';
import { lastFailure, songLog, type SongLogDeps } from '$lib/server/jobs/song-log';

const T0 = 1_700_000_000_000;
const SONG: Song = {
	id: 'm1',
	title: 'Song',
	artist: 'Artist',
	durationSec: 200,
	state: 'ready',
	duet: false,
	hasGuide: false,
	signColour: 'pink'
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
		profile: null,
		vadThreads: null,
		emissionThreads: null,
		warmSeparator: null,
		asrThreads: null,
		asrBatch: null,
		asrEngine: null,
		cohereBatch: null,
		warmup: null,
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

	test('after retries the line names the last failed try, where the admin has to look (#3872), not the first', () => {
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
		expect(log?.failure).toMatchObject({ worker: 'Kitchen laptop', reason: 'hung' });
	});

	test("each attempt carries its own step's boot settings and what was set by hand; an older worker's none", () => {
		const profile = {
			concurrency: 2,
			demucsJobs: 3,
			warmSeparator: true,
			vadThreads: 4,
			asrCompute: 'int8',
			asrThreads: 8,
			asrBatch: 4,
			warmup: true
		};
		const stems = attempt({ ...profile, handSet: 'demucsJobs,asrThreads' });
		const align = attempt({ ...profile, id: 'a2', jobId: 'j2', jobType: 'align', enqueuedAt: T0 + 5_000, handSet: '' });
		const old = attempt({ id: 'a3', jobId: 'j3', enqueuedAt: T0 + 9_000 });
		const fetch = attempt({ ...profile, id: 'a4', jobId: 'j4', jobType: 'fetch', enqueuedAt: T0 - 5_000, handSet: '' });
		const rows = songLog(deps([fetch, stems, align, old]), 'm1')!.attempts;
		const by = (id: string) => rows.find((r) => r.id === id)!;
		expect([by('a1').settings, by('a1').handSet]).toEqual([
			{ concurrency: 2, warmup: true, demucsJobs: 3, warmSeparator: true },
			['demucsJobs', 'asrThreads']
		]);
		expect([by('a2').settings, by('a2').handSet]).toEqual([
			{ concurrency: 2, warmup: true, vadThreads: 4, asrCompute: 'int8', asrThreads: 8, asrBatch: 4 },
			[]
		]);
		expect([by('a3').settings, by('a3').handSet]).toEqual([undefined, undefined]);
		// A download loads no model, so even a row that carries the flag shows no warm-up.
		expect(by('a4').settings).toEqual({ concurrency: 2 });
	});

	test('a song not in the library has no log', () => {
		expect(songLog(deps([]), 'nope')).toBeNull();
	});
});

describe('lastFailure', () => {
	const ctx = deps([]).ctx;
	test("names the newest attempt's id with songLog's failure, so the failures list marks that row alone", () => {
		const oom = attempt({ id: 'a2', enqueuedAt: T0 + 5_000, outcome: 'failed', error: 'CUDA out of memory' });
		const d = deps([attempt({}), oom]);
		expect(lastFailure([attempt({}), oom], d.askedBy, ctx)).toEqual({
			newestId: 'a2',
			failure: songLog(d, 'm1')!.failure!
		});
	});

	test('a song whose newest attempt was made, or is still running, has none', () => {
		const failed = attempt({ outcome: 'failed', error: 'x' });
		const made = attempt({ id: 'a2', enqueuedAt: T0 + 5_000 });
		const open = attempt({ id: 'a3', enqueuedAt: T0 + 9_000, finishedAt: null, outcome: null });
		const by = deps([]).askedBy;
		expect(lastFailure([failed, made], by, ctx)).toBeNull();
		expect(lastFailure([failed, open], by, ctx)?.newestId).toBe('a1');
	});
});
