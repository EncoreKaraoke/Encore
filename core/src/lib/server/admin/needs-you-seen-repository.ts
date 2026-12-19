// D-14/D-46: the Needs-you items the admin marked seen (`needs_you_seen`), by item id; what `NeedsYouItem.seen`
// reports. Mark as seen keeps the item (and the phone's "Asked …"); its Undo is accepted within SEEN_UNDO_MS of the
// mark. See docs/SERVER.md#setup-checks.
import { eq } from 'drizzle-orm';
import { SEEN_UNDO_MS } from '../../contract';
import type { DB } from '../db/index';
import { needsYouSeen } from '../db/schema';

/** Mark as seen and its Undo, for the route (`app.needsYouSeen`). */
export class NeedsYouSeen {
	#db: DB;
	constructor(db: DB) {
		this.#db = db;
	}

	mark(itemId: string, by: string | null, now: number): void {
		const set = { seenAt: now, seenBy: by };
		this.#db
			.insert(needsYouSeen)
			.values({ itemId, ...set })
			.onConflictDoUpdate({ target: needsYouSeen.itemId, set })
			.run();
	}

	/** Every item marked seen, by id. */
	seenIds(): Set<string> {
		return new Set(
			this.#db
				.select({ id: needsYouSeen.itemId })
				.from(needsYouSeen)
				.all()
				.map((r) => r.id)
		);
	}

	/** Mark as seen's Undo: `expired` past the window (the mark stays), `none` when it isn't marked. */
	unmark(itemId: string, now: number): 'ok' | 'expired' | 'none' {
		const row = this.#db.select().from(needsYouSeen).where(eq(needsYouSeen.itemId, itemId)).get();
		if (!row) return 'none';
		if (now - row.seenAt > SEEN_UNDO_MS) return 'expired';
		clearSeen(this.#db, itemId);
		return 'ok';
	}
}

/** The item went (its check reported Ready) or came back as news (a new ask): it is unseen. */
export function clearSeen(db: DB, itemId: string): void {
	db.delete(needsYouSeen).where(eq(needsYouSeen.itemId, itemId)).run();
}
