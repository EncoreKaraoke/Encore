// ADM-SH-10 / ADM-SH-13: where the admin gate sends a signed-out browser, and where sign-in may send it back.
import { decodedPath, safeNextPath } from '$lib/next-path';

/** The only admin URLs that render signed out (ADM-SH-10): A-04 and A-05. */
export const ADMIN_DOORS: readonly string[] = ['/admin/sign-in', '/admin/key'];

export function isAdminDoor(pathname: string): boolean {
	return ADMIN_DOORS.includes(pathname);
}

/** The gate's target for a signed-out `/admin/*` URL. A 303 keeps the fragment, so a log link's `#k=` rides along. */
export function signInHref(pathname: string, search: string): string {
	return `/admin/sign-in?next=${encodeURIComponent(pathname + search)}`;
}

/** `?next=` after sign-in: a same-origin path under `/admin` only, anything else `/admin` (ADM-SH-13). Dot segments
 *  are resolved first, as the browser would, so `/admin/../host` is not under `/admin`; the check reads the path
 *  decoded too, and resolved again, so an escaped slash or dot can't step out of it either. */
export function safeAdminNext(next: string | null | undefined): string {
	const u = new URL(safeNextPath(next, '/admin'), 'http://encore.invalid');
	const decoded = decodedPath(u.pathname);
	if (decoded === null) return '/admin';
	const under = (p: string) => /^\/admin(?:\/|$)/.test(p);
	if (!under(u.pathname) || !under(new URL(decoded, 'http://encore.invalid').pathname)) return '/admin';
	return `${u.pathname}${u.search}${u.hash}`;
}
