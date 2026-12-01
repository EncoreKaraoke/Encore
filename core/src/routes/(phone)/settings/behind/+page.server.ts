// Behind the lyrics (proposal 31): a page of the ROOM scope, so it loads exactly as /settings does.
import type { PageServerLoad } from './$types';
import { getApp } from '$lib/server/app';
import { settingsLock } from '$lib/server/settings-gate';

export const load: PageServerLoad = (event) => {
	// Throws the join redirect for a visitor who is neither the host nor joined.
	const locked = settingsLock(event);

	const app = getApp();
	return { settings: app.settings.getEffective(app.activeRoomId), locked };
};
