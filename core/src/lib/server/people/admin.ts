// The admin's Accounts (A-17, A-18; D-46): the account rows, and delete and merge, each a pending operation with a
// signed Undo and a 10 s window. The routes check the admin. See docs/SERVER.md#saved-accounts.

import { and, eq } from 'drizzle-orm';
import type { EncoreApp } from '../app';
import type { DB } from '../db/index';
import { accountMerges as merges } from '../db/schema';
import { PendingDeletes } from '../media/library-manage';
import type { PeopleRepository } from './repository';
import { forgetPerson } from './keep';
import { ulid, type AccountDetail, type AccountRow } from '../../contract';

/** D-46: the Undo window of a delete or a merge, and its signed token's use. */
export const ACCOUNT_UNDO_MS = 10_000;
export const ACCOUNT_UNDO_USE = 'account.undo';
export interface AccountUndo {
	id: string;
	kind: 'delete' | 'merge';
}

// One per app, beside it rather than on it, so the many app harnesses need no new field.
// shortcut: a delete still waiting when core stops is dropped, so nothing is deleted; move it onto the app's
// shutdown flush if that ever needs to finish instead.
const holds = new WeakMap<EncoreApp, PendingDeletes>();
const mergeHolds = new WeakMap<EncoreApp, PendingDeletes>();

/** The account deletes waiting out their Undo window (the library's own window and grace). */
export function accountDeletes(app: EncoreApp): PendingDeletes {
	let held = holds.get(app);
	if (!held) {
		held = new PendingDeletes(
			(personId) => {
				// Merged away or reset meanwhile: nothing left to delete.
				if (app.people.exists(personId)) forgetPerson(app, personId);
			},
			undefined,
			'accounts: delete'
		);
		holds.set(app, held);
	}
	return held;
}

/** The account merges waiting out their Undo window, by the person merged away. Each has its `account_merges` row. */
export function accountMerges(app: EncoreApp): PendingDeletes {
	let held = mergeHolds.get(app);
	if (!held) {
		held = new PendingDeletes((fromId) => applyMerge(app, fromId), undefined, 'accounts: merge');
		mergeHolds.set(app, held);
	}
	return held;
}

type MergeApp = Pick<EncoreApp, 'db' | 'people' | 'nights'>;

function pendingMerge(db: DB, fromId: string) {
	return db
		.select()
		.from(merges)
		.where(and(eq(merges.personId, fromId), eq(merges.status, 'pending')))
		.get();
}

function applyMerge({ db, people, nights }: MergeApp, fromId: string): void {
	const row = pendingMerge(db, fromId);
	if (!row) return;
	// Deleted meanwhile: nothing left to merge.
	if (people.exists(fromId) && people.exists(row.intoPersonId)) {
		people.merge(fromId, row.intoPersonId);
		nights.movePerson(fromId, row.intoPersonId);
	}
	db.update(merges).set({ status: 'applied' }).where(eq(merges.id, row.id)).run();
}

/** Boot: a merge a restart caught inside its window is applied, as its timer would have. */
export function settleMerges(app: MergeApp): void {
	const rows = app.db.select().from(merges).where(eq(merges.status, 'pending')).all();
	for (const r of rows) applyMerge(app, r.personId);
}

/** Either side of a delete or merge still in its window. */
export function accountPending(app: EncoreApp, personId: string): boolean {
	if (accountDeletes(app).has(personId) || accountMerges(app).has(personId)) return true;
	return !!app.db
		.select({ id: merges.id })
		.from(merges)
		.where(and(eq(merges.intoPersonId, personId), eq(merges.status, 'pending')))
		.get();
}

export type MergeRefusal = 'same' | 'unknown' | 'pending';

/** Merge `fromId` into `intoId` once the Undo window is over. Refused for one person, an unknown id, or either side
 *  of a delete or merge still waiting. */
export function mergeAccounts(app: EncoreApp, fromId: string, intoId: string): MergeRefusal | null {
	if (fromId === intoId) return 'same';
	if (!app.people.exists(fromId) || !app.people.exists(intoId)) return 'unknown';
	if (accountPending(app, fromId) || accountPending(app, intoId)) return 'pending';
	const now = app.now();
	app.db
		.insert(merges)
		.values({
			id: ulid(now),
			personId: fromId,
			intoPersonId: intoId,
			payload: JSON.stringify({ into: intoId }),
			createdAt: now,
			appliesAt: now + ACCOUNT_UNDO_MS
		})
		.run();
	accountMerges(app).schedule(fromId);
	return null;
}

/** A merge's Undo: false once it ran. */
export function undoMerge(app: EncoreApp, fromId: string): boolean {
	if (!accountMerges(app).undo(fromId)) return false;
	app.db
		.update(merges)
		.set({ status: 'undone' })
		.where(and(eq(merges.personId, fromId), eq(merges.status, 'pending')))
		.run();
	return true;
}

/** One kept person as A-17 lists them. */
function rowOf(app: EncoreApp, p: ReturnType<PeopleRepository['list']>[number]): AccountRow {
	const phones = app.people.devicesOf(p.id);
	const seen = Math.max(0, ...phones.map((d) => d.lastSeenAt));
	// The stored host names a singer, never a person (rooms.host), so it is matched through the person's singers.
	const host = app.rooms.host(app.activeRoomId)?.by.singerId;
	return {
		personId: p.id,
		name: p.displayName,
		slot: p.slot,
		phones: p.phones,
		// SQLite's exists() is 0 or 1.
		hasPassword: !!p.hasLogin,
		nightsKept: app.nights.nightsFor({ singerId: '', personId: p.id }).length,
		lastSeen: new Date(seen || app.people.createdAt(p.id)).toISOString(),
		admin: app.people.loginOf(p.id)?.admin ?? false,
		isHostNow: !!host && app.singers.byPerson(p.id).some((s) => s.id === host)
	};
}

/** Every kept person, but one being merged away or deleted, which is gone from the list at once (D-46, A-18 §6). */
export function listedPeople(app: EncoreApp): ReturnType<PeopleRepository['list']> {
	return app.people.list().filter((p) => !accountMerges(app).has(p.id) && !accountDeletes(app).has(p.id));
}

/** One person as {@link listedPeople} reads them: an account's own acts (reset code, sign out, admin) 404 one being
 *  merged away or deleted, as its GET does (#5036). */
export const isListed = (app: EncoreApp, personId: string): boolean =>
	app.people.exists(personId) && !accountMerges(app).has(personId) && !accountDeletes(app).has(personId);

/** Every kept person, last seen newest first (A-17). */
export function accountRows(app: EncoreApp): AccountRow[] {
	return listedPeople(app)
		.map((p) => rowOf(app, p))
		.sort((a, b) => b.lastSeen.localeCompare(a.lastSeen) || a.name.localeCompare(b.name));
}

/** One person as A-18 shows them, or null for none. `me` is the caller's own kept person, when they have one. */
export function accountDetail(app: EncoreApp, personId: string, me: string | null): AccountDetail | null {
	const p = listedPeople(app).find((x) => x.id === personId);
	if (!p) return null;
	const login = app.people.loginOf(personId);
	return {
		...rowOf(app, p),
		...(login ? { username: login.username } : {}),
		isMe: me === personId,
		// For A-18's warning only, never a guard: removing the last admin login is allowed (D-46), since the admin key
		// still opens Admin and can grant the power again.
		lastAdminLogin: !!login?.admin && app.people.adminLoginCount() === 1,
		pending: accountPending(app, personId)
	};
}
