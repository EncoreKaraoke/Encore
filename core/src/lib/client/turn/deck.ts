// G-23 §3 row 3: the On deck card's When line, from who is on stage and the server's estimate (D-25). Pure, so it is
// unit-tested. A duet on stage names both, the verb agreeing (DL-00-33).
import { t } from '$lib/copy';

export function deckWhen(
	stage: { singer: string; partner: string | null; title: string } | null,
	etaMin: number | null
): string {
	if (!stage) return t.turn.deck.asap;
	const who = stage.partner
		? t.turn.deck.afterDuet(stage.singer, stage.partner, stage.title)
		: t.turn.deck.after(stage.singer, stage.title);
	return etaMin === null ? who : who + t.turn.deck.about(etaMin);
}

/** G-23 §6: the guide word's level on the wire (D-37). */
export const GUIDE_LEVEL = { off: 0, low: 0.5, full: 1 } as const;

/** G-23 §6: the `turn.prefs` one change on the card sends. The op is absolute (both fields), so a key change carries
 *  the turn's own guide preset back as it is: null while the turn follows the room's default. Sending the default's
 *  number instead pinned it, and the guide played on after the room turned it off (#3587). */
export function deckPrefsOf(
	turn: { keyShift: number; guidePreset: number | null },
	change: { keyShift: number } | { guideLevel: number }
): { keyShift: number; guideLevel: number | null } {
	return 'keyShift' in change
		? { keyShift: change.keyShift, guideLevel: turn.guidePreset }
		: { keyShift: turn.keyShift, guideLevel: change.guideLevel };
}
