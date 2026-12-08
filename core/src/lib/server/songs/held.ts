// D-12: with nothing in the room that can make songs (`WorkerHub.canMake`), a song still to be made is `held`, not
// `prep`: "2 min to get ready" would not be true. Every list a phone reads songs from takes it (Search, a crate, a
// playlist, Discover's shelves and See all, a night's rows), as the room snapshot does for the line (#3933).
// Relative imports only: the room snapshot, which server.ts reaches, uses it.
import type { Song } from '../../contract';

export function heldWithoutMaker(song: Song, canMake: boolean): Song {
	return song.state === 'prep' && !canMake ? { ...song, state: 'held' } : song;
}
