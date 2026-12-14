// ENC-API-083 (03 D-15 B6): which worker a job goes to. Eligible = capable, the job type on, the job's model
// downloaded; score = (preferGpu ∧ gpu)·100 + model rank·10 + free slots; a job that prefers a GPU waits for a busy one
// and goes to a CPU worker once it has waited past `cpuFallbackAfterSec`.
import { expect, test } from 'bun:test';
import { planAssignments, requiredCapability, routeFactsFor } from '$lib/server/jobs/dispatch';
import type { WorkerSession } from '$lib/server/jobs/registry';
import {
	DEFAULT_MODEL_PROFILE,
	processSettingsOf,
	type Job,
	type JobType,
	type ModelInfo,
	type WorkerCatalogue
} from '$lib/contract';

const T0 = 1_700_000_000_000;
const SETTINGS = processSettingsOf(DEFAULT_MODEL_PROFILE);
const STEMS = SETTINGS.defaultModel || SETTINGS.defaultEngine;
const UPGRADE = SETTINGS.upgradeModel || SETTINGS.upgradeEngine;

const model = (id: string, rank: number, downloaded = true): ModelInfo => ({ id, label: id, downloaded, rank });
const catalogue = (stems: ModelInfo[], aligners: ModelInfo[] = []): WorkerCatalogue => ({ stems, aligners, asr: [] });

/**
 * The 3-worker fixture.
 * - `studio`: a CUDA box. It makes stems (the default model, rank 2; the upgrade model listed but not downloaded)
 *   and aligns (the profile's aligner, rank 1). One slot.
 * - `laptop`: a CPU box. It makes stems (rank 1), aligns (rank 2) and fetches. Two slots.
 * - `mini`: a CPU box that does everything, but its stems are turned off (A-08). Three slots.
 */
function fixture(slots: Partial<Record<'studio' | 'laptop' | 'mini', number>> = {}): WorkerSession[] {
	const w = (id: string, free: number, caps: string[], cat: WorkerCatalogue, gpu: boolean): WorkerSession => ({
		workerId: id,
		capabilities: caps,
		concurrency: free,
		version: '1',
		slotsFree: free,
		lastSeen: T0,
		host: { accelerator: gpu ? 'cuda' : 'cpu' },
		catalogue: cat
	});
	const stemsCaps = (jt: JobType) => requiredCapability(jt, SETTINGS);
	const caps = [stemsCaps('stems'), stemsCaps('stems-upgrade'), 'stems', 'align', 'stems-remake'];
	return [
		w(
			'studio',
			slots.studio ?? 1,
			caps,
			catalogue([model(STEMS, 2), model(UPGRADE, 3, false)], [model(SETTINGS.aligner, 1)]),
			true
		),
		w(
			'laptop',
			slots.laptop ?? 2,
			[...caps, stemsCaps('fetch'), 'align-remake'],
			catalogue([model(STEMS, 1), model(UPGRADE, 1)], [model(SETTINGS.aligner, 2)]),
			false
		),
		w(
			'mini',
			slots.mini ?? 3,
			[...caps, stemsCaps('fetch'), 'align-remake'],
			catalogue([model(STEMS, 1)], [model(SETTINGS.aligner, 1)]),
			false
		)
	];
}

const OFF: Record<string, JobType[]> = { mini: ['stems'] };
const facts = (now = T0, profile = DEFAULT_MODEL_PROFILE) =>
	routeFactsFor({ now, settings: SETTINGS, profile, off: (id) => OFF[id] ?? [] });
const capabilityFor = (j: { jobType: JobType }) => requiredCapability(j.jobType, SETTINGS);

function job(id: string, jobType: JobType, updatedAt = T0): Job {
	return {
		id,
		mediaId: `m-${id}`,
		processingId: `p-${id}`,
		singerId: null,
		jobType,
		status: 'queued',
		priority: 0,
		attempts: 0,
		maxAttempts: 3,
		workerId: null,
		stage: null,
		progressPct: 0,
		etaSec: null,
		error: null,
		leaseExpiresAt: null,
		createdAt: updatedAt,
		updatedAt
	};
}
const pick = (j: Job, workers = fixture(), now = T0) =>
	planAssignments([j], workers, capabilityFor, () => false, facts(now))[0]?.workerId ?? null;

test('D-15 B6: over the 3-worker fixture, each job type goes to the documented worker', () => {
	// stems: the GPU is preferred (100) over more free CPU slots.
	expect(pick(job('s', 'stems'))).toBe('studio');
	// stems-remake: a stems job too, so the same.
	expect(pick(job('r', 'stems-remake'))).toBe('studio');
	// stems-upgrade: the studio lists the upgrade model as not downloaded, so the laptop, which has it, takes it;
	// the mini has stems turned off.
	expect(pick(job('u', 'stems-upgrade'))).toBe('laptop');
	// align: no GPU preference; the laptop's aligner ranks 2 (20 + 2 free) over the mini's 1 (10 + 3 free).
	expect(pick(job('a', 'align'))).toBe('laptop');
	// align-remake: the studio cannot; the same score rule picks the laptop.
	expect(pick(job('ar', 'align-remake'))).toBe('laptop');
	// fetch: no model; the most free slots, the mini (its stems are off, not its fetch).
	expect(pick(job('f', 'fetch'))).toBe('mini');
});

test('D-15 B6: a stems job waits for the busy GPU, and goes to the CPU worker after 61 s', () => {
	const busy = fixture({ studio: 0 });
	expect(pick(job('s', 'stems', T0), busy, T0 + 60_000)).toBeNull();
	expect(pick(job('s', 'stems', T0), busy, T0 + 61_000)).toBe('laptop');
	// The mini, with more free slots, is never picked: stems are off there.
});

test('#4684: the GPU wait counts from when the attempt was queued, so a later reprioritize does not restart it', () => {
	const busy = fixture({ studio: 0 });
	// A queue add of the same song lowered its priority 59 s in, which moves `updatedAt`, not the attempt's queue time.
	const reprioritized = job('s', 'stems', T0 + 59_000);
	const route = { ...facts(T0 + 61_000), queuedAt: () => T0 };
	expect(planAssignments([reprioritized], busy, capabilityFor, () => false, route)[0]?.workerId).toBe('laptop');
	// Without a ledger it reads `updatedAt`, as before.
	expect(pick(reprioritized, busy, T0 + 61_000)).toBeNull();
});

test('D-15 B6: without preferGpuForStems, rank and free slots decide', () => {
	const noGpu = { ...DEFAULT_MODEL_PROFILE, preferGpuForStems: false };
	const planned = planAssignments([job('s', 'stems')], fixture(), capabilityFor, () => false, facts(T0, noGpu));
	// studio: 2·10 + 1 = 21; laptop: 1·10 + 2 = 12.
	expect(planned).toEqual([{ jobId: 's', workerId: 'studio' }]);
	const busyGpu = fixture({ studio: 0 });
	const busy = planAssignments([job('s', 'stems')], busyGpu, capabilityFor, () => false, facts(T0, noGpu));
	expect(busy).toEqual([{ jobId: 's', workerId: 'laptop' }]);
});

test('D-15 B6: when no capable worker has the model downloaded, any capable worker may fetch it', () => {
	const workers = fixture();
	for (const w of workers) w.catalogue = catalogue([model(STEMS, 1, false), model(UPGRADE, 1, false)]);
	expect(pick(job('u', 'stems-upgrade'), workers)).toBe('studio');
});

test('D-15 B6: without route facts, routing is the most free slots, as before', () => {
	expect(planAssignments([job('s', 'stems')], fixture(), capabilityFor)).toEqual([{ jobId: 's', workerId: 'mini' }]);
});

// #4060: a Mac is sent melband for a default stems job, so it is ranked by melband, not by the profile's htdemucs.
test('a Mac is ranked and checked for download by the pair it will be sent', () => {
	const box = (id: string, free: number, stems: ModelInfo[]): WorkerSession => ({
		workerId: id,
		capabilities: ['stems'],
		concurrency: free,
		version: '1',
		slotsFree: free,
		lastSeen: T0,
		host: { accelerator: 'cpu' },
		catalogue: catalogue(stems)
	});
	const MELBAND = { ...SETTINGS, defaultEngine: 'melband', defaultModel: 'melband-kim-vocal-2' } as const;
	const on = (w: WorkerSession) => (w.workerId === 'mac' ? MELBAND : SETTINGS);
	const route = (workers: WorkerSession[], withOn: boolean) =>
		planAssignments(
			[job('s', 'stems')],
			workers,
			capabilityFor,
			() => false,
			routeFactsFor({
				now: T0,
				settings: SETTINGS,
				profile: DEFAULT_MODEL_PROFILE,
				off: () => [],
				...(withOn ? { on } : {})
			})
		)[0]?.workerId;
	const linux = box('linux', 3, [model('htdemucs', 10)]);
	const mac = box('mac', 1, [model('htdemucs', 10), model('melband-kim-vocal-2', 35)]);
	// By the profile's htdemucs both rank 10, and the Linux box's free slots win; by what each is sent, melband's 35 does.
	expect(route([linux, mac], false)).toBe('linux');
	expect(route([linux, mac], true)).toBe('mac');
	// A Mac that lists melband as not downloaded waits while the Linux box has its own pair.
	const fresh = box('mac', 1, [model('htdemucs', 10), model('melband-kim-vocal-2', 35, false)]);
	expect(route([linux, fresh], true)).toBe('linux');
});
