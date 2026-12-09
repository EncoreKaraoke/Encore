// #4303 (T-04 sections 3 and 4, TVS-20, R4C-26): the bottom band's host chip sits before the join mark and gives way
// when Next up's title would be cut under 8 em. The chip is in Who's here too, so the title wins.
import { expect, test } from 'bun:test';
import { hostFits, hostKey, remeasureHost } from '$lib/tv/stage/band-host';

const EM = 20;

test('the chip stays while the title fits, or is cut at 8 em or more', () => {
	// Whole title, chip shown.
	expect(hostFits({ title: 120, scroll: 120, em: EM, chip: null })).toBe(true);
	// Cut, but still 8 em wide.
	expect(hostFits({ title: 8 * EM, scroll: 400, em: EM, chip: null })).toBe(true);
});

test('the chip gives way when the title is cut under 8 em', () => {
	expect(hostFits({ title: 8 * EM - 1, scroll: 400, em: EM, chip: null })).toBe(false);
});

test('a short title under 8 em that is whole keeps the chip', () => {
	expect(hostFits({ title: 60, scroll: 60, em: EM, chip: null })).toBe(true);
});

test('hidden, the chip comes back only where the title would keep 8 em with it shown', () => {
	// The chip and its gap would take 100 from a 300-wide cut title: 200 is still 10 em.
	expect(hostFits({ title: 300, scroll: 500, em: EM, chip: 100 })).toBe(true);
	// From a 220-wide cut title: 120 is under 8 em, so it stays hidden.
	expect(hostFits({ title: 220, scroll: 500, em: EM, chip: 100 })).toBe(false);
	// A title that would still be whole with the chip back.
	expect(hostFits({ title: 200, scroll: 90, em: EM, chip: 100 })).toBe(true);
});

test('hidden, a new host or new locks are measured again; the same chip is not (#4411 review)', () => {
	const alex = hostKey({ id: 'p1', firstName: 'Alex' }, []);
	expect(remeasureHost(true, alex, hostKey({ id: 'p2', firstName: 'Alexandria' }, []))).toBe(true);
	expect(remeasureHost(true, alex, hostKey({ id: 'p1', firstName: 'Alex' }, ['skip']))).toBe(true);
	expect(remeasureHost(true, alex, hostKey({ id: 'p1', firstName: 'Alex' }, []))).toBe(false);
	// Never measured while shown, so nothing to go on.
	expect(remeasureHost(true, null, alex)).toBe(true);
	// Shown, it is measured as it is.
	expect(remeasureHost(false, null, alex)).toBe(false);
});
