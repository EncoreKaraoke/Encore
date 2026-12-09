// (moment) (01 §3): the full-screen moments (join, the turn, ended, removed), under AR-31's guard, so a finished
// moment's URL goes where it belongs. While the box is starting the layout renders S-09 at the requested URL, before
// any guard reads the room.
import type { LayoutServerLoad } from './$types';
import { guardLoad } from '$lib/server/route-guard';
import { failOnFixtureFault, roomStarting } from '$lib/server/fixture-fault';

export const load: LayoutServerLoad = (event) => {
	// A moment's page is the guard's answer for this phone's session, so no cache keeps it: Back onto another
	// document's entry (QA-11: the /join a joined phone came from) asks the guard again, never shows a stale join form.
	event.setHeaders({ 'cache-control': 'private, no-store' });
	if (roomStarting(event.locals)) return { starting: true };
	guardLoad(event);
	failOnFixtureFault(event.locals);
	return { starting: false };
};
