// D-10: the shelves' lists from the room's history, for one caller.
import type { EncoreApp } from '../app';
import { ROOM_LOVES_WINDOW_MS, type ShelfSource } from './shelves';

/** `personId` is the caller's kept person when their device proves it (historyOwner), else null. */
export function shelfSource(app: EncoreApp, personId: string | null): ShelfSource {
	const now = app.now();
	const roomId = app.activeRoomId;
	const tonight = app.nights.currentNight(roomId, now);
	return {
		roomLoves: () => app.nights.roomFavourites(roomId, now - ROOM_LOVES_WINDOW_MS),
		sungTonight: () => (tonight ? app.nights.nightSongs(tonight) : []),
		lastTime: () => (personId ? app.nights.lastNightSongs(personId, tonight) : []),
		library: () => [...app.mediaById.values()].filter((m) => !app.pendingDeletes.has(m.id)),
		plays: () => new Map(app.playLog.topSongs(Number.MAX_SAFE_INTEGER).map((p) => [p.mediaId, p.plays]))
	};
}
