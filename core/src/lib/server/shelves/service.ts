// D-10: the shelves' lists from the room's history, its crates and the caller's playlists, for one caller.
import type { Cookies } from '@sveltejs/kit';
import type { EncoreApp } from '../app';
import type { Phase } from '../../contract';
import { roomCaller } from '../nights/service';
import { browsable, roomCrates } from '../crates/service';
import { phaseCrate } from '../crates/featured';
import { libraryFor } from '../songs/catalog';
import { ROOM_LOVES_WINDOW_MS, type ShelfSource } from './shelves';

/** The caller's shelves, or null when they are not joined to the room on now: a live session from an earlier room
 *  sees nothing, nor does a seat from before its last End the night (#5033). The last-time shelf is theirs only when the device proves their kept person (historyOwner). `phase`
 *  picks the lead crate when nothing is featured (the client sends the phase it shows); absent is the room's. */
export function shelfSourceFor(
	app: EncoreApp,
	cookies: Pick<Cookies, 'get' | 'set'>,
	req: { request: Request; url: URL },
	phase: Phase | null = null
): ShelfSource | null {
	const caller = roomCaller(app, cookies, req);
	if (!caller) return null;
	const personId = caller.owner.personId;
	const now = app.now();
	const roomId = caller.me.roomId;
	const tonight = app.nights.currentNight(roomId, now);
	return {
		roomLoves: () => app.nights.roomFavourites(roomId, now - ROOM_LOVES_WINDOW_MS),
		sungTonight: () => (tonight ? app.nights.nightSongs(tonight) : []),
		lastTime: () => (personId ? app.nights.lastNightSongs(personId, tonight) : []),
		// Without another singer's Surprise songs, so no shelf (Ready tonight above all) names one (#4084).
		library: () => libraryFor(app, caller.me.id),
		plays: () => new Map(app.playLog.topSongs(Number.MAX_SAFE_INTEGER).map((p) => [p.mediaId, p.plays])),
		leadCrate: () => {
			const id = app.rooms.featured(roomId).crateId ?? phaseCrate(app, phase ?? app.phases.view().phase);
			const row = id ? app.crates.get(roomId, id) : null;
			if (!row || row.hidden) return null;
			return { name: row.name, songIds: app.crates.itemsOf([row.id]).map((i) => i.mediaId) };
		},
		hasCrates: () => roomCrates(app, caller.me.id).some(browsable),
		hasPlaylists: () => app.playlists.listFor(caller.owner).length > 0,
		canMake: () => app.workerHub.canMake(),
		songFailed: (id) => app.jobs.songFailed(id, app.now())
	};
}
