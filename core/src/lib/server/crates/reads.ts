// D-09's crate reads (#5577), for `/api/room/crates` and the loads that show them (G-05 Discover, G-09 All crates).
import type { Crate, CrateSummary } from '$lib/contract';
import { getApp } from '../app';
import { fixtureFirst } from '../reads/fixture-first';
import { readFail, readOk, type Read, type ReadEvent } from '../reads/result';
import { roomGate } from '../rooms/room-gate';
import { allCrates, browsable, crateOf, cratesFor, roomCrates, withSung } from './service';

/** `?for=browse|feature` (browse: visible with 3+ ready; feature: every non-hidden crate, for someone who may edit
 *  crates), or `?all=1`: every crate, featured first, for any joined person (D-42 C-12). Joined. */
export function crateList(event: ReadEvent, query: URLSearchParams): Read<CrateSummary[]> {
	return fixtureFirst(event, { kind: 'crates', query }, () => {
		const singerId = event.locals.caller.singer?.id;
		if (!singerId) return readFail(401, 'not_joined');
		const app = getApp();
		if (query.get('all') === '1') return readOk(allCrates(roomCrates(app, singerId)));
		const mode = query.get('for') ?? 'browse';
		if (mode !== 'browse' && mode !== 'feature') return readFail(400, 'bad_request');
		return readOk(cratesFor(roomCrates(app, singerId), mode, roomGate(app, singerId, 'crates').ok));
	});
}

/** One crate. Someone who may not edit crates gets 404 for a hidden crate or one under 3 ready (G-08's S-03);
 *  `all` (C-13, as C-12's list) is any crate for any joined person, read-only when `crates` is locked (#4939). */
export function crateRead(event: ReadEvent, id: string, all: boolean): Read<Crate> {
	return fixtureFirst(event, { kind: 'crate', id }, () => {
		const singerId = event.locals.caller.singer?.id;
		if (!singerId) return readFail(401, 'not_joined');
		const app = getApp();
		const row = app.crates.get(app.activeRoomId, id);
		const crate = row && crateOf(app, row, singerId);
		const shown = crate && (all || roomGate(app, singerId, 'crates').ok || browsable(crate));
		return shown ? readOk(withSung(app, crate)) : readFail(404, 'not_found');
	});
}
