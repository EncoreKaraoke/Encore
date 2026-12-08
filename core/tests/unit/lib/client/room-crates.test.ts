import { expect, test } from 'bun:test';
import type { CrateSummary } from '$lib/contract';
import { roomCrateCaption, roomCrateOrder, starterNames } from '$lib/client/room/crates';
import { SEP } from '$lib/copy/sep';

// ENC-ROOM-412 (C-12 §3, §5, §8; D-09, D-42): the room's crate tiles: captions, order and the starter names.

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

test('a caption is the count, singular at 1, with one suffix: featured, else hidden, else under 3 ready', () => {
	expect(roomCrateCaption(crate('a', 'Belters'))).toBe('7 songs');
	expect(roomCrateCaption(crate('a', 'One', { count: 1, readyCount: 1 }))).toBe(`1 song${SEP}Guests can't see it yet`);
	expect(roomCrateCaption(crate('a', 'New crate', { count: 0, readyCount: 0 }))).toBe(
		`0 songs${SEP}Guests can't see it yet`
	);
	expect(roomCrateCaption(crate('a', 'Belters', { featured: true }))).toBe(`7 songs${SEP}Featured`);
	expect(roomCrateCaption(crate('a', 'Duets', { hidden: true, readyCount: 1 }))).toBe(`7 songs${SEP}Hidden`);
	// A featured crate is featured, whatever else is true of it.
	expect(roomCrateCaption(crate('a', 'X', { featured: true, hidden: true, readyCount: 0 }))).toBe(
		`7 songs${SEP}Featured`
	);
	// Three ready is enough for guests (prep and held count; cant does not, so readyCount is the server's).
	expect(roomCrateCaption(crate('a', 'X', { readyCount: 3 }))).toBe('7 songs');
	expect(roomCrateCaption(crate('a', 'X', { readyCount: 2 }))).toBe(`7 songs${SEP}Guests can't see it yet`);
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
