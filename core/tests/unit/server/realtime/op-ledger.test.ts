// D-20: an op replayed with the same opId applies once, for 10 minutes.
import { expect, test } from 'bun:test';
import { AckMemo, MAX_OPS_PER_SENDER, OP_TTL_MS, OpLedger } from '$lib/server/realtime/op-ledger';
import { sqliteOpStore } from '$lib/server/realtime/op-store';
import { migratedDb } from '$lib/server/db/test-db';
import { opLedger } from '$lib/server/db/schema';

test("D-08 (R3): a replay gets the op's first ack back, for 10 minutes; a second set never changes it", () => {
	let now = 1_000;
	const acks = new AckMemo<{ rev: number; undo?: string }>(() => now);
	expect(acks.get('op-1')).toBeUndefined();
	acks.set('op-1', { rev: 7, undo: 'tok' });
	acks.set('op-1', { rev: 9 });
	expect(acks.get('op-1')).toEqual({ rev: 7, undo: 'tok' });
	now += OP_TTL_MS - 1;
	expect(acks.get('op-1')).toEqual({ rev: 7, undo: 'tok' });
	now += 2;
	expect(acks.get('op-1')).toBeUndefined();
});

test('D-20: the same opId sent twice applies once; checking does not record', () => {
	let now = 1_000;
	const ops = new OpLedger(() => now);
	expect(ops.has('op-1')).toBe(false);
	expect(ops.has('op-1')).toBe(false);
	expect(ops.record('op-1')).toBe(false);
	expect(ops.record('op-1')).toBe(true);
	now += OP_TTL_MS - 1;
	expect(ops.record('op-1')).toBe(true);
});

test('D-20: past 10 minutes the op is forgotten, and newer ones are kept', () => {
	let now = 1_000;
	const ops = new OpLedger(() => now);
	ops.record('old');
	now += 60_000;
	ops.record('newer');
	now += OP_TTL_MS - 60_000;
	expect(ops.has('old')).toBe(false);
	expect(ops.has('newer')).toBe(true);
});

test("D-08 (R3): one phone's flood drops only its own oldest answers, never another phone's", () => {
	const acks = new AckMemo<number>(() => 1_000);
	acks.set('ana-1', 1, 'ana');
	for (let i = 0; i <= MAX_OPS_PER_SENDER; i++) acks.set(`ben-${i}`, i, 'ben');
	expect(acks.get('ana-1')).toBe(1);
	expect(acks.get('ben-0')).toBeUndefined();
	expect(acks.get('ben-1')).toBe(1);
	expect(acks.get(`ben-${MAX_OPS_PER_SENDER}`)).toBe(MAX_OPS_PER_SENDER);
});

test("D-20: one phone's burst evicts only its own oldest ops, never another phone's", () => {
	const ops = new OpLedger(() => 1_000);
	ops.record('ana-1', 'ana');
	for (let i = 0; i <= MAX_OPS_PER_SENDER; i++) ops.record(`ben-${i}`, 'ben');
	expect(ops.has('ana-1')).toBe(true);
	expect(ops.has('ben-0')).toBe(false);
	expect(ops.has(`ben-${MAX_OPS_PER_SENDER}`)).toBe(true);
});

test('#4603: past the shared cap, the sender holding the most loses its oldest, never a phone under its own cap', () => {
	const ops = new OpLedger(() => 1_000);
	const acks = new AckMemo<number>(() => 1_000);
	ops.record('ana-1', 'ana');
	acks.set('ana-1', 1, 'ana');
	// Eight phones at their own cap fill the room's ledger; a ninth op of a flooder must not push Ana's out.
	for (let s = 0; s < 8; s++)
		for (let i = 0; i < MAX_OPS_PER_SENDER; i++) {
			ops.record(`f${s}-${i}`, `flood${s}`);
			acks.set(`f${s}-${i}`, i, `flood${s}`);
		}
	ops.record('ben-1', 'ben');
	acks.set('ben-1', 1, 'ben');
	expect(ops.record('ana-1', 'ana')).toBe(true); // her resend applies once
	expect(acks.get('ana-1')).toBe(1);
	expect(ops.has('ben-1')).toBe(true);
	expect(ops.has('f0-0')).toBe(false); // a flooder's oldest went instead
});

test('#5228: on disk, a restart keeps the ops applied and their first acks for the rest of the 10 min, then forgets them', () => {
	const db = migratedDb();
	let now = 1_000;
	const boot = () => {
		const stores = [sqliteOpStore(db, 'op'), sqliteOpStore(db, 'ack')] as const;
		return {
			ops: new OpLedger(() => now, stores[0]),
			acks: new AckMemo<{ t: 'ack'; rev: number; undo?: string }>(() => now, stores[1]),
			flush: () => stores.forEach((s) => s.flush())
		};
	};
	const first = boot();
	first.ops.record('op-1', 'ana');
	first.acks.set('op-1', { t: 'ack', rev: 7, undo: 'tok' }, 'ana');
	now += 1_000;
	first.ops.record('op-2', 'ben');
	// Written behind, in one transaction: nothing is on disk until the window's flush.
	const rows = () => db.select({ kind: opLedger.kind, key: opLedger.key }).from(opLedger).all();
	expect(rows()).toEqual([]);
	first.flush();
	expect(rows()).toHaveLength(3);

	// A restart: nothing in memory, the same database.
	now += 60_000;
	const after = boot();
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
	after.flush();
	expect(rows()).toEqual([{ kind: 'op', key: 'op-2' }]);
	now += 1_000;
	boot();
	expect(rows()).toEqual([]);
});

test("#5228: an entry evicted at a sender's cap goes from disk too, so a restart does not bring it back", () => {
	const db = migratedDb();
	const now = 1_000;
	const store = sqliteOpStore(db, 'op');
	const ops = new OpLedger(() => now, store);
	for (let i = 0; i <= MAX_OPS_PER_SENDER; i++) ops.record(`f-${i}`, 'flood');
	store.flush();
	const again = new OpLedger(() => now, sqliteOpStore(db, 'op'));
	expect(again.has('f-0')).toBe(false);
	expect(again.has(`f-${MAX_OPS_PER_SENDER}`)).toBe(true);
});
