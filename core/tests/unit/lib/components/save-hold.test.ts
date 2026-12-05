// C-SET-01's hold (SaveHold): when the room's value ends the hold on a saved value.
import { expect, test } from 'bun:test';
import { endsHold } from '$lib/components/enc/save-hold.svelte';

test('the room caught up, or moved to a value this burst never sent: the hold ends', () => {
	// Saved 5 from 3: the room still at 3 keeps it; the room at 5 ends it.
	expect(endsHold(3, 5, 3, [5])).toBe(false);
	expect(endsHold(5, 5, 3, [5])).toBe(true);
	// A burst 3 → 4 → 5: 4's echo arriving first keeps the hold on 5.
	expect(endsHold(4, 5, 3, [4, 5])).toBe(false);
	// Another phone set 9: not ours, so the room's value shows.
	expect(endsHold(9, 5, 3, [4, 5])).toBe(true);
	// null is a value too (Songs per guest's No limit).
	expect(endsHold(null, 5, 3, [5])).toBe(true);
	expect(endsHold(null, null, 3, [null])).toBe(true);
});
