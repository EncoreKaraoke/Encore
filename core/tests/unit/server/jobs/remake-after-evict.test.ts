// #4029: Clear space evicts a song (forgetEvicted) while its remake is running. Its completion used to publish onto
// the unmade song, so Sing refused to make it ('ready') though it was never `readyToSing`. Now it publishes nothing,
// and the files it wrote are deleted.
import { test, expect } from 'bun:test';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { WorkerHub } from '$lib/server/jobs/worker-hub';
import { WorkerRegistry } from '$lib/server/jobs/registry';
import { JobRepository } from '$lib/server/jobs/repository';
import { processState, requestProcess, requestRemake } from '$lib/server/jobs/process';
import { forgetEvicted } from '$lib/server/media/retention';
import { queueSidecarTask } from '$lib/server/media/sidecar';
import { AuthoritativeState } from '$lib/server/state/store';
import { PROTOCOL, type Media, type WorkerCommand, type WorkerMessage } from '$lib/contract';

const T0 = 1_700_000_000_000;

const song = (): Media => ({
	id: 'm1',
	source: 'youtube',
	sourceRef: 'vid-m1',
	title: 'm1',
	durationSec: 200,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	lyricsRef: 'derived/lyrics/m1.json',
	instrumentalRef: 'derived/stems/m1-instrumental.flac',
	vocalsRef: 'derived/stems/m1-vocals.flac',
	separator: { engine: 'demucs', model: 'htdemucs' }
});

const drained = () => queueSidecarTask('m1', async () => {});

/** What each kind's worker writes under its own tag. */
function output(kind: 'stems-remake' | 'stems-upgrade' | 'align-remake', tag: string) {
	if (kind !== 'align-remake') {
		const stems = {
			instrumental: `derived/stems/m1-${tag}-instrumental.flac`,
			vocals: `derived/stems/m1-${tag}-vocals.flac`
		};
		return { refs: [stems.instrumental, stems.vocals], artifacts: { stems } };
	}
	const ref = `derived/lyrics/m1-${tag}-lrclib-word.json`;
	const candidate = {
		ref,
		textSource: 'lrclib',
		textConfidence: 'high',
		timing: 'word',
		timingConfidence: 'high',
		language: 'en',
		createdAt: 2
	} as const;
	return { refs: [ref], artifacts: { lyrics: { uri: ref, candidates: [candidate] } } };
}

for (const kind of ['stems-remake', 'stems-upgrade', 'align-remake'] as const) {
	test(`a ${kind} that completes after its song was evicted publishes nothing and its files go`, async () => {
		const jobs = new JobRepository(seedRows(migratedDb(), { media: ['m1'], participants: ['singer-1'] }));
		const mediaById = new Map([['m1', song()]]);
		const sent: WorkerCommand[] = [];
		const deleted: string[] = [];
		const hub = new WorkerHub({
			jobs,
			registry: new WorkerRegistry(),
			mediaById,
			toWorker: (_w, cmd) => sent.push(cmd),
			broadcast: () => {},
			deleteRefs: (refs) => void deleted.push(...refs),
			now: () => T0,
			queueEntries: () => []
		});
		// The align that made the song is ready, as it would be.
		const align = jobs.enqueue('m1', 'align', 0, T0);
		jobs.assign(align.id, 'w0', null, T0);
		jobs.accept(align.id, null, T0);
		jobs.complete(align.id, T0);

		const job =
			kind === 'stems-upgrade'
				? jobs.enqueue('m1', 'stems-upgrade', Number.MAX_SAFE_INTEGER, T0)
				: requestRemake(mediaById.get('m1')!, { jobs, now: () => T0 }, kind);
		hub.handle({
			type: 'worker:hello',
			workerId: 'w1',
			capabilities: ['stems', 'stems:roformer', 'align'],
			concurrency: 1,
			version: '1',
			protocol: PROTOCOL
		});
		const assign = sent.find((c) => c.type === 'job:assign') as Extract<WorkerCommand, { type: 'job:assign' }>;
		expect(assign.jobId).toBe(job.id);
		hub.handle({ type: 'job:accept', workerId: 'w1', jobId: job.id });

		// Clear space runs now: the song is not in the line, so it is evicted.
		forgetEvicted(mediaById.get('m1')!, jobs);

		const { refs, artifacts } = output(kind, assign.params.outputTag!);
		const complete: WorkerMessage = { type: 'job:complete', workerId: 'w1', jobId: job.id, mediaUri: 'x', artifacts };
		hub.handle(complete);

		const m = mediaById.get('m1')!;
		expect(m.instrumentalRef).toBeUndefined();
		expect(m.lyricsRef).toBeUndefined();
		expect(m.lyricsCandidates).toEqual([]);
		const deps = { jobs, mediaById, state: new AuthoritativeState(), now: () => T0 + 1 };
		expect(processState('m1', deps)).toBe('processable');
		expect(requestProcess('m1', deps, 'singer-1')).not.toBeNull();
		await drained();
		expect(deleted.sort()).toEqual([...refs].sort());
	});
}
