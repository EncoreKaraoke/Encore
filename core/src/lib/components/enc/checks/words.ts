/** A C12 check row's words: the caller passes `t.room.check` with the offline reason and the two area names. */
export interface CheckWords {
	pill: { ready: string; notReady: string; needsYou: string; checking: string; skipped: string };
	heard: string;
	playAgain: string;
	detailsLabel: (name: string) => string;
	skipTonight: string;
	hideMine: string;
	hideMineLabel: string;
	showAgain: string;
	open: (area: string) => string;
	/** Why a server action waits while offline. */
	wait: string;
	/** The pages the TV and sound checks link to. */
	areas: { screens: string; sound: string };
}
