// D-20: an op replayed with the same opId applies once, for 10 minutes.
import { expect, test } from 'bun:test';
import { AckMemo, MAX_OPS_PER_SENDER, OP_TTL_MS, OpLedger } from '$lib/server/realtime/op-ledger';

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
