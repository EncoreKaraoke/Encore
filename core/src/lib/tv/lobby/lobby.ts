// The line between songs, as T-02, T-13 and the header read it, from the TvSnapshot alone. Pure, so each rule is a unit
// test. T-02's lobby rotations (phase cards, ideas, the ticker) went with the next-gen Between (#6057).
import type { PersonRef, TvSnapshot, TvTurn } from '$lib/contract';
import { t } from '$lib/copy/en-tv';
import { heldEntryId } from '$lib/contract/queue/on-deck-hold';
import type { Ordering } from '$lib/contract/queue/queue-order';

/** The "Then" card's turns to count (DL-BLD-168): every turn but the hero's, which the left column already names. */
export const thenTotal = (line: TvSnapshot['line'], heroId: string | undefined): number =>
	lineTotal(line) - (heroId && line.turns.some((x) => x.id === heroId) ? 1 : 0);

/** A turn's people, as the hero and the rows name them: "Priya & Mina". Unknown people read as nothing. */
export function namesOf(turn: Pick<TvTurn, 'singer' | 'partner'>, people: TvSnapshot['people']): string {
	const name = (p: PersonRef | null) => (p ? (people[p.singerId]?.firstName ?? '') : '');
	const a = name(turn.singer);
	const b = name(turn.partner);
	return a && b ? `${a} ${t.tv.chip.and} ${b}` : a || b;
}

/** Where LineCard's round markers go (#5675): the room's order, who is on stage, and the On deck turn the hold keeps,
 *  as the phones place them. */
export const lineOrderingOf = (tv: TvSnapshot): Ordering => ({
	order: tv.room.settings?.queueOrder,
	stageSingerIds: [tv.now?.singer.singerId, tv.now?.partner?.singerId].filter((x): x is string => !!x),
	heldId: heldEntryId(
		tv.nextUp && { id: tv.nextUp.id, singerId: tv.nextUp.singer.singerId },
		tv.now?.singer.singerId,
		() => false
	)
});

/** How many turns are left in all: the rows the TV was sent and the rest. */
export const lineTotal = (line: TvSnapshot['line']): number => line.turns.length + line.more;

/** The box line (R4C-03): the first box warning this build has words for; the maker's comes first. */
export function boxLineOf(warnings: TvSnapshot['boxWarnings']): { key: 'maker' | 'storage'; text: string } | null {
	for (const key of ['maker', 'storage'] as const)
		if (warnings.some((w) => w.key === `box.${key}` || w.key === key)) return { key, text: t.tv.box[key] };
	return null;
}

/** Up for grabs shows the ideas in groups of 3 (section 3 "Empty room"); the busy right column shows one at a time. */
export function groupsOf<T>(items: readonly T[], size: number): T[][] {
	const out: T[][] = [];
	for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
	return out;
}
