import { expect, test } from 'bun:test';
import type { AddAllReport } from '$lib/contract';
import { fitsOf, nothingWhyOf, rowsOf, stillWaiting, toastOf } from '$lib/client/playlists/addall';
import { SEP } from '$lib/copy/sep';

// ENC-PL-116 (G-16 §3, §5, §6): what fits, the summary's rows, and the toast.

const r = (o: Partial<AddAllReport>): AddAllReport => ({
	ready: 0,
	needPrep: 0,
	cantMake: 0,
	already: 0,
	dontFit: 0,
	...o
});

test('G-16 §7: ready and prep fit, less what doesn’t fit your picks', () => {
	expect(fitsOf(r({ ready: 5, cantMake: 1 }))).toBe(5);
	expect(fitsOf(r({ ready: 2, needPrep: 1 }))).toBe(3);
	expect(fitsOf(r({ ready: 4, needPrep: 1, dontFit: 2 }))).toBe(3);
	expect(fitsOf(r({ already: 3 }))).toBe(0);
});

test('G-16 §3: a row only when it counts something', () => {
	expect(rowsOf(r({ ready: 5, cantMake: 1 })).map((x) => x.text.join(''))).toEqual([
		'5 ready',
		"1 can't be made tonight"
	]);
	expect(rowsOf(r({ already: 1 })).map((x) => x.kind)).toEqual(['already']);
	// The count's words are the bold part (§3).
	expect(rowsOf(r({ ready: 1 }))[0]!.text).toEqual(['1 ready', '']);
	expect(rowsOf(r({ ready: 3, needPrep: 2, dontFit: 2 })).map((x) => x.text.join(''))).toEqual([
		'3 ready',
		'2 need about 2 min to get ready',
		'Only 3 fit your picks right now'
	]);
	// None fitting: no "Only 0 fit" row; the button's reason says the picks are full.
	const full = r({ needPrep: 1, already: 3, dontFit: 1 });
	expect(rowsOf(full).map((x) => x.kind)).toEqual(['prep', 'already']);
	expect(nothingWhyOf(full)).toBe("That's all you can have in the line for now. One of yours has to play first.");
	expect(nothingWhyOf(r({ already: 3 }))).toBe("Every song is already in your songs or can't be made tonight.");
});

test('G-16 §6: the toast names the count, what can’t be made and your place; nothing added says why', () => {
	expect(toastOf(r({ ready: 5, cantMake: 1, added: ['a', 'b', 'c', 'd', 'e'] }), 'Road trip', 3)).toBe(
		`5 added from Road trip${SEP}1 can't be made tonight. You're 3rd.`
	);
	expect(toastOf(r({ ready: 2, added: ['a', 'b'] }), 'Road trip', null)).toBe('2 added from Road trip');
	expect(toastOf(r({ already: 4, added: [] }), 'Road trip', 1)).toBe('All of Road trip is already in your songs');
	expect(toastOf(r({ cantMake: 2, added: [] }), 'Road trip', 1)).toBe('Nothing here can be made tonight');
	// Your picks filled between the preview and the add: the add answers 200 with none added and `dontFit`.
	expect(toastOf(r({ needPrep: 2, dontFit: 2, added: [] }), 'Road trip', null)).toBe(
		"That's all you can have in the line for now. One of yours has to play first."
	);
	// #5299: the list's name never came: the toast still reads.
	expect(toastOf(r({ ready: 2, added: ['t1', 't2'] }), '', null)).toBe('2 added from your playlist');
});

test('#5298: the Undo leaves a new turn that went on stage, and one no longer in the line', () => {
	const line = new Set(['t1', 't2']);
	expect(stillWaiting(['t1', 't2', 't3'], (id) => line.has(id), 't1')).toEqual(['t2']);
	expect(stillWaiting(['t1', 't2'], (id) => line.has(id), null)).toEqual(['t1', 't2']);
});
