// (client) (01 §3): the joined phone's pages, under AR-31's guard; never loads admin or TV data. While the box is
// starting the layout renders S-09 at the requested URL, before any guard reads the room.
import type { LayoutServerLoad } from './$types';
import { guardLoad } from '$lib/server/route-guard';
import { failOnFixtureFault, fixtureHolds, roomStarting } from '$lib/server/fixture-fault';
import { getApp } from '$lib/server/app';
import { isUnreachableJoinOrigin } from '$lib/server/loopback';
import { joinOrigin } from '$lib/server/public-origin';

// `held`: a fixture room's `?state=loading` (S-04) holds the pages that read their own data in the phone (G-34), so
// they show their skeleton and fetch nothing. Here, so those pages need no server load of their own.
/** ENC-NGW-009: the address the canvas's Room view puts in its QR, as the TV's (`tv-snapshot.ts`). Only to a phone
 *  in the room (a `/you` page stays open after the night), and none when only this machine can open it (#5273). */
function roomJoinOrigin(event: Parameters<LayoutServerLoad>[0]): string | null {
	if (!event.locals.caller.singer) return null;
	const at = joinOrigin(event.request, event.url, getApp().settings);
	return isUnreachableJoinOrigin(at) ? null : at;
}

export const load: LayoutServerLoad = (event) => {
	if (roomStarting(event.locals)) return { starting: true, held: false, joinOrigin: null };
	// S-02's `?state=error` fails the page before the guard can send it to Join (the old (phone) layout had no guard).
	failOnFixtureFault(event.locals);
	guardLoad(event);
	return { starting: false, held: fixtureHolds(event.locals), joinOrigin: roomJoinOrigin(event) };
};
