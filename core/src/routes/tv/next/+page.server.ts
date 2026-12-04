// ENC-TVF-001 (TV-41): the new TV, reached as `/tv?ui=next` (src/hooks.ts) in a previewed box (DL-BLD-58); anyone
// else is sent to the old `/tv`, which is unchanged. Its first paint is the full `TvSnapshot` this screen's socket
// would be sent, so the right screen shows with real data before the socket connects.
import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { getApp } from '$lib/server/app';
import { fixtureTv } from '$lib/server/fixture-tv';
import { previewUi } from '$lib/server/preview-ui';
import { joinOrigin, publicOriginIsHttps } from '$lib/server/public-origin';
import { TV_COOKIE, readTvCookie } from '$lib/server/rooms/tv-seat';
import { mintSessionToken } from '$lib/server/singers/repository';

export const load: PageServerLoad = ({ cookies, locals, request, url }) => {
	if (!previewUi()) redirect(307, '/tv');
	// The screen's identity for the room's TV seat, minted and re-set as the old page does (routes/tv/+page.server.ts).
	// shortcut: two copies until the TV switch PR deletes the old page.
	const tvId = readTvCookie(request.headers.get('cookie')) ?? mintSessionToken();
	cookies.set(TV_COOKIE, tvId, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure: publicOriginIsHttps(request, url),
		maxAge: 60 * 60 * 24 * 30
	});
	try {
		// A fixture build's `?at=` (D-32): the room the door just loaded paints first.
		const fixture = fixtureTv(locals);
		return { first: getApp().tvPageSnapshot?.({ tvId, joinOrigin: joinOrigin(request, url), fixture }) ?? null };
	} catch {
		// No app singleton under prerender or a unit load: the socket's snapshot paints the screen instead.
		return { first: null };
	}
};
