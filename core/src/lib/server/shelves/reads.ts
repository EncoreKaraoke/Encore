// D-10's shelves read (#5577), for `/api/room/shelves` and G-05 Discover's load.
import type { Shelf } from '$lib/contract';
import { getApp } from '../app';
import { isPhase } from '../crates/service';
import { fixtureFirst } from '../reads/fixture-first';
import { readFail, readOk, type Read, type ReadEvent } from '../reads/result';
import { shelfSourceFor } from './service';
import { shelvesFor } from './shelves';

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
