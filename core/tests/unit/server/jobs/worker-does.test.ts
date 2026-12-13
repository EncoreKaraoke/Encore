// #2971: a worker's `does` is dispatch's own test, so a row never says "Download off" for a job the box routes to it.
import { expect, test } from 'bun:test';
import { DEFAULT_MODEL_PROFILE, type ModelProfile, type ProcessSettings } from '$lib/contract';
import { blockedTypes, routedSettings } from '$lib/server/admin/snapshot';
import { dispatchSettings, requiredCapability } from '$lib/server/jobs/dispatch';
import { workerDoes } from '$lib/server/jobs/saved-workers';

const on = (d: ReturnType<typeof workerDoes>) => [d.fetch, d.stems, d.align];
type SnapshotApp = Parameters<typeof blockedTypes>[0];

test("a real worker's capabilities read as Download, Stems and Lyrics on", () => {
	expect(on(workerDoes(['fetch:ytdlp', 'stems', 'align'], []))).toEqual([true, true, true]);
	// The bare `fetch` no worker sends is not a fetcher's capability.
	expect(workerDoes(['fetch', 'stems'], []).fetch).toBe(false);
});

test('each job type is on exactly when dispatch would route it there, and off when turned off', () => {
	const roformer = { defaultEngine: 'roformer' } as ProcessSettings;
	const caps = [requiredCapability('fetch', roformer), requiredCapability('stems', roformer), 'align'];
	expect(on(workerDoes(caps, [], roformer))).toEqual([true, true, true]);
	// The incumbent `stems` alone can't take a Roformer stems job, so it isn't on.
	expect(workerDoes(['fetch:ytdlp', 'stems', 'align'], [], roformer).stems).toBe(false);
	expect(on(workerDoes(caps, ['fetch'], roformer))).toEqual([false, true, true]);
});

test('under a quality ceiling the rows and the blocked types read the engine dispatch routes by (D-31)', () => {
	// Roformer, capped below it: dispatch resolves the pairing down to a Demucs one and routes on plain `stems`.
	const profile: ModelProfile = {
		...DEFAULT_MODEL_PROFILE,
		stems: { ...DEFAULT_MODEL_PROFILE.stems, engine: 'roformer', model: 'bs-roformer-1297' },
		maxQualityRank: 1
	};
	const routed = dispatchSettings({ profile });
	expect(requiredCapability('stems', routed)).toBe('stems');
	const caps = ['fetch:ytdlp', 'stems', 'align'];
	expect(on(workerDoes(caps, [], routed))).toEqual([true, true, true]);
	const app = {
		settings: { getProfile: () => profile },
		workerHub: { workers: () => [{ workerId: 'w1', capabilities: caps }] }
	} as unknown as SnapshotApp;
	expect(routedSettings(app)).toEqual(routed);
	expect(blockedTypes(app)).toEqual([]);
});

test('A-08: a job type turned off for the only worker that has it is blocked; another online one unblocks it (D-15 B3)', () => {
	const caps = ['fetch:ytdlp', 'stems', 'align'];
	const off: Record<string, string[]> = { w1: ['stems'] };
	const box = (ids: string[]) =>
		({
			settings: { getProfile: () => DEFAULT_MODEL_PROFILE },
			savedWorkers: { settings: (id: string) => ({ overrides: {}, off: off[id] ?? [] }) },
			workerHub: { workers: () => ids.map((workerId) => ({ workerId, capabilities: caps })) }
		}) as unknown as SnapshotApp;
	expect(blockedTypes(box(['w1']))).toEqual(['stems']);
	expect(blockedTypes(box(['w1', 'w2']))).toEqual([]);
	off.w1 = [];
	expect(blockedTypes(box(['w1']))).toEqual([]);
});
