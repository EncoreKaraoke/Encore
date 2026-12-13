// Re-arch D (#5430): what the singers module reads of the app, so its signatures say so and a test can hand it
// just these.
import type { EncoreApp } from '../app';

export type SingersDeps = Pick<
	EncoreApp,
	'activeRoomId' | 'nights' | 'now' | 'people' | 'presence' | 'rooms' | 'settings' | 'singers' | 'state'
>;
