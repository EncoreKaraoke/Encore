// G-23 §3 row 3: the On deck card's When line.
import { expect, test } from 'bun:test';
import { deckWhen } from '$lib/client/turn/deck';

test('one singer on stage, a duet (both names, the verb agreeing), nobody, and the estimate when the server sent it', () => {
	expect(deckWhen({ singer: 'Theo', partner: null, title: 'Mr Brightside' }, 4)).toBe(
		'After Theo finishes Mr Brightside · about 4 min'
	);
	expect(deckWhen({ singer: 'Priya', partner: 'Mina', title: 'Shallow' }, null)).toBe(
		'After Priya and Mina finish Shallow'
	);
	expect(deckWhen(null, 3)).toBe('As soon as the TV is ready');
});
