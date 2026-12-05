// #2782 (H-10 §3 (a), §5): a disabled item in Discover's crate ⋯ says why.
import { expect, test } from 'bun:test';
import { shelfItemOff } from '$lib/client/discover/shelf-menu';

test('under 3 ready songs Feature is off and says "Needs 3 ready songs"; at 3 it is on', () => {
	expect(shelfItemOff({ readyCount: 2 }, false, false)).toEqual({ disabled: true, reason: 'Needs 3 ready songs' });
	expect(shelfItemOff({ readyCount: 3 }, false, false)).toEqual({ disabled: false });
});

test('offline every item is off and says changes wait, Stop featuring too', () => {
	const wait = { disabled: true, reason: "Changes wait until you're back." };
	expect(shelfItemOff({ readyCount: 5 }, false, true)).toEqual(wait);
	expect(shelfItemOff({ readyCount: 1 }, true, true)).toEqual(wait);
});

test('the featured crate can always be stopped online, whatever it holds now', () => {
	expect(shelfItemOff({ readyCount: 0 }, true, false)).toEqual({ disabled: false });
});
