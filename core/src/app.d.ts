declare global {
	namespace App {
		/** What an error page may read (S-02, AR-27/AR-28): never a stack, a file path or the thrown message. */
		interface Error {
			message: string;
			/** The id `handleError` logged the failure under; shown to nobody. */
			requestId?: string;
		}
		// interface Locals {}
		// interface PageData {}
		interface PageState {
			/** The Queue sheet is open over this page (#1475): a history entry, so Back closes it. */
			queueSheet?: boolean;
			/** A new screen's shallow sheet (01 §6.2, AR-08): which one is open over the page. */
			sheet?: string;
			/** G-10: the song whose sheet is open (`sheet: 'song'`), its `mediaId`; also G-15's song (`sheet: 'save'`) and
			 *  G-14's in song mode. */
			song?: string;
			/** G-28: the invite being answered (`sheet: 'duet-invite'`), its turn id; `song` is its song. */
			invite?: string;
			/** H-07: the turn whose row sheet is open over The line (`sheet: 'row'`). */
			row?: string;
			/** C-08: the screen whose sheet is open (`sheet: 'screen'`), its id. */
			screen?: string;
			/** G-14: the playlist being renamed (`sheet: 'playlist-name'`); absent for a new one. */
			playlist?: string;
			/** G-14 in song mode over a G-15 that a cold load opened: no song sheet under it to go back to. */
			saveCold?: boolean;
			/** The drawer is open at this part (01 §6.2, AR-33): a shallow `/now` or `/line` entry. */
			drawer?: 'song' | 'line';
			/** The drawer came from a cold load of `/now` or `/line` (G-18 AT-04): nothing of the app's under it to go back to. */
			cold?: boolean;
			/** S-08: who took you out of the room, its code, and who you were, read as `room.removed-you` arrived (D-24). */
			removed?: { name?: string; code?: string; singerId?: string };
			/** G-01's colour view: a shallow state of `/join/[code]`, so Back returns to the name view. */
			join?: 'colour';
		}
		// interface Platform {}
	}
}

// `blocking="render"` (HTML's render-blocking attribute) is not in Svelte's element types yet; PageHeader uses it.
declare module 'svelte/elements' {
	interface HTMLLinkAttributes {
		blocking?: 'render' | null;
	}
}

export {};
