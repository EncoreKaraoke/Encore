// D-44's `tvOnScreen` on the new TV: what the join mark shows, and the defaults a screen without a room draws.
import type { TvOnScreenSettings } from '$lib/contract/settings';

// A literal, so the whole settings and model-profile contract stays out of /tv (#3799); on-screen.test.ts holds it to
// `toRoomSettings(DEFAULT_ROOM_SETTINGS).tvOnScreen`.
export const ON_SCREEN_DEFAULT: TvOnScreenSettings = {
	progress: true,
	next: 'end',
	cheers: true,
	qr: 'between',
	code: true
};

/** The QR, the room code alone in its place, or nothing. `between` shows the QR only between songs (D-44). */
export type JoinShow = 'qr' | 'code' | 'none';

export function joinShow(s: TvOnScreenSettings, midSong: boolean): JoinShow {
	if (s.qr === 'always' || (s.qr === 'between' && !midSong)) return 'qr';
	return s.code ? 'code' : 'none';
}
