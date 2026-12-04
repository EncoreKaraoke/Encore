// (client) (01 §3): the joined phone's pages. 404 until previewed (DL-BLD-58), then AR-31's guard; never loads admin
// or TV data.
import type { LayoutServerLoad } from './$types';
import { guardLoad } from '$lib/server/route-guard';

export const load: LayoutServerLoad = (event) => {
	guardLoad(event);
	return {};
};
