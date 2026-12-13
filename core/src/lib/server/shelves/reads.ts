// D-10's shelves reads (#5577): Discover's shelves (`/api/room/shelves`, G-05's load) and a shelf's See all page
// (`/api/room/shelves/{id}`, G-07's load).
import { SEE_ALL_SHELVES, type RoomHistory, type SeeAllShelfId, type Shelf, type ShelfPage } from '$lib/contract';
import { getApp } from '../app';
import { roomCallerOf } from '../http/caller';
import { roomHistory } from '../media/room-history';
import { isPhase } from '../crates/service';
import { fixtureFirst } from '../reads/fixture-first';
import { readFail, readOk, type Read, type ReadEvent } from '../reads/result';
import { shelfSourceFor } from './service';
import { pageFor, shelvesFor } from './shelves';

/** Discover's shelves for the joined caller, in render order. `phase` picks the lead crate when no crate is
 *  featured; null is the room's own phase. */
export function shelvesRead(event: ReadEvent, phase: string | null): Read<Shelf[]> {
	return fixtureFirst(event, { kind: 'shelves', phase }, () => {
		const src = shelfSourceFor(getApp(), event.cookies, event, isPhase(phase) ? phase : null);
		if (!src) return readFail(401, 'not_joined');
		if (phase !== null && !isPhase(phase)) return readFail(400, 'bad_request');
		return readOk(shelvesFor(src));
	});
}

/** #2881: The room loves' head (`/api/room/history`, G-07's load), for a caller joined to the room on now. */
export function historyRead(event: ReadEvent): Read<RoomHistory> {
	return fixtureFirst(event, { kind: 'history' }, () =>
		roomCallerOf(event.locals.caller) ? readOk(roomHistory(getApp())) : readFail(401, 'not_joined')
	);
}

/** A history shelf's whole list for See all (G-07), 50 a page, with the full list's total and readyCount. Only the
 *  four history shelves have one; any other id is 404. */
export function shelfPageRead(event: ReadEvent, id: string, cursor: string | null, f: string | null): Read<ShelfPage> {
	return fixtureFirst(event, { kind: 'shelf', id, cursor, f }, () => {
		const src = shelfSourceFor(getApp(), event.cookies, event);
		if (!src) return readFail(401, 'not_joined');
		if (!(SEE_ALL_SHELVES as readonly string[]).includes(id)) return readFail(404, 'not_found');
		const page = pageFor(src, id as SeeAllShelfId, cursor, f);
		return page === 'bad_request' ? readFail(400, 'bad_request') : readOk(page);
	});
}
