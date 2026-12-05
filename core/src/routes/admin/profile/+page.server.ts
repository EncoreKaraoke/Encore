// A-09 Model profile: admin only (the layout gate first, then the host check), and a previewed box's until
// ENC-ADMA-090 switches Admin live (PH-01). The profile and its usage counts come with the page (A-09 §5 Loading).
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { getApp } from '$lib/server/app';
import { requireHost } from '$lib/server/host-gate';
import { depsOf, profileView } from '$lib/server/jobs/model-settings';
import { previewUi } from '$lib/server/preview-ui';

export const load: PageServerLoad = async (event) => {
	await event.parent();
	requireHost(event);
	if (!previewUi()) error(404);
	return { view: profileView(depsOf(getApp())) };
};
