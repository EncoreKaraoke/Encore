// Re-arch D (#5430): what the singers module reads of the app, so its signatures say so and a test can hand it
// just these.
import type { EncoreApp } from '../app';
import type { RoomsDeps } from '../rooms/deps';

export type SingersDeps = Pick<
	EncoreApp,
	'activeRoomId' | 'nights' | 'now' | 'people' | 'presence' | 'rooms' | 'settings' | 'singers' | 'state'
>;

/** A leave, a removal and its Undo: they change the line, so they reach the room's hub (`serverHub`). */
export type SingersRoomDeps = SingersDeps & RoomsDeps & Pick<EncoreApp, 'mediaById' | 'serverHub' | 'signer'>;
