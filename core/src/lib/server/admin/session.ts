// D-45: the admin channel's session, read from a request's cookies at the upgrade and re-read each window. Kept out of
// the room's socket modules (ws/), which never read an admin session for a room control (API-07).
// Relative imports only: server.ts loads this.
import type { EncoreApp } from '../app';
import { hostByTokens } from '../host-check';
import { ADMIN_COOKIE } from '../host-key';
import { DEVICE_COOKIE, DEVICE_COOKIE_SECURE } from '../people/device-cookie';
import type { AdminSession } from './snapshot';

/** Re-arch D (#5430): what the admin session reads of the app. */
type SessionApp = Pick<EncoreApp, 'hostKey' | 'now' | 'people'>;

/** One cookie's value from a Cookie header. */
export function cookieOf(header: string | null, name: string): string | undefined {
	for (const part of (header ?? '').split(';')) {
		const i = part.indexOf('=');
		if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
	}
	return undefined;
}

/** The admin tokens a request carries: the key's session, and a kept phone whose login has the admin flag. */
export interface AdminTokens {
	key?: string;
	device?: string;
}
export const adminTokens = (cookie: string | null): AdminTokens => ({
	key: cookieOf(cookie, ADMIN_COOKIE),
	device: cookieOf(cookie, DEVICE_COOKIE_SECURE) ?? cookieOf(cookie, DEVICE_COOKIE)
});

/** The session those tokens hold now, or null: the door's own check (D-03). */
export function adminSessionOf(app: SessionApp, t: AdminTokens): AdminSession | null {
	if (!hostByTokens(app, t.key, t.device)) return null;
	if (app.hostKey.isHost(t.key, app.now())) return { via: 'key', until: app.hostKey.until(t.key, app.now()) };
	return { via: 'login', until: null };
}
