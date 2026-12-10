// D-10: the shelves' lists from the room's history, its crates and the caller's playlists, for one caller.
import type { Cookies } from '@sveltejs/kit';
import type { EncoreApp } from '../app';
import type { Phase } from '../../contract';
import { roomCaller } from '../nights/service';
import { browsable, roomCrates } from '../crates/service';
import { libraryFor } from '../songs/catalog';
import { ROOM_LOVES_WINDOW_MS, type ShelfSource } from './shelves';
import { failedTonight } from '../songs/failed-tonight';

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
		// G-05 §11 (#5294): only a crate guests can browse leads (D-09: 3 ready), so the phone always finds it in the
		// crates list and draws its See all; a featured one that fell under 3 gives way to the phase's.
		leadCrate: () => {
			const shown = roomCrates(app, caller.me.id).filter(browsable);
			const featured = app.rooms.featured(roomId).crateId;
			const want = phase ?? app.phases.view().phase;
			const lead = shown.find((c) => c.id === featured) ?? shown.find((c) => c.phase === want);
			if (!lead) return null;
			return { name: lead.name, songIds: app.crates.itemsOf([lead.id]).map((i) => i.mediaId) };
		},
		hasCrates: () => roomCrates(app, caller.me.id).some(browsable),
		hasPlaylists: () => app.playlists.listFor(caller.owner).length > 0,
		canMake: () => app.workerHub.canMake(),
		songFailed: (id) => failedTonight(app, id)
	};
}
