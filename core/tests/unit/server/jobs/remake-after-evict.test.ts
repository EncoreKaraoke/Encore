// #4029: Clear space evicts a song (forgetEvicted) while its re-separation is running. Its completion used to publish
// stems onto the unmade song, so Sing refused to make it ('ready') though it was never `readyToSing`.
import { test, expect } from 'bun:test';
import { migratedDb } from '$lib/server/db/test-db';
import { WorkerHub } from '$lib/server/jobs/worker-hub';
import { WorkerRegistry } from '$lib/server/jobs/registry';
import { JobRepository } from '$lib/server/jobs/repository';
import { processState, requestProcess, requestRemake } from '$lib/server/jobs/process';
import { forgetEvicted } from '$lib/server/media/retention';
import { AuthoritativeState } from '$lib/server/state/store';
import { readyToSing, type Media, type WorkerCommand } from '$lib/contract';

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

for (const kind of ['stems-remake', 'stems-upgrade'] as const) {
	test(`a ${kind} that completes after its song was evicted leaves the song makeable or made`, () => {
		const jobs = new JobRepository(migratedDb());
		const mediaById = new Map([['m1', song()]]);
		const sent: WorkerCommand[] = [];
		const hub = new WorkerHub({
			jobs,
			registry: new WorkerRegistry(),
			mediaById,
			toWorker: (_w, cmd) => sent.push(cmd),
			broadcast: () => {},
			now: () => T0,
			queueEntries: () => []
		});
		// The align that made the song is ready, as it would be.
		const align = jobs.enqueue('m1', 'align', 0, T0);
		jobs.assign(align.id, 'w0', null, T0);
		jobs.accept(align.id, null, T0);
		jobs.complete(align.id, T0);

		const job =
			kind === 'stems-remake'
				? requestRemake(mediaById.get('m1')!, { jobs, now: () => T0 })
				: jobs.enqueue('m1', 'stems-upgrade', Number.MAX_SAFE_INTEGER, T0);
		hub.handle({
			type: 'worker:hello',
			workerId: 'w1',
			capabilities: ['stems', 'stems:roformer'],
			concurrency: 1,
			version: '1'
		});
		const assign = sent.find((c) => c.type === 'job:assign') as Extract<WorkerCommand, { type: 'job:assign' }>;
		expect(assign.jobId).toBe(job.id);
		hub.handle({ type: 'job:accept', workerId: 'w1', jobId: job.id });

		// Clear space runs now: the song is not in the line, so it is evicted.
		forgetEvicted(mediaById.get('m1')!, jobs);

		const tag = assign.params.outputTag!;
		hub.handle({
			type: 'job:complete',
			workerId: 'w1',
			jobId: job.id,
			mediaUri: 'x',
			artifacts: {
				stems: {
					instrumental: `derived/stems/m1-${tag}-instrumental.flac`,
					vocals: `derived/stems/m1-${tag}-vocals.flac`
				}
			}
		});

		const m = mediaById.get('m1')!;
		const state = new AuthoritativeState();
		const deps = { jobs, mediaById, state, now: () => T0 + 1 };
		// Either the completion finished the song, or a guest's Sing can still make it. Today it is neither.
		const singable = readyToSing(m);
		const makeable = requestProcess('m1', deps, 'singer-1') !== null;
		const pending = jobs.findOutstandingForMedia('m1') !== null;
		expect({ singable, makeable, pending, state: processState('m1', deps) }).not.toEqual({
			singable: false,
			makeable: false,
			pending: false,
			state: 'ready'
		});
	});
}
