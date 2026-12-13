// AR-31: the (client) and (moment) loads send a URL that belongs to a finished moment where it belongs, so Back,
// Forward or a stale link never re-opens it. `guardRoute` is pure and unit-tested; `routeFacts` reads the session and
// the room. See docs/FRONTEND.md#route-groups.
import { redirect, type Cookies } from '@sveltejs/kit';
import { getApp } from './app';
import { endedView, settleNightEnd } from './nights/night-end';
import { endedViewOf } from './nights/ended-view';
import { fixtureEnded } from './fixture-fault';
import { isRoomRoute } from '../room-routes';
import { fixtureHasTurn } from './fixture-turn';
import { withJoinNext } from '../join-next';
import { turnRole } from './realtime/duet-op';

export interface RouteFacts {
	joined: boolean;
	/** A turn of yours is queued, on stage, or held for a new pick after its song failed (`picking`, G-24). */
	hasTurn: boolean;
	/** The night has ended (D-23). */
	ended: boolean;
}

const TURN_STATUSES: ReadonlySet<string> = new Set(['queued', 'playing', 'picking']);

/** `me` sings one of `entries` that is still a turn: as its singer, or as its joined duet partner (D-07). */
export function hasTurnIn(
	entries: readonly (Parameters<typeof turnRole>[0] & { status: string })[],
	me: string | undefined
): boolean {
	return entries.some((e) => turnRole(e, me) !== null && TURN_STATUSES.has(e.status));
}

export { isRoomRoute };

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

/** The path as SvelteKit's router matched it (`decode_pathname`), so `/%6Cine` is guarded as `/line` (#3890). */
function routedPath(raw: string): string {
	try {
		return raw.split('%25').map(decodeURI).join('%25');
	} catch {
		return raw;
	}
}

/** Both groups' load: AR-31. It reads `url`, so it runs on every move, Back and Forward included. */
export function guardLoad({
	cookies,
	url,
	locals
}: {
	cookies: Pick<Cookies, 'get'>;
	url: URL;
	locals: App.Locals;
}): void {
	const path = routedPath(url.pathname);
	const to = guardRoute(path, routeFacts({ cookies, locals }, path));
	if (to === '/join') {
		// #2947: where they were going rides along: this URL, or the `?next=` the settings gate sent to `/`.
		const asked = path === '/' ? url.searchParams.get('next') : `${url.pathname}${url.search}`;
		redirect(303, withJoinNext('/join', asked));
	}
	if (to !== null) redirect(303, to);
}

export function routeFacts(
	{ cookies, locals }: { cookies: Pick<Cookies, 'get'>; locals: App.Locals },
	path = ''
): RouteFacts {
	const app = getApp();
	// Settled before the caller's singer is first read: a close that just came due makes last night's seat no one
	// here (#4740). The layouts run this guard before any page load reads the caller (they await `parent()`).
	settleNightEnd(app);
	const me = locals.caller.singer?.id;
	return {
		joined: !!me,
		// D-32: a fixture room's turn for this phone keeps `/turn` open too (fixture-turn.ts).
		hasTurn: fixtureHasTurn(locals) || hasTurnIn(app.state.entries, me ?? undefined),
		// Inside End the night's Undo (D-23); after the close the room goes on with a new code, but `/ended` still
		// shows a night you were in (D-39's cold /ended), or a fixture's ended room.
		ended:
			endedView(app) !== null ||
			(path === '/ended' && (fixtureEnded(locals) !== null || endedViewOf(app, { cookies, locals }) !== null))
	};
}
