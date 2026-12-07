// G-23 §3 row 3: the On deck card's When line.
import { expect, test } from 'bun:test';
import { deckPrefsOf, deckWhen } from '$lib/client/turn/deck';

test('#3587: a key change sends the turn`s own guide preset (null follows the room), a guide change sends the word', () => {
	expect(deckPrefsOf({ keyShift: 0, guidePreset: null }, { keyShift: -1 })).toEqual({ keyShift: -1, guideLevel: null });
	expect(deckPrefsOf({ keyShift: 0, guidePreset: 1 }, { keyShift: 3 })).toEqual({ keyShift: 3, guideLevel: 1 });
	expect(deckPrefsOf({ keyShift: 2, guidePreset: null }, { guideLevel: 0 })).toEqual({ keyShift: 2, guideLevel: 0 });
});

test('one singer on stage, a duet (both names, the verb agreeing), nobody, and the estimate when the server sent it', () => {
	expect(deckWhen({ singer: 'Theo', partner: null, title: 'Mr Brightside' }, 4)).toBe(
		'After Theo finishes Mr Brightside · about 4 min'
	);
	expect(deckWhen({ singer: 'Priya', partner: 'Mina', title: 'Shallow' }, null)).toBe(
		'After Priya and Mina finish Shallow'
	);
	expect(deckWhen(null, 3)).toBe('As soon as the TV is ready');
});
