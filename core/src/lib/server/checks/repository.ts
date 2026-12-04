// D-13: who hid a check for the room tonight (`room_check_state`). D-14's ask shares the row. See
// docs/SERVER.md#setup-checks.
import { and, eq } from 'drizzle-orm';
import type { DB } from '../db/index';
import { roomCheckState } from '../db/schema';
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

const stamp = (by: string | null, at: number | null): Stamp | undefined =>
	by !== null && at !== null ? { by: JSON.parse(by) as PersonRef, at } : undefined;

export class CheckState {
	#db: DB;
	constructor(db: DB) {
		this.#db = db;
	}

	marks(roomId: string): Map<CheckId, CheckMarks> {
		const rows = this.#db.select().from(roomCheckState).where(eq(roomCheckState.roomId, roomId)).all();
		return new Map(
			rows.map((r) => [
				r.checkId as CheckId,
				{ hidden: stamp(r.hiddenBy, r.hiddenAt), asked: stamp(r.askedBy, r.askedAt) }
			])
		);
	}

	hide(roomId: string, checkId: CheckId, s: Stamp): void {
		const set = { hiddenBy: JSON.stringify(s.by), hiddenAt: s.at };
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
		const set = { askedBy: JSON.stringify(s.by), askedAt: s.at };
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
