// (moment) (01 §3): the full-screen moments (join, the turn, ended, removed). 404 until previewed (DL-BLD-58), then
// AR-31's guard, so a finished moment's URL goes where it belongs.
import type { LayoutServerLoad } from './$types';
import { guardLoad } from '$lib/server/route-guard';
import { failOnFixtureFault } from '$lib/server/fixture-fault';

export const load: LayoutServerLoad = (event) => {
	guardLoad(event);
	failOnFixtureFault(event.locals);
	return {};
};
