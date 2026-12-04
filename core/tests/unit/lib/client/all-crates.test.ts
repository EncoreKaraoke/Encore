import { expect, test } from 'bun:test';
import type { CrateSummary } from '$lib/contract';
import { crateCaption, crateOrder, cratesSub, withFeatured } from '$lib/client/discover/all-crates';
import { moreCratesTitle } from '$lib/client/discover/discover';

// ENC-DISC-109 (G-09 §5, §7, §8; D-09, D-22, DL-00-32): All crates' order, sub line and captions.

const crate = (id: string, name: string, extra: Partial<CrateSummary> = {}): CrateSummary => ({
	id,
	name,
	phase: null,
	hidden: false,
	order: 0,
	count: 4,
	readyCount: 4,
	featured: false,
	by: { singerId: 'alex' },
	...extra
});
const BELTERS = crate('belters', 'Belters', { phase: 'peak' });
const DUETS = crate('duets', 'Duets');
const LAST = crate('lastcall', 'Last call', { phase: 'late' });
const WARM = crate('warmup', 'Warm-up', { phase: 'warmup' });
const SERVER = [WARM, DUETS, BELTERS, LAST];
const names = (cs: CrateSummary[]) => cs.map((c) => c.name);
const nameOf = (id: string) => ({ alex: 'Alex', jo: 'Jo' })[id];

test('G-09-AT-05: the phase crate leads (Belters at peak, Last call late), then the server order', () => {
	expect(names(crateOrder(SERVER, 'peak'))).toEqual(['Belters', 'Warm-up', 'Duets', 'Last call']);
	expect(names(crateOrder(SERVER, 'late'))).toEqual(['Last call', 'Warm-up', 'Duets', 'Belters']);
	expect(names(crateOrder(SERVER, null))).toEqual(names(SERVER));
});

test('G-09-AT-05: a featured crate leads over the phase one, marked with " · Featured"; the sub line does not repeat it', () => {
	const live = withFeatured(SERVER, 'duets');
	const order = crateOrder(live, 'peak');
	expect(names(order)).toEqual(['Duets', 'Belters', 'Warm-up', 'Last call']);
	expect(crateCaption(order[0]!)).toBe('4 ready · Featured');
	expect(crateCaption(order[1]!)).toBe('4 ready');
	// The star and caption say it; the sub line doesn't repeat it.
	expect(cratesSub(order, nameOf)).toBe('Hand-picked by Alex for tonight.');
	// The room's live featuredCrateId wins over the list's own flags; null unfeatures; unknown keeps the server's.
	const served = [{ ...DUETS, featured: true }, BELTERS];
	expect(withFeatured(served, null).some((c) => c.featured)).toBe(false);
	expect(withFeatured(served, undefined)).toBe(served);
});

test('G-09 §8 (DL-00-32): one maker is named; crates by different people, or nobody known, are "Hand-picked for tonight."', () => {
	expect(cratesSub(SERVER, nameOf)).toBe('Hand-picked by Alex for tonight.');
	expect(cratesSub([BELTERS, crate('x', 'X', { by: { singerId: 'jo' } })], nameOf)).toBe('Hand-picked for tonight.');
	expect(cratesSub([crate('y', 'Y', { by: undefined })], nameOf)).toBe('Hand-picked for tonight.');
	// G-05's group title reads the same one maker.
	expect(moreCratesTitle(SERVER, nameOf)).toBe('More crates from Alex');
	expect(moreCratesTitle([BELTERS, crate('x', 'X', { by: { singerId: 'jo' } })], nameOf)).toBe('More crates');
});
