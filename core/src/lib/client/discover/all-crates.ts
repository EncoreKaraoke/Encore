// G-09 All crates: the pure parts (the order, a tile's caption), so each rule is unit-tested once.
import { t } from '$lib/copy';
import { SEP } from '$lib/copy/sep';
import type { CrateSummary, Phase } from '$lib/contract';

/** The crates with the room's live featured crate (`room.featuredCrateId`) marked, so a feature moves the tiles in
 *  place without a refetch (G-09 §7). Undefined keeps the server's own flags. */
export const withFeatured = (crates: CrateSummary[], featuredId: string | null | undefined): CrateSummary[] =>
	featuredId === undefined ? crates : crates.map((c) => ({ ...c, featured: c.id === featuredId }));

/** G-09 §7: the featured crate first, then the phase's crate, then the server's order. */
export function crateOrder(crates: CrateSummary[], phase: Phase | null): CrateSummary[] {
	const rank = (c: CrateSummary) => (c.featured ? 0 : phase && c.phase === phase ? 1 : 2);
	return crates
		.map((c, i) => ({ c, i }))
		.sort((a, b) => rank(a.c) - rank(b.c) || a.i - b.i)
		.map(({ c }) => c);
}

/** "4 ready", or "4 ready · Featured" on the featured tile: songs ready now, as the crate page's Ready now chip counts,
 *  not `readyCount`'s songs that can still be made (#3926). */
export function crateCaption(c: CrateSummary): string {
	const ready = t.discover.crateReady(c.readyNow);
	return c.featured ? `${ready}${SEP}${t.crates.featuredSuffix}` : ready;
}

/** No crate-list delta (D-09): the list is fetched again on coming back to the page once it is older than this. */
export const CRATES_STALE_MS = 60_000;
