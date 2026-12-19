// T-02 Lobby / between songs: what the screen shows, from its TvSnapshot alone. Pure, so every section 5 state is a unit
// test; the components only lay it out.
import type { Phase, PersonRef, TvIdea, TvLastSong, TvSnapshot, TvTicker, TvTurn } from '$lib/contract';
import { t } from '$lib/copy/en-tv';
import { heldEntryId } from '$lib/contract/queue/on-deck-hold';
import type { Ordering } from '$lib/contract/queue/queue-order';

/** T-02 section 3 "Phase looks": last call is late's own look. */
export type LobbyLook = 'warmup' | 'peak' | 'late' | 'last-call';

export const lookOf = (phase: Phase, lastCall: boolean): LobbyLook =>
	phase === 'late' ? (lastCall ? 'last-call' : 'late') : phase;

/** Section 5 "Signs": warm-up and peak say UP NEXT with someone next, else OPEN; late says nothing until LAST CALL. */
export function signOf(look: LobbyLook, nextUp: TvTurn | null): 'up-next' | 'open' | 'last-call' | null {
	if (look === 'last-call') return 'last-call';
	if (look === 'late') return null;
	return nextUp ? 'up-next' : 'open';
}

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

/** "Nice one, {who}" only after a song that ended normally (R4C-11); null after a skip or with no last song. */
export function niceOneOf(last: TvLastSong | undefined, people: TvSnapshot['people']): string | null {
	if (!last || last.skipped) return null;
	const who = namesOf({ singer: last.singer, partner: last.partner ?? null }, people);
	return who ? t.tv.t02.niceOne(who) : null;
}

/** The waiting turn that asked anyone to sing with them (D-07) and still has no partner, the right column's Open duet
 *  card; at every phase, last call too: the turn is already in line, so a partner is no new song (DL-BLD-177). */
export const openDuetOf = (line: readonly TvTurn[]): TvTurn | null =>
	line.find((x) => x.openDuet && !x.partner) ?? null;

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

/** The left column's phase card at warm-up and late, in its two parts (the first bold); null at peak (the ticker).
 *  The late (lilac) card counts the songs left, so it shows only with a turn in line (DL-BLD-177). */
export function phaseCardOf(look: LobbyLook, total: number): readonly [string, string] | null {
	if (look === 'warmup') return t.tv.t02.warmCard;
	if (total === 0) return null;
	if (look === 'late') return t.tv.t02.late.coming(total);
	if (look === 'last-call') return t.tv.t02.late.lastCall(total);
	return null;
}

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

/** T-02's one Rotator (TV-16, DL-OWN-23): the ideas (cards or Up for grabs groups) and the ticker facts, taking turns
 *  while both last, then the rest of whichever is longer. */
export function rotationOf<A>(ideas: readonly A[], facts: readonly TvTicker[]): ({ idea: A } | { fact: TvTicker })[] {
	const out: ({ idea: A } | { fact: TvTicker })[] = [];
	for (let i = 0; i < Math.max(ideas.length, facts.length); i++) {
		if (i < ideas.length) out.push({ idea: ideas[i]! });
		if (i < facts.length) out.push({ fact: facts[i]! });
	}
	return out;
}

/** An idea card's first line (section 3): why the song is there, over its "title - artist" (#4302). Only when the
 *  ideas' reasons differ: one line on every card repeats itself and costs a card (today every pick is `roomLoves`). */
export const ideaWhyOf = (idea: Pick<TvIdea, 'why'>, ideas: readonly Pick<TvIdea, 'why'>[]): string | undefined =>
	ideas.some((i) => i.why !== idea.why) ? t.tv.idea.why[idea.why] : undefined;
