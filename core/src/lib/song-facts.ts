/*
 * THE TV'S KEY WORDS. The phone's key and range block (`songFacts`) went with the old Queue tab's card; the new phone
 * words its own from the contract.
 *
 * ASCII ON PURPOSE: the TV uses `+`/`-`, because a typographic accidental, arrow or dash is a codepoint whose glyph a
 * smart-TV browser may simply not have — there, a missing glyph is a tofu box in the middle of the one line telling a
 * singer what key they are hearing.
 *
 * THE KEY NAME IS THE PHONE'S. The TV shows only the SHIFT, never `A minor`: the room cannot use a music-theory name,
 * and the singer already reads it on their phone where they pick the key.
 */

/**
 * The TV's key words: `Key -2` / `Key +3` while the song is shifted, null at 0 so nothing shows. The lower third's
 * line, the TV's one key display. ASCII throughout — see the header.
 */
export function keyShiftLabel(semitones: number): string | null {
	return semitones ? `Key ${semitones > 0 ? '+' : '-'}${Math.abs(semitones)}` : null;
}
