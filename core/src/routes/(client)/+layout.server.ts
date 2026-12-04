// (client) (01 §3): the joined phone's pages. 404 until previewed (DL-BLD-58); never loads admin or TV data.
// shortcut: someone not joined goes to the old join at `/` until G-02's switch PR adds /join.
import { redirect } from '@sveltejs/kit';
import type { LayoutServerLoad } from './$types';
import { joinedSingerId } from '$lib/server/host-gate';
import { requirePreviewUi } from '$lib/server/preview-ui';

export const load: LayoutServerLoad = ({ cookies }) => {
	requirePreviewUi();
	if (!joinedSingerId(cookies)) redirect(303, '/');
	return {};
};
