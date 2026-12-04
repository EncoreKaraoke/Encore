// 00-shell §5.5: the More hub, a previewed box's only (DL-BLD-58); the layout's gate has already run.
import type { PageServerLoad } from './$types';
import { requirePreviewUi } from '$lib/server/preview-ui';

export const load: PageServerLoad = async ({ parent }) => {
	await parent();
	requirePreviewUi();
};
