// AR-31a: the routes that need a live room, for the server's guard and the phone's Back. The `/you/*` routes are
// yours, so they stay reachable. Relative imports only: the server's guard reads this. Discover is the root (G-05,
// #2007), so `/discover` is no route of its own.
const ROOM =
	/^\/(|search|surprise|line|now|turn|crates|playlists|room|browse\/[^/]+|song\/.+|save\/.+|duet\/.+)(\/.*)?$/;

export const isRoomRoute = (path: string): boolean => ROOM.test(path);
