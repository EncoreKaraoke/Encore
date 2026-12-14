// C-12 Crates: the pure parts (a tile's caption, the order, the starter names), so each rule is unit-tested once.
import { t } from '$lib/copy';
import { SEP } from '$lib/copy/sep';
import type { CrateSummary } from '$lib/contract';
import { withFeatured } from '$lib/client/discover/all-crates';

/** Guests see a crate once it has this many ready songs (D-09). */
export const GUEST_READY_MIN = 3;

const k = t.room.crates;

/** "7 songs", plus one suffix: "· Featured", else "· Hidden", else "· Guests can't see it yet" under 3 ready (§5). */
export function roomCrateCaption(c: CrateSummary): string {
	const n = k.caption(c.count);
	if (c.featured) return `${n}${SEP}${k.featured}`;
	if (c.hidden) return `${n}${SEP}${t.chips.tag.hidden}`;
	if (c.readyCount < GUEST_READY_MIN) return `${n}${SEP}${k.notYet}`;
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

/** The tile colours, by position (app.js:957 `TILEC`). */
export const TILE_COLOURS = ['cheer', 'primary', 'add', 'late'] as const;
