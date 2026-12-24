import type { Caller } from '$lib/server/http/caller';

declare global {
	namespace App {
		/** What an error page may read (S-02, AR-27/AR-28): never a stack, a file path or the thrown message. */
		interface Error {
			message: string;
			/** The id `handleError` logged the failure under; shown to nobody. */
			requestId?: string;
		}
		interface Locals {
			/** Who is asking, from the cookies (#5427); each field is looked up when first read. */
			caller: Caller;
		}
		// interface PageData {}
		interface PageState {
			/** A new screen's shallow sheet (01 §6.2, AR-08): which one is open over the page. */
			sheet?: string;
			/** G-10: the song whose sheet is open (`sheet: 'song'`), its `mediaId`; also G-15's song (`sheet: 'save'`) and
			 *  G-14's in song mode. */
			song?: string;
			/** G-28: the invite being answered (`sheet: 'duet-invite'`), its turn id; `song` is its song. */
			invite?: string;
			/** H-07: the turn whose row sheet is open over The line (`sheet: 'row'`). */
			row?: string;
			/** G-26: the turn whose Key and guide sheet is open (`sheet: 'sound'`), so it never opens over another. */
			turn?: string;
			/** C-08 (ENC-NGSET-005): the screen whose row is open on Screens, its id. */
			screen?: string;
			/** C-08 (ENC-NGSET-005): Add a screen is open in its row on Screens. */
			addScreen?: boolean;
			/** G-14: the playlist being renamed (`sheet: 'playlist-name'`); absent for a new one. */
			playlist?: string;
			/** G-14 in song mode over a G-15 that a cold load opened: no song sheet under it to go back to. */
			saveCold?: boolean;
			/** The drawer is open at this part (01 §6.2, AR-33): a shallow `/now`, `/line` or `/now/deck` (G-23) entry. */
			drawer?: 'song' | 'line' | 'deck';
			/** The drawer came from a cold load of `/now` or `/line` (G-18 AT-04): nothing of the app's under it to go back to. */
			cold?: boolean;
			/** S-08: who took you out of the room, its code, and who you were, read as `room.removed-you` arrived (D-24). */
			removed?: { name?: string; code?: string; singerId?: string };
			/** G-02 after G-37's Leave: the room just left, so Back goes to its G-01 (#5195). */
			left?: string;
			/** G-01's colour view: a shallow state of `/join/[code]`, so Back returns to the name view. */
			join?: 'colour';
			/** #5515: the Now bar opened the Singing sheet over this page, a shallow entry, so closing it is Back. */
			singing?: boolean;
			/** ENC-NGW-003: Now grown in place over the canvas's centre column, a shallow entry on the page's own URL. */
			nowv?: boolean;
		}
		// interface Platform {}
	}
}

export {};
