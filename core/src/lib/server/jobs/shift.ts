// Keys made ahead (#4514): a singer who sets a key on On deck gets that key made on a worker, so the TV can play the
// file already in the key instead of shifting it live on its audio thread (#2546). PURE: the hub asks it each tick.
import { clampKeyShift, isWaiting, type Media } from '../../contract';
import { liveMadeKeys } from '../media/made-keys';

type Turns = readonly { mediaId: string; status: string; keyShift?: number }[];

/** The keys the song's waiting turns are set to that it has not made yet, from the stems it plays now. None until
 *  the song is ready: a key is made from its published stems, never ahead of them. */
export function keysWanted(media: Media | undefined, entries: Turns): number[] {
	if (!media?.instrumentalRef || media.stemStatus !== 'ready') return [];
	const made = new Set(liveMadeKeys(media).map((k) => k.key));
	return keysAsked(media.id, entries).filter((k) => !made.has(k));
}

/** The keys, off 0, the song's waiting turns are set to: what a finished `shift` job may keep (#4514). */
export function keysAsked(mediaId: string, entries: Turns): number[] {
	const keys = entries
		.filter((e) => e.mediaId === mediaId && isWaiting(e))
		.map((e) => clampKeyShift(e.keyShift ?? 0))
		.filter((k) => k !== 0);
	return [...new Set(keys)].sort((a, b) => a - b);
}

/** The songs worth asking about: those with a waiting turn set off its key. */
export function songsWithKeys(entries: Turns): string[] {
	return [...new Set(entries.filter((e) => isWaiting(e) && (e.keyShift ?? 0) !== 0).map((e) => e.mediaId))];
}
