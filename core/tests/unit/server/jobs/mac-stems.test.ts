// A Mac MLX worker's first separation runs melband-kim-vocal-2, not htdemucs (#4060): the #3955 bench measured it
// at about a tenth of roformer's time for the same quality. The swap is per worker, so a non-Mac worker's pick is
// unchanged, and a hand-set pick (the profile's pair, the worker's own override, a pinned remake, a quality cap)
// wins. melband ties roformer's rank, so no roformer upgrade is queued after it.
import { test, expect } from 'bun:test';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { leasedHub } from './leased-hub';
import { WorkerRegistry } from '$lib/server/jobs/registry';
import { JobRepository } from '$lib/server/jobs/repository';
import { AttemptLedger } from '$lib/server/jobs/attempts-repository';
import { followUps, settingsOn, MAC_STEMS } from '$lib/server/jobs/dispatch';
import type { StoredWorkerSettings } from '$lib/server/jobs/saved-workers';
import {
	DEFAULT_EFFECTIVE_SETTINGS,
	DEFAULT_MODEL_PROFILE,
	processSettingsOf,
	type EffectiveSettings,
	type ModelProfile,
	type Media,
	type WorkerCommand
} from '$lib/contract';

const T0 = 1_700_000_000_000;
const MAC = ['stems', 'stems:melband-mlx', 'align'];
const LINUX = ['stems', 'stems:roformer', 'stems:melband', 'align'];
const STEMS = { jobType: 'stems', pinEngine: null, pinModel: null } as const;
const on = (capabilities: string[], over: { overridden?: boolean; maxQualityRank?: number | null } = {}) => ({
	capabilities,
	overridden: false,
	maxQualityRank: null,
	...over
});
const upgrading = (stems: Partial<ModelProfile['stems']> = {}, maxQualityRank: number | null = null) =>
	processSettingsOf({
		...DEFAULT_MODEL_PROFILE,
		stems: { ...DEFAULT_MODEL_PROFILE.stems, autoUpgrade: true, ...stems },
		maxQualityRank
	});
const pairOf = (s: ReturnType<typeof settingsOn>) => [s?.defaultEngine, s?.defaultModel];

test('a Mac MLX worker gets melband for a default stems job, with or without saved settings', () => {
	expect(pairOf(settingsOn(upgrading(), STEMS, on(MAC)))).toEqual(['melband', 'melband-kim-vocal-2']);
	expect(pairOf(settingsOn(undefined, STEMS, on(MAC)))).toEqual([MAC_STEMS.engine, MAC_STEMS.model]);
});

test('a non-Mac worker, or no worker, keeps the profile pick', () => {
	const s = upgrading();
	expect(settingsOn(s, STEMS, on(LINUX))).toBe(s);
	expect(settingsOn(s, STEMS, undefined)).toBe(s);
});

test('a hand-set pick wins over the Mac default', () => {
	const s = upgrading();
	expect(settingsOn(s, STEMS, on(MAC, { overridden: true }))).toBe(s);
	const roformer = upgrading({ engine: 'roformer', model: 'bs-roformer-1297' });
	expect(settingsOn(roformer, STEMS, on(MAC))).toBe(roformer);
	const pinned = { jobType: 'stems', pinEngine: 'demucs', pinModel: 'htdemucs_ft' } as const;
	expect(pairOf(settingsOn(s, pinned, on(MAC)))).toEqual(['demucs', 'htdemucs_ft']);
	expect(settingsOn(s, STEMS, on(MAC, { maxQualityRank: 10 }))).toBe(s);
});

test('only a first separation swaps: an upgrade or an align job on a Mac is untouched', () => {
	const s = upgrading();
	expect(settingsOn(s, { ...STEMS, jobType: 'stems-upgrade' }, on(MAC))).toBe(s);
	expect(settingsOn(s, { ...STEMS, jobType: 'align' }, on(MAC))).toBe(s);
});

test('no roformer upgrade follows a Mac melband run, while one still follows htdemucs elsewhere', () => {
	const s = upgrading();
	expect(followUps('stems', settingsOn(s, STEMS, on(MAC)))).not.toContain('stems-upgrade');
	expect(followUps('stems', settingsOn(s, STEMS, on(LINUX)))).toContain('stems-upgrade');
});

// Through the hub: what the worker is sent, what the song records, and what is queued after.

const withUpgrade: EffectiveSettings = {
	...DEFAULT_EFFECTIVE_SETTINGS,
	profile: {
		...DEFAULT_EFFECTIVE_SETTINGS.profile,
		stems: { ...DEFAULT_EFFECTIVE_SETTINGS.profile.stems, autoUpgrade: true }
	}
};

function harness(own: Record<string, StoredWorkerSettings> = {}, verify?: () => Promise<'audible'>) {
	const db = seedRows(migratedDb(), { media: ['m1', 'm-old'] });
	const attempts = new AttemptLedger(db);
	const jobs = new JobRepository(db, attempts);
	const registry = new WorkerRegistry();
	const mediaById = new Map<string, Media>([
		['m1', { id: 'm1', source: 'youtube', sourceRef: 'vid-m1', title: 'm1', durationSec: 200, stemStatus: 'queued' }]
	]);
	const sent: WorkerCommand[] = [];
	const hub = leasedHub({
		queueEntries: () => [],
		jobs,
		attempts,
		registry,
		mediaById,
		toWorker: (_id, cmd) => void sent.push(cmd),
		broadcast: () => {},
		getSettings: () => withUpgrade,
		savedWorkers: { seen: () => true, catalogued: () => {}, settings: (id) => own[id] ?? null },
		verifyInstrumental: verify,
		now: () => T0
	});
	return { hub, jobs, attempts, registry, mediaById, sent };
}

const hello = (workerId: string, capabilities: string[]) =>
	({ type: 'worker:hello', workerId, capabilities, concurrency: 1, version: '1' }) as const;
const complete = (workerId: string, jobId: string) =>
	({
		type: 'job:complete',
		workerId,
		jobId,
		mediaUri: 'x',
		artifacts: { stems: { instrumental: 'derived/stems/m1-instrumental.flac' } }
	}) as const;
const queuedOf = (jobs: JobRepository) => jobs.listByStatus('queued', 'assigned').map((j) => j.jobType);

function separate(capabilities: string[], own: Record<string, StoredWorkerSettings> = {}) {
	const h = harness(own);
	const job = h.jobs.enqueue('m1', 'stems', 0, T0);
	h.hub.handle({ type: 'worker:hello', workerId: 'w1', capabilities, concurrency: 1, version: '1' });
	const assign = h.sent.find((c) => c.type === 'job:assign') as Extract<WorkerCommand, { type: 'job:assign' }>;
	h.hub.handle({ type: 'job:accept', workerId: 'w1', jobId: job.id });
	h.hub.handle({
		type: 'job:complete',
		workerId: 'w1',
		jobId: job.id,
		mediaUri: 'x',
		artifacts: { stems: { instrumental: 'derived/stems/m1-instrumental.flac' } }
	});
	const queued = h.jobs.listByStatus('queued', 'assigned').map((j) => j.jobType);
	return { params: assign.params, separator: h.mediaById.get('m1')!.separator, queued };
}

test('a Mac worker is sent melband, the song records melband, and no stems-upgrade is queued', () => {
	const r = separate(MAC);
	expect([r.params.engine, r.params.model]).toEqual(['melband', 'melband-kim-vocal-2']);
	expect(r.separator).toEqual({ engine: 'melband', model: 'melband-kim-vocal-2' });
	expect(r.queued).not.toContain('stems-upgrade');
});

test('a non-Mac worker is sent htdemucs as before, and its roformer upgrade is still queued', () => {
	const r = separate(LINUX);
	expect([r.params.engine, r.params.model]).toEqual(['demucs', 'htdemucs']);
	expect(r.separator).toEqual({ engine: 'demucs', model: 'htdemucs' });
	expect(r.queued).toContain('stems-upgrade');
});

test('no upgrade is queued when no connected worker can run it (#6071)', () => {
	const r = separate(['stems', 'align']);
	expect(r.separator).toEqual({ engine: 'demucs', model: 'htdemucs' });
	expect(r.queued).toEqual(['align']);
});

test('the skipped upgrade is queued once a worker that can run it connects (#6077)', () => {
	const h = harness({});
	const join = (workerId: string, capabilities: string[]) =>
		h.hub.handle({ type: 'worker:hello', workerId, capabilities, concurrency: 1, version: '1' });
	const upgrades = () =>
		h.jobs.listByStatus('queued', 'assigned', 'running').filter((j) => j.jobType === 'stems-upgrade');
	const job = h.jobs.enqueue('m1', 'stems', 7, T0);
	join('w1', ['stems', 'align']);
	h.hub.handle({ type: 'job:accept', workerId: 'w1', jobId: job.id });
	h.hub.handle(complete('w1', job.id));
	expect(upgrades()).toEqual([]);
	// Another worker without the upgrade's capability changes nothing; one with it gets the upgrade.
	join('w2', ['stems']);
	expect(upgrades()).toEqual([]);
	join('w3', LINUX);
	expect(upgrades().map((j) => [j.mediaId, j.priority])).toEqual([['m1', 7]]);
	// Queued once: a later hello does not queue it again.
	join('w4', LINUX);
	expect(upgrades()).toHaveLength(1);
});

test("a Mac worker's own stems model override keeps it off melband", () => {
	const r = separate(MAC, { w1: { overrides: { stems: { model: 'htdemucs' } }, off: [] } });
	expect([r.params.engine, r.params.model]).toEqual(['demucs', 'htdemucs']);
});

test('a Mac gone before its completion is checked, or overridden meanwhile, still records melband', async () => {
	let audible: (v: 'audible') => void = () => {};
	const own: Record<string, StoredWorkerSettings> = {};
	const h = harness(own, () => new Promise((resolve) => (audible = resolve)));
	const job = h.jobs.enqueue('m1', 'stems', 0, T0);
	h.hub.handle(hello('w1', MAC));
	h.hub.handle({ type: 'job:accept', workerId: 'w1', jobId: job.id });
	h.hub.handle(complete('w1', job.id));
	// The instrumental check is still decoding: the Mac's socket closes and an admin pins it to htdemucs.
	h.registry.remove('w1');
	own.w1 = { overrides: { stems: { model: 'htdemucs' } }, off: [] };
	audible('audible');
	await Bun.sleep(0);
	expect(h.mediaById.get('m1')!.separator).toEqual({ engine: 'melband', model: 'melband-kim-vocal-2' });
	expect(queuedOf(h.jobs)).not.toContain('stems-upgrade');
});

test('a job a Mac gave back is ranked by the worker that ran it, and gets its upgrade', () => {
	const h = harness();
	const job = h.jobs.enqueue('m1', 'stems', 0, T0);
	h.hub.handle(hello('w1', MAC));
	h.hub.handle(hello('w2', LINUX));
	// The Mac hands it back as it goes, so the requeue goes to the Linux worker.
	h.registry.remove('w1');
	h.hub.handle({ type: 'job:reject', workerId: 'w1', jobId: job.id, reason: 'no free slots' });
	h.hub.dispatch();
	const assigns = h.sent.filter((c) => c.type === 'job:assign') as Extract<WorkerCommand, { type: 'job:assign' }>[];
	expect(assigns.map((a) => a.params.engine)).toEqual(['melband', 'demucs']);
	h.hub.handle({ type: 'job:accept', workerId: 'w2', jobId: job.id });
	h.hub.handle(complete('w2', job.id));
	expect(h.mediaById.get('m1')!.separator).toEqual({ engine: 'demucs', model: 'htdemucs' });
	expect(queuedOf(h.jobs)).toContain('stems-upgrade');
});

test('a cancelled stems job leaves no sent pair behind', () => {
	const h = harness();
	const job = h.jobs.enqueue('m1', 'stems', 0, T0);
	h.hub.handle(hello('w1', MAC));
	expect(h.hub.sentPair(job.id)).toEqual({ defaultEngine: 'melband', defaultModel: 'melband-kim-vocal-2' });
	h.jobs.cancel(job.id, T0);
	h.hub.dispatch();
	expect(h.hub.sentPair(job.id)).toBeUndefined();
});

test("'Test this worker' sends a Mac the pair its songs run", async () => {
	const h = harness();
	h.hub.handle(hello('w1', MAC));
	expect(h.hub.tests.start('w1')).toHaveProperty('testId');
	await Bun.sleep(0); // the sample is written before the first step goes
	const assign = h.sent.find((c) => c.type === 'job:assign' && c.jobType === 'stems');
	expect(assign && 'params' in assign && [assign.params.engine, assign.params.model]).toEqual([
		'melband',
		'melband-kim-vocal-2'
	]);
});

// The estimates read runs of the pair a Mac runs, not the profile's (#4060's follow-up).

/** A finished run of `sec` seconds over 100 s of audio, long before T0. */
function seedRun(a: AttemptLedger, id: string, jobType: 'stems' | 'align', sec: number, engine = '', model = '') {
	a.open({ id, mediaId: 'm-old', processingId: 'p-old', jobType }, T0 - 500_000);
	a.assigned(id, 'w-old', { audioSec: 100, engine: engine || null, model: model || null }, T0 - 500_000);
	a.started(id, T0 - 400_000);
	a.closed(id, 'ready', T0 - 400_000 + sec * 1000);
}
function seeded() {
	const h = harness();
	seedRun(h.attempts, 'd', 'stems', 50, 'demucs-mlx', 'htdemucs'); // 0.5 s per s of audio
	seedRun(h.attempts, 'mb', 'stems', 10, 'melband', 'melband-kim-vocal-2'); // 0.1
	seedRun(h.attempts, 'a', 'align', 10); // 0.1
	return h;
}

test("a fresh pick's make time reads melband's runs while every separator is a Mac, the profile's in a mixed fleet", () => {
	const h = seeded();
	h.hub.handle(hello('mac', MAC));
	expect(h.hub.makeSecPerAudioSec('local')).toBeCloseTo(0.2, 6);
	h.hub.handle(hello('linux', LINUX));
	expect(h.hub.makeSecPerAudioSec('local')).toBeCloseTo(0.6, 6);
});

test("a song separating on a Mac is promised by melband's rate, even beside a Linux worker", () => {
	const h = seeded();
	h.jobs.enqueue('m1', 'stems', 0, T0);
	h.hub.handle(hello('mac', MAC));
	h.hub.handle(hello('linux', LINUX));
	// 200 s of audio: 20 s of melband and 20 s of align, where htdemucs's runs would say 100 s and 20 s.
	expect(h.hub.readyIn().get('m1')?.sec).toBe(40);
});
