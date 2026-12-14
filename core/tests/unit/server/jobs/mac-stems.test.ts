// A Mac MLX worker's first separation runs melband-kim-vocal-2, not htdemucs (#4060): the #3955 bench measured it
// at about a tenth of roformer's time for the same quality. The swap is per worker, so a non-Mac worker's pick is
// unchanged, and a hand-set pick (the profile's pair, the worker's own override, a pinned remake, a quality cap)
// wins. melband ties roformer's rank, so no roformer upgrade is queued after it.
import { test, expect } from 'bun:test';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { leasedHub } from './leased-hub';
import { WorkerRegistry } from '$lib/server/jobs/registry';
import { JobRepository } from '$lib/server/jobs/repository';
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
const LINUX = ['stems', 'stems:roformer', 'align'];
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

function harness(own: Record<string, StoredWorkerSettings> = {}) {
	const db = seedRows(migratedDb(), { media: ['m1'] });
	const jobs = new JobRepository(db);
	const registry = new WorkerRegistry();
	const mediaById = new Map<string, Media>([
		['m1', { id: 'm1', source: 'youtube', sourceRef: 'vid-m1', title: 'm1', durationSec: 200, stemStatus: 'queued' }]
	]);
	const sent: WorkerCommand[] = [];
	const hub = leasedHub({
		queueEntries: () => [],
		jobs,
		registry,
		mediaById,
		toWorker: (_id, cmd) => void sent.push(cmd),
		broadcast: () => {},
		getSettings: () => withUpgrade,
		savedWorkers: { seen: () => true, catalogued: () => {}, settings: (id) => own[id] ?? null },
		now: () => T0
	});
	return { hub, jobs, mediaById, sent };
}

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

test("a Mac worker's own stems model override keeps it off melband", () => {
	const r = separate(MAC, { w1: { overrides: { stems: { model: 'htdemucs' } }, off: [] } });
	expect([r.params.engine, r.params.model]).toEqual(['demucs', 'htdemucs']);
});
