// (client) (01 §3): the joined phone's pages. 404 until previewed (DL-BLD-58), then AR-31's guard; never loads admin
// or TV data. While the box is starting the layout renders S-09 at the requested URL, before any guard reads the room.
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
