// S-07: a cold /ended reads the night record (D-39), so it shows after the window and after a restart; the live room
// takes over once the socket is up. The (moment) layout's guard has already let only an ended night through. A
// fixture's ended room answers the same way (`?state=ended`).
import type { PageServerLoad } from './$types';
import { getApp } from '$lib/server/app';
import { fixtureEnded, type EndedPage } from '$lib/server/fixture-fault';
import { endedViewOf } from '$lib/server/nights/ended-view';
import { SESSION_COOKIE } from '$lib/server/singers/repository';

export const load: PageServerLoad = ({ cookies, locals }): EndedPage => {
	const fixture = fixtureEnded(locals);
	if (fixture) return fixture;
	const app = getApp();
	const name = app.singers.bySessionToken(cookies.get(SESSION_COOKIE))?.displayName;
	return { ended: endedViewOf(app, cookies), meName: name?.split(/\s+/)[0] || null };
};
