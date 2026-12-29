/** The canvas side panel's parts (ENC-WIDE-002): the song card, The line, and On deck, the part Get ready opens (G-23,
 *  DL-BLD-205). */
export type DrawerPart = NonNullable<App.PageState['drawer']>;
/** G-23: the part the drawer shows at `at`. On deck only while it has your next turn (`deckTurnId`), else the song
 *  card, on the same entry. */
export const partShown = (at: DrawerPart, deckTurn: string | null): DrawerPart =>
	at === 'deck' && !deckTurn ? 'song' : at;
