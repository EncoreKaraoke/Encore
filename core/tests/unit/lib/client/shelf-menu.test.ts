// #2782 (H-10 §3 (a), §5): a disabled item in Discover's crate ⋯ says why; offline, the menu says it once (#2819 nit).
import { expect, test } from 'bun:test';
import { shelfItemOff } from '$lib/client/discover/shelf-menu';

test('under 3 ready songs Feature is off and says "Needs 3 ready songs"; at 3 it is on', () => {
	expect(shelfItemOff({ readyCount: 2 }, false, false)).toEqual({ disabled: true, reason: 'Needs 3 ready songs' });
	expect(shelfItemOff({ readyCount: 3 }, false, false)).toEqual({ disabled: false });
});

test('offline every item is off with no line of its own (the menu says it once); under 3 still says why', () => {
	expect(shelfItemOff({ readyCount: 5 }, false, true)).toEqual({ disabled: true });
	expect(shelfItemOff({ readyCount: 1 }, true, true)).toEqual({ disabled: true });
	expect(shelfItemOff({ readyCount: 2 }, false, true)).toEqual({ disabled: true, reason: 'Needs 3 ready songs' });
});

test('the featured crate can always be stopped online, whatever it holds now', () => {
	expect(shelfItemOff({ readyCount: 0 }, true, false)).toEqual({ disabled: false });
});
