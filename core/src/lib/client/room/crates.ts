// C-12 Crates: the pure parts (a row's value, the order, the starter names), so each rule is unit-tested once.
import { t } from '$lib/copy';
import { SEP } from '$lib/copy/sep';
import type { CrateSummary } from '$lib/contract';
import { withFeatured } from '$lib/client/discover/all-crates';

const k = t.room.crates;

/** ENC-NGSET-006 (settings-crates): a row's value is its song count, after "Featured · " or else "Hidden · ". Under 3
 *  ready, the crate's own page says why guests can't see it (its warn plate). */
export function crateRowValue(c: CrateSummary): string {
	const n = String(c.count);
	if (c.featured) return `${k.featured}${SEP}${n}`;
	if (c.hidden) return `${t.chips.tag.hidden}${SEP}${n}`;
	return n;
}

/** §3: the featured crate first, then the server's order (D-42). The room's live `featuredCrateId` marks it, so a
 *  feature re-sorts and re-icons in place; undefined keeps the server's own flags. */
export function roomCrateOrder(crates: CrateSummary[], featuredId: string | null | undefined): CrateSummary[] {
	return withFeatured(crates, featuredId)
		.map((c, i) => ({ c, i }))
		.sort((a, b) => Number(b.c.featured) - Number(a.c.featured) || a.i - b.i)
		.map(({ c }) => c);
}

/** §5 Empty: the suggestions' names, or the four starters when there are none (or they didn't load). */
export function starterNames(suggested: { name: string }[] | null): string[] {
	if (suggested?.length) return suggested.map((s) => s.name);
	return [k.starter.duets, k.starter.warmup, k.starter.belters, k.starter.lastcall];
}
