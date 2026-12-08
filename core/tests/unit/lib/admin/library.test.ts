import { test, expect } from 'bun:test';
import { madeWithLine } from '$lib/admin/library';
import { SEP } from '$lib/copy/sep';

test('A-12 made with: the stems model and worker, then the aligner; nothing extra when the tag says it', () => {
	const m = { stemsModel: 'nope-model', stemsWorker: 'Stage GPU', alignWorker: 'Laptop' };
	expect(madeWithLine({ state: 'ready', madeWith: m })).toBe(`nope-model on Stage GPU${SEP}lyrics on Laptop`);
	expect(madeWithLine({ state: 'ready', madeWith: { stemsModel: 'x', stemsWorker: 'w' } })).toBe('x on w');
	expect(madeWithLine({ state: 'ready', madeWith: null })).toBe('Made before the job log');
	expect(madeWithLine({ state: 'prep', madeWith: null })).toBe('');
	expect(madeWithLine({ state: 'cant', madeWith: {} })).toBe('');
});
