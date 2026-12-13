// #4784: a re-separation cancelled while core checks its instrumental used to leave the files it wrote on disk until
// the next restart: the async check's stale branches returned without `#dropCancelled`, which the synchronous path runs.
import { test, expect } from 'bun:test';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { WorkerHub } from '$lib/server/jobs/worker-hub';
import { WorkerRegistry } from '$lib/server/jobs/registry';
import { JobRepository } from '$lib/server/jobs/repository';
import { requiredCapability } from '$lib/server/jobs/dispatch';
import { queueSidecarTask } from '$lib/server/media/sidecar';
import { PROTOCOL, type Media, type WorkerCommand } from '$lib/contract';

const T0 = 1_700_000_000_000;
const song = (): Media => ({
	id: 'm1',
	source: 'youtube',
	sourceRef: 'vid-m1',
	title: 'm1',
	durationSec: 200,
	stemStatus: 'ready',
	instrumentalRef: 'derived/stems/m1-instrumental.flac',
	vocalsRef: 'derived/stems/m1-vocals.flac'
});

for (const verdict of ['audible', 'silent', 'missing'] as const) {
	test(`an upgrade cancelled during its instrumental check (${verdict}) has its files deleted`, async () => {
		const jobs = new JobRepository(seedRows(migratedDb(), { media: ['m1'] }));
		const mediaById = new Map([['m1', song()]]);
		const sent: WorkerCommand[] = [];
		const deleted: string[] = [];
		let release!: () => void;
		const hub = new WorkerHub({
			jobs,
			registry: new WorkerRegistry(),
			mediaById,
			toWorker: (_w, cmd) => sent.push(cmd),
			broadcast: () => {},
			deleteRefs: (refs) => void deleted.push(...refs),
			now: () => T0,
			queueEntries: () => [],
			verifyInstrumental: () => new Promise((done) => (release = () => done(verdict)))
		});
		const job = jobs.enqueue('m1', 'stems-upgrade', Number.MAX_SAFE_INTEGER, T0);
		const capabilities = [requiredCapability('stems-upgrade')];
		hub.handle({
			type: 'worker:hello',
			workerId: 'w1',
			capabilities,
			concurrency: 1,
			version: '1',
			protocol: PROTOCOL
		});
		const assign = sent.find((c) => c.type === 'job:assign') as Extract<WorkerCommand, { type: 'job:assign' }>;
		expect(assign.jobId).toBe(job.id);
		hub.handle({ type: 'job:accept', workerId: 'w1', jobId: job.id });
		const tag = assign.params.outputTag!;
		const stems = {
			instrumental: `derived/stems/m1-${tag}-instrumental.flac`,
			vocals: `derived/stems/m1-${tag}-vocals.flac`
		};
		hub.handle({ type: 'job:complete', workerId: 'w1', jobId: job.id, mediaUri: 'x', artifacts: { stems } });

		jobs.cancel(job.id, T0); // the guest removed the turn while the check decoded
		release();
		await Bun.sleep(0);
		await queueSidecarTask('m1', async () => {});

		expect(deleted.sort()).toEqual([stems.instrumental, stems.vocals].sort());
		expect(mediaById.get('m1')!.instrumentalRef).toBe('derived/stems/m1-instrumental.flac');
	});
}
