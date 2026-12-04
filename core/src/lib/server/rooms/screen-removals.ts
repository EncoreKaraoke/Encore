// A screen removed from Room > Screens waits out the library's Undo window before it goes (#1468). Until then it is
// left off the list, so the page's poll does not bring it back. See docs/SERVER.md#screens.

import type { PersonRef } from '../../contract/roles';
import { PendingDeletes } from '../media/library-manage';
import type { ScreensControl } from './tv-screens';

interface Removals {
	pending: PendingDeletes;
	/** Who asked, which the removed screen is told (T-15). */
	by: Map<string, PersonRef>;
}

// One per screens control, beside it rather than on it.
// shortcut: a removal still waiting when core stops is dropped, so the screen stays; it can be removed again.
const holds = new WeakMap<ScreensControl, Removals>();

function removalsOf(screens: ScreensControl): Removals {
	let held = holds.get(screens);
	if (!held) {
		const by = new Map<string, PersonRef>();
		const pending = new PendingDeletes((id) => {
			void screens.remove(id, by.get(id));
			by.delete(id);
		});
		held = { pending, by };
		holds.set(screens, held);
	}
	return held;
}

export function screenRemovals(screens: ScreensControl) {
	const { pending, by } = removalsOf(screens);
	return {
		has: (id: string) => pending.has(id),
		/** Runs every waiting removal now (shutdown, a test). */
		flush: () => pending.flush(),
		schedule(id: string, who?: PersonRef): void {
			if (who) by.set(id, who);
			pending.schedule(id);
		},
		undo(id: string): boolean {
			const back = pending.undo(id);
			if (back) by.delete(id);
			return back;
		}
	};
}

/** The list the page sees: every screen but one waiting to be removed. */
export function visibleScreens(screens: ScreensControl) {
	const held = screenRemovals(screens);
	return screens.list().filter((s) => !held.has(s.id));
}
