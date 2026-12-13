// D-33's join preview read (#5577), for `GET /api/join/{code}` and G-01's load.
import { normalizeRoomCodeInput } from '$lib/contract';
import type { JoinPreview } from '$lib/contract/join';
import { getApp } from '../app';
import { fixtureFirst } from '../reads/fixture-first';
import { readFail, readOk, type Read, type ReadEvent } from '../reads/result';
import { joinPreview } from './join-request';

/** Everything the join screens show before a session exists, for the code as typed or scanned. No auth and no join;
 *  30 a minute per address (`429 rate_limited`, with `retryAfter`). `you` comes from this phone's cookies alone. */
export function joinRead(event: ReadEvent, code: string): Read<JoinPreview> {
	return fixtureFirst(event, { kind: 'join', code }, () => {
		// Normalised as the code entry does, so a QR's raw value and a typed code resolve alike. A malformed code is
		// joinPreview's 400, after the per-address bucket (#5036).
		const r = joinPreview(getApp(), normalizeRoomCodeInput(code), event.getClientAddress(), event.cookies, event);
		return 'status' in r ? readFail(r.status, r.code, r.status === 429, r.retryAfter) : readOk(r);
	});
}
