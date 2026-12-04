// (moment) (01 §3): the full-screen moments (join, the turn, ended, removed). 404 until previewed (DL-BLD-58).
import type { LayoutServerLoad } from './$types';
import { requirePreviewUi } from '$lib/server/preview-ui';

export const load: LayoutServerLoad = () => {
	requirePreviewUi();
	return {};
};
