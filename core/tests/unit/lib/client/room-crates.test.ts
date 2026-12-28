import { expect, test } from 'bun:test';
import type { CrateSummary } from '$lib/contract';
import { crateRowValue, roomCrateOrder, starterNames } from '$lib/client/room/crates';
import { SEP } from '$lib/copy/sep';

// ENC-ROOM-412 (C-12 §3, §5, §8; D-09, D-42), ENC-NGSET-006: the room's crate rows: values, order and the starter names.

const crate = (id: string, name: string, extra: Partial<CrateSummary> = {}): CrateSummary => ({
	id,
	name,
	phase: null,
	hidden: false,
	order: 0,
	count: 7,
	readyCount: 7,
	readyNow: 7,
	featured: false,
	...extra
});
const names = (cs: CrateSummary[]) => cs.map((c) => c.name);

test('ENC-NGSET-006: a row value is the count, after "Featured · ", else "Hidden · "', () => {
	expect(crateRowValue(crate('a', '80s night', { count: 30 }))).toBe('30');
	expect(crateRowValue(crate('a', 'New crate', { count: 0, readyCount: 0 }))).toBe('0');
	expect(crateRowValue(crate('a', 'Duets', { featured: true, count: 12 }))).toBe(`Featured${SEP}12`);
	expect(crateRowValue(crate('a', 'Duets', { hidden: true, readyCount: 1 }))).toBe(`Hidden${SEP}7`);
	// A featured crate is featured, whatever else is true of it; under 3 ready adds nothing (its page's plate says so).
	expect(crateRowValue(crate('a', 'X', { featured: true, hidden: true, readyCount: 0 }))).toBe(`Featured${SEP}7`);
	expect(crateRowValue(crate('a', 'X', { readyCount: 2 }))).toBe('7');
});

test("the featured crate first, then the server's order; the room's live featured id re-sorts in place", () => {
	const server = [crate('b', 'Belters'), crate('d', 'Duets'), crate('w', 'Warm-up'), crate('l', 'Last call')];
	expect(names(roomCrateOrder(server, undefined))).toEqual(['Belters', 'Duets', 'Warm-up', 'Last call']);
	expect(names(roomCrateOrder(server, null))).toEqual(['Belters', 'Duets', 'Warm-up', 'Last call']);
	const live = roomCrateOrder(server, 'w');
	expect(names(live)).toEqual(['Warm-up', 'Belters', 'Duets', 'Last call']);
	expect(live[0]!.featured).toBe(true);
	// The server's flag stands when the room hasn't said (undefined); a null featured id clears it.
	const flagged = [crate('b', 'Belters'), crate('l', 'Last call', { featured: true })];
	expect(names(roomCrateOrder(flagged, undefined))).toEqual(['Last call', 'Belters']);
	expect(roomCrateOrder(flagged, null).some((c) => c.featured)).toBe(false);
});

test("the starters are the suggestions' names, else the four fallbacks", () => {
	expect(starterNames([{ name: 'Duets' }, { name: 'Belters' }])).toEqual(['Duets', 'Belters']);
	expect(starterNames([])).toEqual(['Duets', 'Warm-up', 'Belters', 'Last call']);
	expect(starterNames(null)).toEqual(['Duets', 'Warm-up', 'Belters', 'Last call']);
});
