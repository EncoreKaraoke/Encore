// A-23 Processing metrics: admin only (the layout gate first, then the host check), and a previewed box's until
// ENC-ADMA-090 switches Admin live (PH-01); the old /metrics page stays until then.
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { requireHost } from '$lib/server/host-gate';
import { previewUi } from '$lib/server/preview-ui';

export const load: PageServerLoad = async (event) => {
	await event.parent();
	requireHost(event);
	if (!previewUi()) error(404);
	return {};
};
