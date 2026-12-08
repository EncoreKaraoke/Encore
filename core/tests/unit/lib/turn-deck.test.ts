// G-23 §3 row 3: the On deck card's When line.
import { expect, test } from 'bun:test';
import { deckPrefsOf, deckWhen } from '$lib/client/turn/deck';
import { SEP } from '$lib/copy/sep';

test('#3587: a key change sends the turn`s own guide preset (null follows the room), a guide change sends the word', () => {
	expect(deckPrefsOf({ keyShift: 0, guidePreset: null }, { keyShift: -1 })).toEqual({ keyShift: -1, guideLevel: null });
	expect(deckPrefsOf({ keyShift: 0, guidePreset: 1 }, { keyShift: 3 })).toEqual({ keyShift: 3, guideLevel: 1 });
	expect(deckPrefsOf({ keyShift: 2, guidePreset: null }, { guideLevel: 0 })).toEqual({ keyShift: 2, guideLevel: 0 });
});

test('a song on stage (R5-30: its singers are on the Now bar), nobody, and the estimate when the server sent it', () => {
	expect(deckWhen({ title: 'Mr Brightside' }, 4)).toBe(`After Mr Brightside${SEP}about 4 min`);
	expect(deckWhen({ title: 'Shallow' }, null)).toBe('After Shallow');
	expect(deckWhen(null, 3)).toBe('As soon as the TV is ready');
});
