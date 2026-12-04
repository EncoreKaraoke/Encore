// "Surprise song" (#1463). The server sends every viewer but the singer a stand-in for a hidden song
// (`server/realtime/surprise.ts`); these are the parts both ends read. See docs/SERVER.md, "Surprise song".

import { isWaiting, type Media, type QueueEntry } from '../core/types';

/** The stand-in's title, so every surface that names a song names this one with no code of its own. */
export const SURPRISE_TITLE = 'Surprise song';

const STUB_PREFIX = 'surprise:';

/** Is the song still hidden? Until it starts: a playing or finished song is no surprise. */
export function isHiddenSurprise(e: Pick<QueueEntry, 'surprise' | 'status'>): boolean {
	return !!e.surprise && isWaiting(e);
}

/** The stand-in's id, one per turn, so nothing in it leads back to the song. */
export function surpriseStubId(entryId: string): string {
	return STUB_PREFIX + entryId;
}

/** Is this the stand-in, not a song? It has no files, so nothing may load, link to or process it. */
export function isSurpriseStub(m: Pick<Media, 'id'> | null | undefined): boolean {
	return !!m && m.id.startsWith(STUB_PREFIX);
}
