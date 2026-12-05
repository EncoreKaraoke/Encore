// (moment) (01 §3): the full-screen moments (join, the turn, ended, removed), under AR-31's guard, so a finished
// moment's URL goes where it belongs. A switched moment is live (`SWITCHED`: the join, ENC-JOIN-090); the turn, ended
// and removed answer 404 until their switch PRs (DL-BLD-58). The 404 comes first, here, so the guard can't send an
// unswitched moment somewhere instead. While the box is starting the layout renders S-09 at the requested URL, before
// any guard reads the room.
import type { LayoutServerLoad } from './$types';
import { guardLoad } from '$lib/server/route-guard';
import { requirePreviewUiFor } from '$lib/server/preview-ui';
import { failOnFixtureFault, roomStarting } from '$lib/server/fixture-fault';

export const load: LayoutServerLoad = (event) => {
	requirePreviewUiFor(event.url.pathname);
	if (roomStarting(event.locals)) return { starting: true };
	guardLoad(event);
	failOnFixtureFault(event.locals);
	return { starting: false };
};
