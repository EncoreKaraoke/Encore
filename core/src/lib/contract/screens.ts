// The room's screens as room state (03 D-41, C-08, C-09, T-13 to T-15): one `Screen` per card, in `RoomView.screens`
// and `room.patch { screens }`, and the invite a second screen joins with. See docs/SERVER.md#screens.

import type { PersonRef } from './roles';

/** `all` is Everything; any screen may show it, and it does not move the TV seat. */
export const SCREEN_SHOWS = ['all', 'board', 'words'] as const;
export type ScreenShows = (typeof SCREEN_SHOWS)[number];
export type ScreenSync = 'ok' | 'behind' | 'syncing';
export type ScreenStatus = 'ok' | 'reconnecting' | 'not-connected' | 'removed';

/** A screen name: trimmed, NFC, 1 to this many characters. */
export const SCREEN_NAME_MAX = 24;

export interface Screen {
	/** 'tv' for the seated main TV. */
	id: string;
	/** For this room's phones only; null until named. */
	name: string | null;
	/** Holds the TV seat (plays the sound). */
	main: boolean;
	shows: ScreenShows;
	sync: ScreenSync;
	/** Only when `sync === 'behind'`: the drift in seconds, 1 decimal, absolute. */
	behindSec?: number;
	status: ScreenStatus;
	/** Only on the connected main screen whose browser blocks its sound (`tv:audio`, T-07), #4513. */
	soundOff?: true;
	/** Only when `status === 'removed'`. */
	removedBy?: PersonRef;
	/** ISO; the list orders main first, then by `joinedAt`. */
	joinedAt: string;
}

/** `code` is a caption ('TV-2'), not a secret: the URL carries the room code. */
export interface ScreenInvite {
	code: string;
	url: string;
	expiresAt: string;
}
