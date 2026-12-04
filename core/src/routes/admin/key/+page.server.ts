// A-05: renders signed out and signed in (a door, ADM-SH-10), on a previewed box only (DL-BLD-58).
import type { PageServerLoad } from './$types';
import { requirePreviewUi } from '$lib/server/preview-ui';

export const load: PageServerLoad = async ({ parent }) => {
	await parent();
	requirePreviewUi();
};
