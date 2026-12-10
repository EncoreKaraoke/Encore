// The op ledger's and the ack memo's rows on disk (`op_ledger`, #5228), so a restart keeps their 10 min. Relative
// imports only: ws/room.ts reaches this.

import { and, eq, lte } from 'drizzle-orm';
import type { DB } from '../db';
import { opLedger } from '../db/schema';
import type { OpStore } from './op-ledger';

/** The line's own write-behind window (app.ts's `AuthoritativeState`): an op's row is armed after its change is, so
 *  the change reaches disk first, and a restart between them re-acks nothing it did not apply. */
const FLUSH_MS = 250;

/** One `kind`'s rows: 'op' for the ledger, 'ack' for the memo. Writes are batched into one transaction a window
 *  later: one synchronous write per op cost about 7 ms of the socket loop, for each tap of a flood. */
export function sqliteOpStore(db: DB, kind: 'op' | 'ack', flushMs = FLUSH_MS): OpStore & { flush(): void } {
	// Each key's newest write, in order; null deletes it.
	const pending = new Map<string, { at: number; sender: string; ack: string | null } | null>();
	let timer: ReturnType<typeof setTimeout> | null = null;
	const flush = () => {
		if (timer) clearTimeout(timer);
		timer = null;
		const writes = [...pending];
		pending.clear();
		try {
			db.transaction((tx) => {
				for (const [key, row] of writes) {
					if (!row)
						tx.delete(opLedger)
							.where(and(eq(opLedger.kind, kind), eq(opLedger.key, key)))
							.run();
					else
						tx.insert(opLedger)
							.values({ kind, key, ...row })
							.onConflictDoUpdate({ target: [opLedger.kind, opLedger.key], set: row })
							.run();
				}
			});
		} catch (err) {
			// Memory stays authoritative: these rows only matter to a restart, so a failed write is logged, not fatal.
			console.error(`[ops] ledger write failed: ${String(err)}`);
		}
	};
	const later = (key: string, row: { at: number; sender: string; ack: string | null } | null) => {
		pending.delete(key);
		pending.set(key, row);
		timer ??= setTimeout(flush, flushMs);
		(timer as { unref?: () => void }).unref?.();
	};
	return {
		load(since) {
			db.delete(opLedger)
				.where(and(eq(opLedger.kind, kind), lte(opLedger.at, since)))
				.run();
			return db
				.select({ id: opLedger.key, at: opLedger.at, sender: opLedger.sender, ack: opLedger.ack })
				.from(opLedger)
				.where(eq(opLedger.kind, kind))
				.orderBy(opLedger.at)
				.all();
		},
		put: (id, at, sender, ack) => later(id, { at, sender, ack }),
		drop: (id) => later(id, null),
		flush
	};
}
