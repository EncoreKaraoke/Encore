// #2947 (conductor ruling): a visitor bounced to join comes back to the page they asked for. `next` rides /join →
// /join/<CODE> → the join's success, checked at each end: a same-origin path only (`safeNextPath`), dot segments
// resolved as the browser would, and never a door, an API, the TV or admin. Anything else is `/`.
import { decodedPath, safeNextPath } from './next-path';

const NOT_A_RETURN = /^\/(join|removed|ended|admin|api|tv|metrics|media)(?:[/?#]|$)/;

/** Where the join sends you: `next` when it's a phone page here, else `/`. `safeNextPath` keeps only a same-origin
 *  path that reads as one, raw and decoded; the area check then reads it decoded, as the router will. */
export function joinNext(next: string | null | undefined): string {
	const path = safeNextPath(next);
	const decoded = decodedPath(new URL(path, 'http://encore.invalid').pathname);
	return decoded === null || NOT_A_RETURN.test(decoded) ? '/' : path;
}

/** `path` with `?next=` added when `next` is worth keeping (a phone page other than `/`). */
export function withJoinNext(path: string, next: string | null | undefined): string {
	const to = joinNext(next);
	return to === '/' ? path : `${path}?next=${encodeURIComponent(to)}`;
}
