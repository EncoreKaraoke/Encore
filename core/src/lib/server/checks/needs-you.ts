// D-14: the room's asks as admin Needs you items, and the admin's "Mark as seen" on them. The admin channel
// (ENC-API-092) reads `askItems` into Needs you; until then an ask is stored and pushed to no admin socket.
// See docs/SERVER.md#setup-checks.
import { eq } from 'drizzle-orm';
import type { DB } from '../db/index';
import { needsYouSeen } from '../db/schema';
import { isBoxCheck, type CheckId, type NeedsYouItem } from '../../contract';
import type { CheckMarks } from './repository';

/** How long "Mark as seen" can be undone (03 §2 undo inverses). */
export const UNSEE_WINDOW_MS = 10_000;

/** An ask's item id: one per check, so Mark as seen and its Undo address the same row. */
export const askItemId = (checkId: CheckId) => `ask-${checkId}`;

export class NeedsYouSeen {
	#db: DB;
	constructor(db: DB) {
		this.#db = db;
	}

	seenAt(itemId: string): number | undefined {
		return this.#db.select().from(needsYouSeen).where(eq(needsYouSeen.itemId, itemId)).all()[0]?.seenAt;
	}

	see(itemId: string, at: number, by: string | null): void {
		const set = { seenAt: at, seenBy: by };
		this.#db
			.insert(needsYouSeen)
			.values({ itemId, ...set })
			.onConflictDoUpdate({ target: needsYouSeen.itemId, set })
			.run();
	}

	unsee(itemId: string): void {
		this.#db.delete(needsYouSeen).where(eq(needsYouSeen.itemId, itemId)).run();
	}
}

/** The room's open asks, oldest first, each named by who asked. A seen ask leaves the list (A-06 "row leaves"). */
export function askItems(
	marks: Map<CheckId, CheckMarks>,
	seen: Pick<NeedsYouSeen, 'seenAt'>,
	nameOf: (singerId: string) => string
): NeedsYouItem[] {
	const items: NeedsYouItem[] = [];
	for (const [checkId, m] of marks) {
		if (!m.asked || !isBoxCheck(checkId)) continue;
		const id = askItemId(checkId);
		if (seen.seenAt(id) !== undefined) continue;
		items.push({
			id,
			level: 'info',
			kind: 'ask',
			checkId: checkId as NeedsYouItem['checkId'],
			params: { name: nameOf(m.asked.by.singerId), check: checkId },
			at: new Date(m.asked.at).toISOString()
		});
	}
	return items.sort((a, b) => a.at.localeCompare(b.at));
}
