// A-24 Song making log: attempts as runs, newest first, whether a run reached ready, what each cell says, and the one
// lean fail line A-06, A-23 and A-24 all say (decision 3).
import { describe, expect, test } from 'bun:test';
import type { AttemptRow } from '$lib/contract';
import { t } from '$lib/copy/en-admin';
import { idBreaks, modelCell, reached, runEnded, runsOf, settingsLine, workerCell } from '$lib/admin/song-log';
import { failLine } from '$lib/admin/fail';
import { SEP } from '$lib/copy/sep';

const at = (min: number) => new Date(Date.UTC(2026, 11, 5, 20, min)).toISOString();

function row(over: Partial<AttemptRow> = {}): AttemptRow {
	return {
		id: 'a1',
		jobId: 'j1',
		processingId: 'p1',
		mediaId: 'm1',
		title: 'Song',
		jobType: 'stems',
		kind: 'stems',
		attempt: 1,
		workerId: 'stage-gpu',
		workerName: 'Stage GPU',
		device: 'gpu',
		threads: 8,
		enqueuedAt: at(0),
		finishedAt: at(1),
		waitedSec: 2,
		tookSec: 58,
		outcome: 'ready',
		...over
	};
}

describe('runs', () => {
	test('grouped by run, newest run first, each run oldest attempt first, numbered from the first', () => {
		const runs = runsOf([
			row({ id: 'b2', processingId: 'p2', jobType: 'align', kind: 'align', enqueuedAt: at(31), finishedAt: at(33) }),
			row({ id: 'b1', processingId: 'p2', enqueuedAt: at(30), finishedAt: at(31) }),
			row({ id: 'a2', jobType: 'align', kind: 'align', enqueuedAt: at(1), finishedAt: at(2) }),
			row({ id: 'a1' })
		]);
		expect(runs.map((r) => [r.n, r.attempts.map((a) => a.id)])).toEqual([
			[2, ['b1', 'b2']],
			[1, ['a1', 'a2']]
		]);
		expect(runs[0]!.readySec).toBe(180);
		expect(runs[0]!.startedAt).toBe(at(30));
	});

	test('a run is ready when the last try of each step it has is ready', () => {
		const oom = row({ id: 's1', outcome: 'failed' });
		const hung = row({ id: 's2', attempt: 2, outcome: 'retried' });
		expect(reached([oom, hung])).toBe(false);
		expect(reached([oom, row({ id: 's3', attempt: 2 }), row({ id: 'l1', jobType: 'align', kind: 'align' })])).toBe(
			true
		);
		// A Re-make of the sound runs only stems; a download alone is not a made song.
		expect(reached([row({ kind: 'stems-remake' })])).toBe(true);
		expect(reached([row({ jobType: 'fetch', kind: 'fetch' })])).toBe(false);
		expect(runsOf([oom, hung])[0]!.readySec).toBeNull();
	});

	test('an attempt from before runs is a run of its own', () => {
		expect(runsOf([row({ id: 'x', processingId: '' }), row({ id: 'y', processingId: '' })])).toHaveLength(2);
	});

	test('#4903: a run is over once made or given up on; one still retrying or between steps goes on', () => {
		const oom = row({ id: 'o', outcome: 'retried', error: 'CUDA out of memory' });
		const hung = row({ id: 'h', attempt: 2, outcome: 'failed', error: 'hung', enqueuedAt: at(2), finishedAt: at(12) });
		expect(runEnded(runsOf([oom, hung])[0]!)).toBe(true);
		expect(runEnded(runsOf([row()])[0]!)).toBe(true);
		expect(runEnded(runsOf([oom])[0]!)).toBe(false);
		expect(runEnded(runsOf([row({ jobType: 'fetch', kind: 'fetch' })])[0]!)).toBe(false);
	});
});

describe('cells', () => {
	test('the worker cell names the device and threads (R4B-20)', () => {
		expect(workerCell(row())).toBe(`Stage GPU${SEP}GPU, 8 threads`);
		expect(workerCell(row({ device: 'cpu', threads: null, workerName: 'Kitchen laptop' }))).toBe(
			`Kitchen laptop${SEP}CPU`
		);
	});

	test("the worker cell's second line: one group per engine, a hand-set value marked where it stands", () => {
		expect(
			settingsLine(
				row({
					jobType: 'align',
					kind: 'align',
					settings: { concurrency: 1, vadThreads: 4, asrCompute: 'int8', asrThreads: 8, asrBatch: 4 },
					handSet: ['asrThreads', 'asrBatch']
				})
			)
		).toBe(`voice detection 4 threads${SEP}whisper int8, 8 threads by hand, batch 4 by hand`);
		expect(settingsLine(row({ settings: { demucsJobs: 1, warmSeparator: true }, handSet: [] }))).toBe(
			'demucs 1 job, kept loaded'
		);
		expect(
			settingsLine(row({ settings: { concurrency: 2, demucsJobs: 2, warmSeparator: false }, handSet: ['demucsJobs'] }))
		).toBe(`2 at once${SEP}demucs 2 jobs by hand, loaded per song`);
		// The first line's threads set by hand get a short tail; a download says nothing of them, or of one job at once.
		const hand: AttemptRow['handSet'] = ['threads', 'asrBatch'];
		expect(settingsLine(row({ settings: { demucsJobs: 1 }, handSet: hand }))).toBe(`demucs 1 job${SEP}threads by hand`);
		expect(
			settingsLine(row({ jobType: 'fetch', kind: 'fetch', settings: { concurrency: 1 }, handSet: hand }))
		).toBeNull();
		// A worker too old to say: no second line.
		expect(settingsLine(row())).toBeNull();
	});

	test('the warm-up shows only when it did not run, marked when set by hand (#4351)', () => {
		expect(settingsLine(row({ settings: { warmup: true, demucsJobs: 1 }, handSet: [] }))).toBe('demucs 1 job');
		expect(settingsLine(row({ settings: { warmup: false, demucsJobs: 1 }, handSet: [] }))).toBe(
			`no warm-up${SEP}demucs 1 job`
		);
		expect(settingsLine(row({ settings: { warmup: false }, handSet: ['warmup'] }))).toBe('no warm-up by hand');
	});

	test('the model cell: the stem model, the lyrics reader with the aligner id, the download source', () => {
		expect(modelCell(row({ model: 'htdemucs', modelLabel: 'Demucs v4' }))).toEqual({ label: 'Demucs v4' });
		expect(
			modelCell(
				row({ jobType: 'align', kind: 'align', asrModel: 'base', syncMode: 'word', aligner: 'HUBERT_ASR_LARGE' })
			)
		).toEqual({ label: 'Whisper base, word by word, HuBERT large', id: 'HUBERT_ASR_LARGE' });
		expect(
			modelCell(row({ jobType: 'align', kind: 'align', asrModel: 'small', syncMode: 'line', aligner: null }))
		).toEqual({ label: `Whisper small, line by line, ${t.admin.metrics.who.notRecorded}` });
		expect(modelCell(row({ jobType: 'fetch', kind: 'fetch' }))).toEqual({ label: 'YouTube (yt-dlp)' });
	});

	test('an id breaks only after its underscores', () => {
		expect(idBreaks('HUBERT_ASR_LARGE')).toEqual(['HUBERT_', 'ASR_', 'LARGE']);
	});
});

describe('the fail line', () => {
	test('with a singer: who kept their spot', () => {
		expect(failLine({ job: 'stems', worker: 'Stage GPU', reason: 'out-of-memory', singer: 'Kai' })).toBe(
			`Split the voice on Stage GPU: out of memory${SEP}Kai kept their spot`
		);
	});

	test('#4867: a singer who picked a ready song instead: ", picked {swap}" (A-06 AT-2)', () => {
		expect(
			failLine({ job: 'stems', worker: 'Stage GPU', reason: 'out-of-memory', singer: 'Kai', swap: 'Wonderwall' })
		).toBe(`Split the voice on Stage GPU: out of memory${SEP}Kai kept their spot, picked Wonderwall`);
	});

	test('with nobody waiting it says so; a hung try reads as the log does, an unknown reason as itself', () => {
		expect(failLine({ job: 'stems', worker: 'Kitchen laptop', reason: 'hung' })).toBe(
			`Split the voice on Kitchen laptop: stopped: no progress for 10 min${SEP}nobody was waiting`
		);
		expect(failLine({ job: 'stems', worker: 'Kitchen laptop', reason: 'odd' })).toBe(
			`Split the voice on Kitchen laptop: odd${SEP}nobody was waiting`
		);
	});
});
