// #4610 (D-28, D-47): Room › Screens › Reload. Core sends the screen's own sockets `tv.reload`, live or once at its
// next connect, so the page reloads on it. Plain TS, so the unit suite reads it without a page.
import type { ServerFrame } from '../contract/socket';

/** Whether `frame` is core asking this screen to reload its page. */
export function isReloadOrder(frame: ServerFrame): boolean {
	return frame.t === 'event' && frame.e.kind === 'tv.reload';
}
