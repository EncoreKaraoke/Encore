// ENC-TVF-001 (TV-41), ENC-TVC-090: the TV. Its first paint is the full `TvSnapshot` this screen's socket would be
// sent, so the right screen shows with real data before the socket connects.
import type { PageServerLoad } from './$types';
import { getApp } from '$lib/server/app';
import { fixtureTv } from '$lib/server/fixture-tv';
import { joinOrigin, publicOriginIsHttps } from '$lib/server/public-origin';
import { loadFault } from '$lib/server/reads/result';
import { TV_COOKIE, readTvCookie } from '$lib/server/rooms/tv-seat';
import { mintSessionToken } from '$lib/server/singers/session-token';

export const load: PageServerLoad = ({ cookies, locals, request, url }) => {
	// ONE TV PER ROOM: the screen's identity for the room's TV seat ($lib/server/rooms/tv-seat), minted once and re-set
	// on every load, so a reload, a core restart or a month of nightly use finds the same screen. `path: '/'` so the
	// /ws upgrade carries it; httpOnly so page script never sees it.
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
		const app = getApp();
		const at = joinOrigin(request, url, app.settings);
		return { first: app.outbox.tvPageSnapshot({ tvId, joinOrigin: at, fixture }) ?? null };
	} catch (error) {
		// Reported (S-02, #5626), then the socket's snapshot paints the screen instead.
		return { first: loadFault({ url }, error) };
	}
};
