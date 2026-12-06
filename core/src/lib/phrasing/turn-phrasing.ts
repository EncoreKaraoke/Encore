// The ONE wording for whose turn it is, read by the TV's cards, the phone's /queue and its "You're up" sheet. The TV once
// said "Next up", "Up next" and "Loading" for the same singer while the phone said "Singing now" (UI-12): screens
// that name one moment three ways contradict each other.

/** The singer whose song is playing (or starting) now. */
export const NOW_SINGING = 'Now singing';
/** A reorder stopped short of someone else's On deck (proposal 14). `after` is the moved song's singer, null for mine.
 *  Names, never a pronoun: the app does not know anyone's. */
export function onDeckHeldNote(onDeck: string, after: string | null): string {
	return `${onDeck}’s on deck. ${after === null ? 'You go' : `${after} goes`} right after.`;
}
/** The singer after that. */
export const UP_NEXT = 'Up next';
/** The TV's mid-song line after the next singer's name ("Theo is next"), where an "UP NEXT" eyebrow was. */
export const IS_NEXT = 'is next';
/** My On deck went to someone else and I did not cause it (proposal 14). Names who goes first, never who moved it. */
export function deckBumpNotice(onDeck: string, youreNext: boolean): string {
	return `${onDeck} goes first${youreNext ? ', then you' : ''}`;
}
