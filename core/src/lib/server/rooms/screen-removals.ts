// A screen removed on the Screens page waits out the library's Undo window before it goes (#1468). Until then it is
// left off the list, so the page's poll does not bring it back. See docs/SERVER.md#screens.

import { PendingDeletes } from '../media/library-manage';
import type { ScreensControl } from './tv-screens';

// One per screens control, beside it rather than on it.
// shortcut: a removal still waiting when core stops is dropped, so the screen stays; it can be removed again.
const holds = new WeakMap<ScreensControl, PendingDeletes>();

export function screenRemovals(screens: ScreensControl): PendingDeletes {
	let held = holds.get(screens);
	if (!held) {
		held = new PendingDeletes((id) => void screens.remove(id));
		holds.set(screens, held);
	}
	return held;
}

/** The list the page sees: every screen but one waiting to be removed. */
export function visibleScreens(screens: ScreensControl) {
	const held = screenRemovals(screens);
	return screens.list().filter((s) => !held.has(s.id));
}
