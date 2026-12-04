// D-10: the shelves' lists from the room's history, for one caller.
import type { Cookies } from '@sveltejs/kit';
import type { EncoreApp } from '../app';
import { historyOwner } from '../nights/service';
import { ROOM_LOVES_WINDOW_MS, type ShelfSource } from './shelves';

/** The caller's shelves, or null when they are not joined to the room on now: a live session from an earlier room
 *  sees nothing. The last-time shelf is theirs only when the device proves their kept person (historyOwner). */
export function shelfSourceFor(
	app: EncoreApp,
	cookies: Pick<Cookies, 'get' | 'set'>,
	req: { request: Request; url: URL }
): ShelfSource | null {
	const caller = historyOwner(app, cookies, req);
	if (!caller || caller.me.roomId !== app.activeRoomId) return null;
	const personId = caller.owner.personId;
	const now = app.now();
	const roomId = caller.me.roomId;
	const tonight = app.nights.currentNight(roomId, now);
	return {
		roomLoves: () => app.nights.roomFavourites(roomId, now - ROOM_LOVES_WINDOW_MS),
		sungTonight: () => (tonight ? app.nights.nightSongs(tonight) : []),
		lastTime: () => (personId ? app.nights.lastNightSongs(personId, tonight) : []),
		library: () => [...app.mediaById.values()].filter((m) => !app.pendingDeletes.has(m.id)),
		plays: () => new Map(app.playLog.topSongs(Number.MAX_SAFE_INTEGER).map((p) => [p.mediaId, p.plays]))
	};
}
