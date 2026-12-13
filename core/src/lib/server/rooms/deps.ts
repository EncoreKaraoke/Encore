// Re-arch D (#5430): what the rooms module reads of the app, so its signatures say so and a test can hand it
// just these.
import type { EncoreApp } from '../app';

export type RoomsDeps = Pick<
	EncoreApp,
	| 'activeRoomId'
	| 'checks'
	| 'now'
	| 'publish'
	| 'roomChanged'
	| 'rooms'
	| 'settings'
	| 'singers'
	| 'toSinger'
	| 'upForGrabs'
>;
