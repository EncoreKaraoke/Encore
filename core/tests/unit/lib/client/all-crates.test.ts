import { expect, test } from 'bun:test';
import type { CrateSummary } from '$lib/contract';
import { crateCaption, crateOrder, withFeatured } from '$lib/client/discover/all-crates';
import { moreCratesTitle } from '$lib/client/discover/discover';
import { SEP } from '$lib/copy/sep';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { repoRoot } from '$test';

// ENC-DISC-109 (G-09 §5, §7, §8; D-09, D-22, DL-00-32): All crates' order and captions.

const crate = (id: string, name: string, extra: Partial<CrateSummary> = {}): CrateSummary => ({
	id,
	name,
	phase: null,
	hidden: false,
	order: 0,
	count: 4,
	readyCount: 4,
	readyNow: 4,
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

test('G-09-AT-05: a featured crate leads over the phase one, marked with " · Featured"', () => {
	const live = withFeatured(SERVER, 'duets');
	const order = crateOrder(live, 'peak');
	expect(names(order)).toEqual(['Duets', 'Belters', 'Warm-up', 'Last call']);
	expect(crateCaption(order[0]!)).toBe(`4 ready${SEP}Featured`);
	expect(crateCaption(order[1]!)).toBe('4 ready');
	// The room's live featuredCrateId wins over the list's own flags; null unfeatures; unknown keeps the server's.
	const served = [{ ...DUETS, featured: true }, BELTERS];
	expect(withFeatured(served, null).some((c) => c.featured)).toBe(false);
	expect(withFeatured(served, undefined)).toBe(served);
});

test('G-05 (DL-00-32): the crates group names one maker; crates by different people are "More crates"', () => {
	expect(moreCratesTitle(SERVER, nameOf)).toBe('More crates from Alex');
	expect(moreCratesTitle([BELTERS, crate('x', 'X', { by: { singerId: 'jo' } })], nameOf)).toBe('More crates');
});

test('#3926: a tile counts the songs ready now, not the ones that can still be made, as the crate page does', () => {
	// Three songs that can be made (prep or held) and none made: the D-09 gate still lists the crate.
	const unmade = crate('belters', 'Belters', { count: 3, readyCount: 3, readyNow: 0 });
	expect(crateCaption(unmade)).toBe('0 ready');
	expect(crateCaption({ ...unmade, readyNow: 1, featured: true })).toBe(`1 ready${SEP}Featured`);
	// Discover draws its tile caption inline, from the same count.
	const discover = readFileSync(join(repoRoot, 'src/lib/client/discover/Discover.svelte'), 'utf8');
	expect(discover).toContain('d.crateReady(crate.readyNow)');
	expect(discover).not.toMatch(/crateReady\(crate\.readyCount\)/);
});
