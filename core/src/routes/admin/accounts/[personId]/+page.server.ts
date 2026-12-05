// A-18 Account: admin only (the layout gate first, then the host check), and a previewed box's until ENC-ADMA-090
// switches Admin live (PH-01). `via` says whether this browser holds the key's own session, which giving admin power
// needs (D-46).
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { adminVia, requireHost } from '$lib/server/host-gate';
import { previewUi } from '$lib/server/preview-ui';

export const load: PageServerLoad = async (event) => {
	await event.parent();
	requireHost(event);
	if (!previewUi()) error(404);
	return { via: adminVia(event.cookies) };
};
