// A-22 Tag songs: admin only (the layout gate first, then the host check).
import type { PageServerLoad } from './$types';
import { getApp } from '$lib/server/app';
import { taggedSongs } from '$lib/server/admin/tags';
import { requireHost } from '$lib/server/host-gate';

export const load: PageServerLoad = async (event) => {
	await event.parent();
	requireHost(event);
	const { media } = getApp();
	return taggedSongs(media.listReady(), media.allTags());
};
