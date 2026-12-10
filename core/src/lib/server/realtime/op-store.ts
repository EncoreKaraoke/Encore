// The op ledger's and the ack memo's rows on disk (#5228), so a restart keeps their 10 min. A sidecar SQLite file of
// its own beside encore.sqlite, not a table in the schema baseline: changing the baseline makes every existing install
// refuse to boot until its data folder (and its library) is deleted, and a resend ledger is not worth that. A missing
// file is created; a corrupt one is moved aside, and if none can be opened the ledger is memory-only, as before.
// Relative imports only: ws/room.ts reaches this.

import type { Database } from 'bun:sqlite';
import { renameSync } from 'node:fs';
import { openDb } from '../db';
import type { OpStore } from './op-ledger';

/** The line's own write-behind window (app.ts's `AuthoritativeState`). */
const FLUSH_MS = 250;
/** How long a write held back by a failed `before` may wait at most before it is tried again. */
const RETRY_MAX_MS = 30_000;

type Row = { at: number; sender: string; ack: string | null };

function open(path: string): Database {
	// openDb's handle, as every server handle is (row-cache.test.ts's guard); its Drizzle side is unused here.
	const db = openDb(path).sqlite;
	try {
		db.exec(
			'CREATE TABLE IF NOT EXISTS op_ledger (kind TEXT NOT NULL, key TEXT NOT NULL, sender TEXT NOT NULL, ' +
				'at INTEGER NOT NULL, ack TEXT, PRIMARY KEY (kind, key))'
		);
		// Reads every page, so a file that opens but is damaged is caught here rather than mid-party.
		const check = db.query<{ integrity_check: string }, []>('PRAGMA integrity_check').get();
		if (check?.integrity_check !== 'ok') throw new Error(`integrity check: ${check?.integrity_check ?? 'no answer'}`);
		return db;
	} catch (err) {
		db.close();
		throw err;
	}
}

/** The sidecar at `path`, or null when it cannot be used: a damaged file is moved aside once and a new one made. */
function openOrReplace(path: string): Database | null {
	try {
		return open(path);
	} catch (err) {
		console.error(`[ops] op ledger ${path} unreadable, starting it empty: ${String(err)}`);
	}
	if (path === ':memory:') return null;
	try {
		renameSync(path, `${path}.corrupt-${Date.now()}`);
		return open(path);
	} catch (err) {
		console.error(`[ops] op ledger kept in memory only: ${String(err)}`);
		return null;
	}
}

/** The ledger's store ('op') and the memo's ('ack'), one file between them. Writes are batched into one transaction a
 *  window later: one synchronous write per op cost about 7 ms of the socket loop, for each tap of a flood. `flush`
 *  writes what is pending now (a graceful stop).
 *
 *  `before` runs ahead of each write: the room passes the line's pending write (`flushPending`), so an op's change is on
 *  disk before its row is, and a restart between them re-acks nothing it did not keep (#5278). The row is recorded
 *  before the change is applied (hub.ts's `seenOp`), so the order of the two timers alone does not give that. While
 *  `before` throws, the rows stay pending and are tried again with backoff. */
export function openOpStores(
	path: string,
	flushMs = FLUSH_MS,
	before: () => void = () => {}
): { op: OpStore; ack: OpStore; flush(): void; close(): void } {
	const db = openOrReplace(path);
	const pending = new Map<string, { kind: string; key: string; row: Row | null }>();
	let timer: ReturnType<typeof setTimeout> | null = null;
	let failures = 0;
	const arm = (ms: number) => {
		timer ??= setTimeout(flush, ms);
		(timer as { unref?: () => void }).unref?.();
	};
	const flush = () => {
		if (timer) clearTimeout(timer);
		timer = null;
		if (!db || !pending.size) return void pending.clear();
		try {
			before();
			failures = 0;
		} catch (err) {
			failures++;
			const ms = Math.min(Math.max(flushMs, 1) * 2 ** failures, RETRY_MAX_MS);
			console.error(`[ops] op ledger write held until the line's is on disk, retrying in ${ms}ms: ${String(err)}`);
			return arm(ms);
		}
		const writes = [...pending.values()];
		pending.clear();
		try {
			const put = db.query(
				'INSERT INTO op_ledger (kind, key, sender, at, ack) VALUES (?, ?, ?, ?, ?) ' +
					'ON CONFLICT (kind, key) DO UPDATE SET sender = excluded.sender, at = excluded.at, ack = excluded.ack'
			);
			const drop = db.query('DELETE FROM op_ledger WHERE kind = ? AND key = ?');
			db.transaction(() => {
				for (const { kind, key, row } of writes)
					if (row) put.run(kind, key, row.sender, row.at, row.ack);
					else drop.run(kind, key);
			})();
		} catch (err) {
			// Memory stays authoritative: these rows only matter to a restart, so a failed write is logged, not fatal.
			console.error(`[ops] op ledger write failed: ${String(err)}`);
		}
	};
	const store = (kind: 'op' | 'ack'): OpStore => {
		const later = (key: string, row: Row | null) => {
			const id = `${kind}\u0000${key}`;
			pending.delete(id);
			pending.set(id, { kind, key, row });
			arm(flushMs);
		};
		return {
			load(since) {
				if (!db) return [];
				try {
					db.query('DELETE FROM op_ledger WHERE kind = ? AND at <= ?').run(kind, since);
					return db
						.query<{ id: string; at: number; sender: string; ack: string | null }, [string]>(
							'SELECT key AS id, at, sender, ack FROM op_ledger WHERE kind = ? ORDER BY at'
						)
						.all(kind);
				} catch (err) {
					console.error(`[ops] op ledger read failed, starting it empty: ${String(err)}`);
					return [];
				}
			},
			put: (id, at, sender, ack) => later(id, { at, sender, ack }),
			drop: (id) => later(id, null)
		};
	};
	return {
		op: store('op'),
		ack: store('ack'),
		flush,
		close() {
			flush();
			if (timer) clearTimeout(timer);
			timer = null;
			db?.close();
		}
	};
}
