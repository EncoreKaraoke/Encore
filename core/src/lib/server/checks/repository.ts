// D-13: who hid a check for the room tonight (`room_check_state`). D-14's ask shares the row. See
// docs/SERVER.md#setup-checks.
import { and, eq, inArray } from 'drizzle-orm';
import type { DB } from '../db/index';
import { participants, roomCheckState } from '../db/schema';
import type { CheckId, PersonRef } from '../../contract';
import { clearSeen } from '../admin/needs-you-seen';

/** An ask's Needs-you item id (A-06). */
export const askItemId = (checkId: CheckId) => `ask-${checkId}`;

export interface Stamp {
	by: PersonRef;
	at: number;
}

export interface CheckMarks {
	hidden?: Stamp;
	asked?: Stamp;
}

export class CheckState {
	#db: DB;
	constructor(db: DB) {
		this.#db = db;
	}

	/** `hidden_by` and `asked_by` hold the plain singer id, so the guest prune sees the stamp names them (#5421); the
	 *  PersonRef's `personId` is read back from `participants`. */
	marks(roomId: string): Map<CheckId, CheckMarks> {
		const rows = this.#db.select().from(roomCheckState).where(eq(roomCheckState.roomId, roomId)).all();
		const ids = [...new Set(rows.flatMap((r) => [r.hiddenBy, r.askedBy]).filter((id): id is string => id !== null))];
		const people = new Map(
			ids.length === 0
				? []
				: this.#db
						.select({ id: participants.id, personId: participants.personId })
						.from(participants)
						.where(inArray(participants.id, ids))
						.all()
						.map((s) => [s.id, s.personId])
		);
		const stamp = (singerId: string | null, at: number | null): Stamp | undefined => {
			if (singerId === null || at === null) return undefined;
			const personId = people.get(singerId);
			return { by: personId ? { singerId, personId } : { singerId }, at };
		};
		return new Map(
			rows.map((r) => [
				r.checkId as CheckId,
				{ hidden: stamp(r.hiddenBy, r.hiddenAt), asked: stamp(r.askedBy, r.askedAt) }
			])
		);
	}

	hide(roomId: string, checkId: CheckId, s: Stamp): void {
		const set = { hiddenBy: s.by.singerId, hiddenAt: s.at };
		this.#db
			.insert(roomCheckState)
			.values({ roomId, checkId, ...set })
			.onConflictDoUpdate({ target: [roomCheckState.roomId, roomCheckState.checkId], set })
			.run();
	}

	unhide(roomId: string, checkId: CheckId): void {
		this.#db
			.update(roomCheckState)
			.set({ hiddenBy: null, hiddenAt: null })
			.where(and(eq(roomCheckState.roomId, roomId), eq(roomCheckState.checkId, checkId)))
			.run();
	}

	/** D-14: one ask per check per night; asking again moves who and when, and is news to the admin again. */
	ask(roomId: string, checkId: CheckId, s: Stamp): void {
		const set = { askedBy: s.by.singerId, askedAt: s.at };
		this.#db
			.insert(roomCheckState)
			.values({ roomId, checkId, ...set })
			.onConflictDoUpdate({ target: [roomCheckState.roomId, roomCheckState.checkId], set })
			.run();
		clearSeen(this.#db, askItemId(checkId));
	}

	/** A check that reports ready forgets who hid it, who asked about it, and that the admin saw the ask. */
	clear(roomId: string, checkId: CheckId): void {
		this.#db
			.delete(roomCheckState)
			.where(and(eq(roomCheckState.roomId, roomId), eq(roomCheckState.checkId, checkId)))
			.run();
		clearSeen(this.#db, askItemId(checkId));
	}
}
