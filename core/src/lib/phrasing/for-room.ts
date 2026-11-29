// The Queue row's "Everyone's up" toggle (proposal 41). Not in row-action-names.ts, a chunk `/` loads whole, so these
// words ship only on `/queue`.

/** The toggle chip's word (#1468): pressed, the song is the room's; not pressed, it is yours. */
export const FOR_ROOM_WORD = 'Everyone';

/** The chip's name: the word first (SC 2.5.3), then the song, so every row's is its own. */
export function forRoomName(title: string): string {
	return `${FOR_ROOM_WORD}: ${title}`;
}
