// Every number the internal dashboard shows is computed here, so it is pinned here.
import { describe, expect, it } from 'bun:test';
import type { JobAttempt, JobType } from '$lib/contract';
import { CONFIDENT_SAMPLE, isAnecdote, mean, percentile, processingMs, queueWaitMs } from '$lib/server/jobs/metrics';

const T0 = 1_700_000_000_000;

function attempt(over: Partial<JobAttempt> = {}): JobAttempt {
	return {
		id: 'a' + Math.random(),
		jobId: 'j1',
		mediaId: 'm1',
		processingId: 'c1',
		jobType: 'stems' as JobType,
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

describe('percentile — nearest rank, not interpolated', () => {
	it('returns a value that was actually measured', () => {
		// Interpolation over a tiny sample invents a number lying between two real measurements and
		// equal to neither. On a box with eight processes that is a fabricated data point.
		const vals = [10, 20, 30, 40];
		const p95 = percentile(vals, 95);
		expect(p95).not.toBeNull();
		expect(vals).toContain(p95 as number);
		expect(percentile(vals, 50)).toBe(20);
		expect(percentile(vals, 100)).toBe(40);
	});

	it('is null on no data rather than 0', () => {
		expect(percentile([], 50)).toBeNull();
		expect(mean([])).toBeNull();
	});

	it('handles a single sample', () => {
		expect(percentile([7], 95)).toBe(7);
	});
});

describe('the two durations are genuinely different numbers', () => {
	it('excludes queue wait from processing time', () => {
		const a = attempt({ enqueuedAt: T0, assignedAt: T0 + 5_000, startedAt: T0 + 6_000, finishedAt: T0 + 96_000 });
		expect(queueWaitMs(a)).toBe(5_000);
		expect(processingMs(a)).toBe(90_000); // not 96_000 — the whole reason for four clocks
	});

	it('is null, not zero, when the work never started', () => {
		expect(processingMs(attempt({ startedAt: null, finishedAt: null }))).toBeNull();
		expect(queueWaitMs(attempt({ assignedAt: null }))).toBeNull();
	});
});

describe('sample-size honesty', () => {
	it('flags a small sample as an anecdote', () => {
		// On a box with 8 processed songs a "mean" reads with the same authority as one over 200.
		expect(isAnecdote(2)).toBe(true);
		expect(isAnecdote(CONFIDENT_SAMPLE)).toBe(false);
	});
});
