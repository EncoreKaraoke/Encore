// D-09's crate reads (#5577), for `/api/room/crates` and the loads that show them (G-05 Discover, G-09 All crates).
import type { CrateSummary } from '$lib/contract';
import { getApp } from '../app';
import { fixtureFirst } from '../reads/fixture-first';
import { readFail, readOk, type Read, type ReadEvent } from '../reads/result';
import { roomGate } from '../rooms/room-gate';
import { allCrates, cratesFor, roomCrates } from './service';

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
