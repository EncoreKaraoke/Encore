// The admin Accounts page (proposal 30 v2, PR 5b): delete an account after an Undo window, and merge two into one.
// Host only; the routes check it. See docs/SERVER.md#saved-accounts.

import type { EncoreApp } from '../app';
import { PendingDeletes } from '../media/library-manage';
import { forgetPerson } from './keep';

// One per app, beside it rather than on it, so the many app harnesses need no new field.
// shortcut: a delete still waiting when core stops is dropped, so nothing is deleted; move it onto the app's
// shutdown flush if that ever needs to finish instead.
const holds = new WeakMap<EncoreApp, PendingDeletes>();

/** The account deletes waiting out their Undo window (the library's own window and grace). */
export function accountDeletes(app: EncoreApp): PendingDeletes {
	let held = holds.get(app);
	if (!held) {
		held = new PendingDeletes((personId) => {
			// Merged away or reset meanwhile: nothing left to delete.
			if (app.people.exists(personId)) forgetPerson(app, personId);
		});
		holds.set(app, held);
	}
	return held;
}

export type MergeRefusal = 'same' | 'unknown' | 'pending';

/** Merge `fromId` into `intoId`, atomically. Refused for one person, an unknown id, or one waiting to be deleted. */
export function mergeAccounts(app: EncoreApp, fromId: string, intoId: string): MergeRefusal | null {
	if (fromId === intoId) return 'same';
	if (!app.people.exists(fromId) || !app.people.exists(intoId)) return 'unknown';
	const pending = accountDeletes(app);
	if (pending.has(fromId) || pending.has(intoId)) return 'pending';
	app.people.merge(fromId, intoId);
	return null;
}
