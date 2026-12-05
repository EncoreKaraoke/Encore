// A-08 part 2's pure parts: which stems pairs a worker may pick, and the Faster ↔ Better steps.
import { expect, test } from 'bun:test';
import type { WorkerCatalogue } from '$lib/contract';
import { STEM_STEPS, stemOptions, stepOf } from '$lib/admin/worker';

const info = (id: string, downloaded = true) => ({ id, label: id, downloaded, rank: 0 });

test("A-08-AT-02: a model whose weights aren't on the worker is listed, not pickable", () => {
	const cat: WorkerCatalogue = {
		stems: [info('htdemucs'), info('htdemucs_ft'), info('htdemucs_6s')],
		aligners: [],
		asr: []
	};
	const byModel = Object.fromEntries(stemOptions(cat).map((o) => [o.model, o.missing]));
	expect(byModel['htdemucs_ft']).toBe(false);
	expect(byModel['bs-roformer-1297']).toBe(true);
	expect(stemOptions({ ...cat, stems: [...cat.stems, info('bs-roformer-1297', false)] }).at(-1)?.missing).toBe(true);
});

test('with no stems list (offline, or none reported) every built-in is offered, by rank', () => {
	const all = stemOptions(null);
	expect(all.every((o) => !o.missing)).toBe(true);
	expect(all.map((o) => o.model)).toEqual(['htdemucs', 'htdemucs_6s', 'htdemucs_ft', 'bs-roformer-1297']);
	expect(stemOptions({ stems: [], aligners: [], asr: [] }).every((o) => !o.missing)).toBe(true);
});

test('the slider has three steps, Faster to Better, and a hand-picked model is on none', () => {
	expect(STEM_STEPS.map((s) => s.model)).toEqual(['htdemucs', 'htdemucs_ft', 'bs-roformer-1297']);
	expect(stepOf('htdemucs_ft')).toBe(1);
	expect(stepOf('htdemucs_6s')).toBe(-1);
});
