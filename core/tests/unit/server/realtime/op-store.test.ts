// #5228: the op ledger and the ack memo on disk, in a sidecar file of their own beside encore.sqlite, so a restart
// keeps their 10 min. Missing or damaged, the sidecar is an empty ledger; a graceful stop writes what is pending.
import { afterAll, expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { AckMemo, MAX_OPS_PER_SENDER, OP_TTL_MS, OpLedger } from '$lib/server/realtime/op-ledger';
import { openOpStores } from '$lib/server/realtime/op-store';
import { AuthoritativeState } from '$lib/server/state/store';

const dir = mkdtempSync(join(tmpdir(), 'enc-opstore-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
let n = 0;
const fresh = () => join(dir, `case-${n++}`, 'op-ledger.sqlite');
const rows = (path: string) => {
	const db = new Database(path, { readonly: true });
	try {
		return db.query<{ kind: string; key: string }, []>('SELECT kind, key FROM op_ledger ORDER BY at').all();
	} finally {
		db.close();
	}
};

function boot(path: string, now: () => number) {
	const stores = openOpStores(path);
	return {
		ops: new OpLedger(now, stores.op),
		acks: new AckMemo<{ t: 'ack'; rev: number; undo?: string }>(now, stores.ack),
		stores
	};
}

test('a restart keeps the ops applied and their first acks for the rest of the 10 min, then forgets them', () => {
	const path = fresh();
	let now = 1_000;
	const first = boot(path, () => now);
	first.ops.record('op-1', 'ana');
	first.acks.set('op-1', { t: 'ack', rev: 7, undo: 'tok' }, 'ana');
	now += 1_000;
	first.ops.record('op-2', 'ben');
	// Written behind, in one transaction: nothing is on disk until the window's flush.
	expect(rows(path)).toEqual([]);
	first.stores.close();
	expect(rows(path)).toHaveLength(3);

	// A restart: nothing in memory, the same file.
	now += 60_000;
	const after = boot(path, () => now);
	expect(after.ops.record('op-1', 'ana')).toBe(true);
	expect(after.acks.get('op-1')).toEqual({ t: 'ack', rev: 7, undo: 'tok' });
	expect(after.ops.has('op-2')).toBe(true);
	// An op the old core never got is new.
	expect(after.ops.has('op-3')).toBe(false);

	// Past op-1's 10 min it goes from memory and from disk; op-2, a second younger, stays a second longer.
	now = 1_000 + OP_TTL_MS;
	expect(after.ops.has('op-1')).toBe(false);
	expect(after.acks.get('op-1')).toBeUndefined();
	expect(after.ops.has('op-2')).toBe(true);
	after.stores.flush();
	expect(rows(path)).toEqual([{ kind: 'op', key: 'op-2' }]);
	after.stores.close();
	now += 1_000;
	boot(path, () => now).stores.close();
	expect(rows(path)).toEqual([]);
});

test("an entry evicted at a sender's cap goes from disk too, so a restart does not bring it back", () => {
	const path = fresh();
	const first = boot(path, () => 1_000);
	for (let i = 0; i <= MAX_OPS_PER_SENDER; i++) first.ops.record(`f-${i}`, 'flood');
	first.stores.close();
	const again = boot(path, () => 1_000);
	expect(again.ops.has('f-0')).toBe(false);
	expect(again.ops.has(`f-${MAX_OPS_PER_SENDER}`)).toBe(true);
	again.stores.close();
});

test("a graceful stop's flush writes the pending rows at once, not a window later", () => {
	const path = fresh();
	const first = boot(path, () => 1_000);
	first.ops.record('op-1', 'ana');
	first.acks.set('op-1', { t: 'ack', rev: 3 }, 'ana');
	first.stores.flush();
	// Still open, as at a stop: a fresh core on the same file already sees them.
	const after = boot(path, () => 2_000);
	expect(after.ops.has('op-1')).toBe(true);
	expect(after.acks.get('op-1')).toEqual({ t: 'ack', rev: 3 });
	first.stores.close();
	after.stores.close();
});

test('a missing sidecar is made; a damaged one is moved aside and the ledger starts empty', () => {
	const path = fresh();
	expect(existsSync(path)).toBe(false);
	const made = boot(path, () => 1_000);
	expect(existsSync(path)).toBe(true);
	made.ops.record('op-1', 'ana');
	made.stores.close();

	writeFileSync(path, 'not a database at all, and long enough to look like one '.repeat(200));
	const damaged = boot(path, () => 2_000);
	expect(damaged.ops.has('op-1')).toBe(false);
	// It still works, and keeps what it gets from now on.
	expect(damaged.ops.record('op-2', 'ana')).toBe(false);
	damaged.stores.close();
	expect(rows(path)).toEqual([{ kind: 'op', key: 'op-2' }]);
	expect(readdirSync(join(path, '..')).some((f) => f.startsWith('op-ledger.sqlite.corrupt-'))).toBe(true);
});

test('an ack row that is not JSON is no answer, and the op is still known applied', () => {
	const path = fresh();
	const first = boot(path, () => 1_000);
	first.ops.record('op-1', 'ana');
	first.acks.set('op-1', { t: 'ack', rev: 3 }, 'ana');
	first.stores.close();
	const db = new Database(path);
	db.query("UPDATE op_ledger SET ack = '{oops' WHERE kind = 'ack'").run();
	db.close();
	const after = boot(path, () => 2_000);
	expect(after.acks.get('op-1')).toBeUndefined();
	expect(after.ops.has('op-1')).toBe(true);
	after.stores.close();
});

test("#5278: the rows are written after the line's pending write, and wait while it fails", () => {
	const path = fresh();
	const order: string[] = [];
	let failing = true;
	const stores = openOpStores(path, 1, () => {
		order.push('line');
		if (failing) throw new Error('SQLITE_FULL');
	});
	const ops = new OpLedger(() => 1_000, stores.op);
	ops.record('op-1', 'ana');
	stores.flush();
	// The line could not be written, so neither is the row: a restart must not re-ack a change it lost.
	expect(order).toEqual(['line']);
	expect(rows(path)).toEqual([]);
	failing = false;
	stores.flush();
	expect(order).toEqual(['line', 'line']);
	expect(rows(path)).toEqual([{ kind: 'op', key: 'op-1' }]);
	stores.close();
});

test('#5278: as the room wires it, an op recorded before its change is applied still reaches disk after it', () => {
	const path = fresh();
	const order: string[] = [];
	const state = new AuthoritativeState({ persist: () => void order.push('line') }, 60_000);
	const stores = openOpStores(path, 1, () => state.flushPending());
	const ops = new OpLedger(() => 1_000, stores.op);
	// hub.ts's order: `seenOp` records, then the op is applied.
	ops.record('op-1', 'ana');
	state.applyQueueOp({ op: 'line.remove', id: 'none' });
	stores.flush();
	order.push(rows(path).length ? 'ledger' : 'no ledger');
	expect(order).toEqual(['line', 'ledger']);
	// Nothing pending on the line: the ledger writes on its own.
	ops.record('op-2', 'ana');
	stores.flush();
	expect(order).toEqual(['line', 'ledger']);
	expect(rows(path)).toHaveLength(2);
	stores.close();
});

test('#5278: a revive reworks each ack read back at boot, and not one set in this process', () => {
	const path = fresh();
	type Ack = { t: 'ack'; rev: number; undo?: string };
	const strip = ({ undo: _, ...ack }: Ack): Ack => ack;
	const first = openOpStores(path);
	const live = new AckMemo<Ack>(() => 1_000, first.ack, strip);
	live.set('op-1', { t: 'ack', rev: 7, undo: 'tok' }, 'ana');
	expect(live.get('op-1')).toEqual({ t: 'ack', rev: 7, undo: 'tok' });
	first.close();
	const after = openOpStores(path);
	expect(new AckMemo(() => 2_000, after.ack, strip).get('op-1')).toEqual({ t: 'ack', rev: 7 });
	after.close();
});

test('gracefulShutdown flushes the op ledger right after the line, on the first signal and the second', () => {
	const server = readFileSync(join(resolve(import.meta.dir, '../../../..'), 'server.ts'), 'utf8');
	const body = server.slice(server.indexOf('async function gracefulShutdown'));
	const fn = body.slice(0, body.indexOf('\n}\n'));
	const flushes = [...fn.matchAll(/state\.flushNow\(\);[\s\S]*?(\S+\(\);)/g)].map((m) => m[1]);
	expect(flushes).toEqual(['room.flushOps();', 'room.flushOps();']);
});
