import { test, expect } from 'bun:test';
import { madeWithLine } from '$lib/admin/library';

test('A-11 made with: the stems model and worker, then the aligner; nothing extra when the tag says it', () => {
	const m = { stemsModel: 'nope-model', stemsWorker: 'Stage GPU', alignWorker: 'Laptop' };
	expect(madeWithLine({ state: 'ready', madeWith: m })).toBe(
		'Stems: nope-model, on Stage GPU · Lyrics timed on Laptop'
	);
	expect(madeWithLine({ state: 'ready', madeWith: { stemsModel: 'x', stemsWorker: 'w' } })).toBe('Stems: x, on w');
	expect(madeWithLine({ state: 'ready', madeWith: null })).toBe('Made before the job log, details unknown');
	expect(madeWithLine({ state: 'prep', madeWith: null })).toBe('');
	expect(madeWithLine({ state: 'cant', madeWith: {} })).toBe('');
});
