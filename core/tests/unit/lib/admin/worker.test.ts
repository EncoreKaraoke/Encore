// A-08's pure parts: R4B-02's "last online worker for a job" test, which decides the confirm before turning it off.
import { expect, test } from 'bun:test';
import type { Worker } from '$lib/contract/state';
import { adminFixture } from '$lib/admin/fixtures';
import { lastOnlineFor, saveStep } from '$lib/admin/worker';

const NOW = Date.parse('2026-12-02T22:05:00.000Z');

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
