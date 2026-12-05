// D-44's `tvOnScreen` on the new TV: what the join mark shows, and the defaults a screen without a room draws.
import { DEFAULT_ROOM_SETTINGS } from '$lib/contract/core/settings';
import { toRoomSettings, type TvOnScreenSettings } from '$lib/contract/settings';

export const ON_SCREEN_DEFAULT: TvOnScreenSettings = toRoomSettings(DEFAULT_ROOM_SETTINGS).tvOnScreen;

/** The QR, the room code alone in its place, or nothing. `between` shows the QR only between songs (D-44). */
export type JoinShow = 'qr' | 'code' | 'none';

export function joinShow(s: TvOnScreenSettings, midSong: boolean): JoinShow {
	if (s.qr === 'always' || (s.qr === 'between' && !midSong)) return 'qr';
	return s.code ? 'code' : 'none';
}
