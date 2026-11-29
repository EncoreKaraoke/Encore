// The Queue row's "Everyone's up" toggle (proposal 41). Not in row-action-names.ts, a chunk `/` loads whole, so these
// words ship only on `/queue`.

/** The visible words: what a tap does next. */
export function forRoomWords(forRoom: boolean): string {
	return forRoom ? 'Make it mine again' : "Make it everyone's";
}

/** The toggle's name: the same words first (SC 2.5.3), then the song, so every row's is its own. */
export function forRoomName(title: string, forRoom: boolean): string {
	return `${forRoomWords(forRoom)}: ${title}`;
}
