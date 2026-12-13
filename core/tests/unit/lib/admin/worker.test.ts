// A-08's pure parts: R4B-02's "last online worker for a job" test, which decides the confirm before turning it off.
import { expect, test } from 'bun:test';
import type { Worker } from '$lib/contract/state';
import { adminFixture } from '$lib/admin/fixtures';
import {
	ASR_STEPS,
	jobTypeOf,
	lastOnlineFor,
	machineLine,
	nearestStep,
	saveStep,
	STEM_STEPS,
	stemRank
} from '$lib/admin/worker';

test('#4868: a model on no step puts the thumb on the last step ranked at or below it; unranked, on Faster', () => {
	const stems = STEM_STEPS.map((s) => s.model);
	expect(nearestStep(stems, 'htdemucs_ft', stemRank)).toBe(1);
	const ranks: Record<string, number> = { htdemucs: 1, htdemucs_ft: 2, 'bs-roformer-1297': 4, between: 3 };
	expect(nearestStep(stems, 'between', (id) => ranks[id])).toBe(1);
	expect(nearestStep(stems, 'unranked', (id) => ranks[id])).toBe(0);
	const asr: Record<string, number> = { tiny: 1, base: 2, small: 3, medium: 4, 'large-v3': 5, turbo: 4.5 };
	expect(nearestStep(ASR_STEPS, 'turbo', (id) => asr[id])).toBe(ASR_STEPS.indexOf('medium'));
});

test("#4868: a running job's type, for the turn-off toast's tail", () => {
	expect(jobTypeOf('align-remake')).toBe('align');
	expect(jobTypeOf('fetch')).toBe('fetch');
	expect(jobTypeOf('stems-upgrade')).toBe('stems');
});

const NOW = Date.parse('2026-12-02T22:05:00.000Z');

test("#5202: A-08's machine line is OS and arch, not Python's platform string", () => {
	expect(machineLine('Linux-5.10.274-292.1158.x.aarch64-aarch64-with-glibc2.41 aarch64')).toBe('Linux · arm64');
	expect(machineLine('macOS-15.1-arm64-arm-64bit arm64')).toBe('macOS · arm64');
	expect(machineLine('Linux x86_64')).toBe('Linux x86_64');
	expect(machineLine('Plan9-4-sparc odd')).toBe('Plan9-4-sparc odd');
});

test('A-08-AT-04: with Stage GPU online, Kitchen laptop is not the last for stems', () => {
	const { workers } = adminFixture([], NOW);
	expect(lastOnlineFor(workers, 'kitchen-laptop', 'stems')).toBe(false);
});

test('A-08-AT-03: with Stage GPU offline, Kitchen laptop is the last online worker for stems', () => {
	const { workers } = adminFixture(['offline'], NOW);
	expect(lastOnlineFor(workers, 'kitchen-laptop', 'stems')).toBe(true);
	// An offline worker turning a job off never blocks anything, and nor does one that doesn't do it.
	expect(lastOnlineFor(workers, 'old-mini', 'align')).toBe(false);
	const off: Worker[] = workers.map((w) =>
		w.id === 'kitchen-laptop' ? { ...w, does: { ...w.does, stems: false } } : w
	);
	expect(lastOnlineFor(off, 'kitchen-laptop', 'stems')).toBe(false);
});

test("a worker with a problem (its model missing) doesn't take the job, as the prototype's takes() reads it", () => {
	const { workers } = adminFixture([], NOW);
	const stuck: Worker[] = workers.map((w) => (w.id === 'kitchen-laptop' ? w : { ...w, status: 'problem' }));
	expect(lastOnlineFor(stuck, 'kitchen-laptop', 'stems')).toBe(true);
});

test('an unknown worker is never the last', () => {
	expect(lastOnlineFor(adminFixture([], NOW).workers, 'nope', 'fetch')).toBe(false);
});

// #4993: a slider step on a model the worker lacks is refused with nothing sent; one it has, or no list, saves.
test('#4993: saveStep refuses a listed model that is not downloaded, and saves otherwise', async () => {
	const catalogue = {
		stems: [
			{ id: 'htdemucs', label: 'HT-Demucs', downloaded: true, rank: 0 },
			{ id: 'bs-roformer-1297', label: 'RoFormer', downloaded: false, rank: 2 }
		],
		asr: [],
		aligners: []
	} as never;
	const sent: string[] = [];
	const refused: string[] = [];
	const step = (cat: never | null, kind: 'stems' | 'asr', model: string) =>
		saveStep(
			cat,
			kind,
			model,
			async () => void sent.push(model),
			() => void refused.push(model)
		);
	await expect(step(catalogue, 'stems', 'bs-roformer-1297')).rejects.toThrow('model_missing');
	await expect(step(catalogue, 'stems', 'htdemucs_ft')).rejects.toThrow('model_missing');
	expect(sent).toEqual([]);
	expect(refused).toEqual(['bs-roformer-1297', 'htdemucs_ft']);
	await step(catalogue, 'stems', 'htdemucs');
	// No asr list (none reported), and no catalogue at all (offline): the server checks the save.
	await step(catalogue, 'asr', 'large-v3');
	await step(null, 'stems', 'bs-roformer-1297');
	expect(sent).toEqual(['htdemucs', 'large-v3', 'bs-roformer-1297']);
	expect(refused).toHaveLength(2);
});
