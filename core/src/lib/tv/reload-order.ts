// #4610 (D-28, D-47): Room › Screens › Reload. Core sends the screen's own sockets `tv.reload`, live or once at its
// next connect, so the page reloads on it. Plain TS, so the unit suite reads it without a page.
import type { ServerFrame } from '../contract/socket';

/** Whether `frame` is core asking this screen to reload its page. */
export function isReloadOrder(frame: ServerFrame): boolean {
	return frame.t === 'event' && frame.e.kind === 'tv.reload';
}

const DONE_KEY = 'encore.tv.reloaded';
/** Whether to reload for `frame`: a reload order this page has not already done. A reload sent to a socket that had
 *  gone quiet is also queued for its next connect (#5268), so a page that did it skips the second copy. */
export function reloadFor(frame: ServerFrame, store: Pick<Storage, 'getItem' | 'setItem'>): boolean {
	if (frame.t !== 'event' || frame.e.kind !== 'tv.reload') return false;
	if (store.getItem(DONE_KEY) === frame.e.id) return false;
	store.setItem(DONE_KEY, frame.e.id);
	return true;
}
