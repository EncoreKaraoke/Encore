// The host check every host-only route and page runs. See docs/SERVER.md#the-host-key.
import { redirect, type Cookies } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { HOST_COOKIE } from '$lib/server/host-key';
import type { Actor } from '$lib/server/capabilities';
import { DEVICE_COOKIE, DEVICE_COOKIE_SECURE } from '$lib/server/people/repository';
import { SESSION_COOKIE } from '$lib/server/singers/repository';

/** The admin key's own session, without the admin-account path: only a key holder may turn that flag on. */
export function holdsHostKey(cookies: Pick<Cookies, 'get'>): boolean {
	const app = getApp();
	return app.hostKey.isHost(cookies.get(HOST_COOKIE), app.now());
}

/**
 * The host: a live admin-key session, or a phone kept by a login carrying the admin flag (proposal 30 v2), so the
 * owner unlocks Server by being logged in. Read only from cookies; a stale or planted device token matches no row.
 */
export function isHost(cookies: Pick<Cookies, 'get'>): boolean {
	if (holdsHostKey(cookies)) return true;
	const token = cookies.get(DEVICE_COOKIE_SECURE) ?? cookies.get(DEVICE_COOKIE);
	if (!token) return false;
	const app = getApp();
	const device = app.people.byDevice(token, app.now());
	return device ? app.people.loginOf(device.person.id)?.admin === true : false;
}

/** Who is asking, for `can()`: the host, and the singer joined on this phone. */
export function actorOf(cookies: Pick<Cookies, 'get'>): Actor {
	return { host: isHost(cookies), singerId: getApp().singers.bySessionToken(cookies.get(SESSION_COOKIE))?.id };
}

/** For a host-only PAGE load: anyone else goes to /host, which says how to unlock, and comes back after. */
export function requireHost({ cookies, url }: { cookies: Pick<Cookies, 'get'>; url: URL }): void {
	if (!isHost(cookies)) redirect(303, `/host?next=${encodeURIComponent(`${url.pathname}${url.search}`)}`);
}
