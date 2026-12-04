// AR-31: the (client) and (moment) loads send a URL that belongs to a finished moment where it belongs, so Back,
// Forward or a stale link never re-opens it. `guardRoute` is pure and unit-tested; `routeFacts` reads the session and
// the room. See docs/FRONTEND.md#route-groups.
import { redirect, type Cookies } from '@sveltejs/kit';
import { getApp } from './app';
import { joinedSingerId } from './host-gate';
import { endedView, settleNightEnd } from './nights/night-end';
import { requirePreviewUi } from './preview-ui';

export interface RouteFacts {
	joined: boolean;
	/** A turn of yours is queued or on stage. */
	hasTurn: boolean;
	/** The night has ended (D-23). */
	ended: boolean;
}

/** AR-31a: the routes that need a live room. The `/you/*` routes are yours, so they stay reachable. */
const ROOM =
	/^\/(|search|surprise|line|now|turn|crates|playlists|room|browse\/[^/]+|song\/.+|save\/.+|duet\/.+)(\/.*)?$/;

export const isRoomRoute = (path: string): boolean => ROOM.test(path);

/** Where `path` belongs, or null when it may render. First rule that holds wins. */
export function guardRoute(path: string, f: RouteFacts): string | null {
	if (path.startsWith('/join')) return f.joined ? '/' : null;
	if (path === '/ended') return f.ended ? null : '/';
	if (path === '/removed') return f.joined ? '/' : null;
	if (isRoomRoute(path)) {
		if (!f.joined) return '/join';
		if (f.ended) return '/ended';
		// The after-song memo is page state, never on the server: a reload with no turn left goes home (G-24 §7.4).
		if (path === '/turn' && !f.hasTurn) return '/';
	}
	return null;
}

// shortcut: `/join` is a stand-in until G-02's switch PR; someone not joined goes to the old join at `/` until then.
const JOIN_NOW = '/';

/** Both groups' load: 404 unless previewed (DL-BLD-58), then AR-31. It reads `url`, so it runs on every move, Back
 *  and Forward included. */
export function guardLoad({ cookies, url }: { cookies: Pick<Cookies, 'get'>; url: URL }): void {
	requirePreviewUi();
	const to = guardRoute(url.pathname, routeFacts(cookies));
	if (to !== null) redirect(303, to === '/join' ? JOIN_NOW : to);
}

export function routeFacts(cookies: Pick<Cookies, 'get'>): RouteFacts {
	const app = getApp();
	const me = joinedSingerId(cookies);
	settleNightEnd(app);
	return {
		joined: !!me,
		hasTurn:
			!!me && app.state.entries.some((e) => e.singerId === me && (e.status === 'queued' || e.status === 'playing')),
		// Inside End the night's Undo (D-23); after the close the room goes on with a new code.
		ended: endedView(app) !== null
	};
}
