// (moment) (01 §3): the full-screen moments (join, the turn, ended, removed), under AR-31's guard, so a finished
// moment's URL goes where it belongs. While the box is starting the layout renders S-09 at the requested URL, before
// any guard reads the room.
import type { LayoutServerLoad } from './$types';
import { guardLoad } from '$lib/server/route-guard';
import { failOnFixtureFault, roomStarting } from '$lib/server/fixture-fault';

export const load: LayoutServerLoad = (event) => {
	if (roomStarting(event.locals)) return { starting: true };
	guardLoad(event);
	failOnFixtureFault(event.locals);
	return { starting: false };
};
