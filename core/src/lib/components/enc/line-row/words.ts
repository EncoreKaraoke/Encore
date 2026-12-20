// C6's words, from the caller (#5852): the kit takes them as a prop and reads no copy of its own.

/** The grip's live-region lines (G-20 §6); places are 1-based. */
export interface ReorderWords {
	pickedUp: (title: string, n: number, count: number) => string;
	at: (title: string, n: number, count: number) => string;
	top: string;
	bottom: string;
	held: string;
	pressSpace: (title: string) => string;
	dropped: (title: string, n: number) => string;
	droppedSame: (title: string, n: number) => string;
	putBack: (title: string, n: number) => string;
	inRound: (k: number) => string;
}

export interface LineRowWords {
	rowLabel: (title: string, names: string) => string;
	moreAria: (label: string) => string;
	gripAria: (label: string) => string;
	menuMoveUp: string;
	menuMoveDown: string;
	menuRemove: string;
	menuPlayNext: string;
	menuRemoveFromLine: string;
	menuRemoveFromList: (list: string) => string;
	menuLockedOwn: (host: string) => string;
	menuForRoom: string;
	problemAria: string;
	othersFailed: string;
	picking: string;
	mineRetrying: string;
	minePick: string;
	sr: ReorderWords;
	/** A song that left the library (C-ROW-10). */
	gone: string;
	/** A playlist or crate row's button, the song's sheet. */
	songLabel: (title: string, artist: string) => string;
	cantMake: string;
	you: string;
	heldLine: string;
	tryAgain: string;
}
