// G-26 §6-§7: the Sound sheet's writes show at once, roll back on a refusal, and a landed key change says so for 2 s.
import { describe, expect, test } from 'bun:test';
import type { Now, RoomOp } from '$lib/contract';
import type { RunOptions } from '$lib/party/ops';
import { KEY_TOAST_MS, setGuide, setKey } from '$lib/client/turn/sound';

const now = () => ({ turnId: 't1', keyShift: 0, guideLevel: 1 }) as Now;
function runner() {
	const sent: { op: RoomOp; o: RunOptions; undo?: () => void }[] = [];
	const run = (op: RoomOp, o: RunOptions) => {
		sent.push({ op, o, undo: o.apply?.() });
	};
	return { sent, run };
}

describe('setKey', () => {
	test('Key + from 0 sends play.key {keyShift: 1}, shows +1 at once, and toasts "Key +1 on the TV now" for 2 s', () => {
		const n = now();
		const { sent, run } = runner();
		const toasts: [string, number][] = [];
		setKey(n, 1, run, (m, ms) => toasts.push([m, ms]));
		expect(sent[0]!.op).toEqual({ op: 'play.key', turnId: 't1', keyShift: 1 });
		expect(n.keyShift).toBe(1);
		sent[0]!.o.onSettled?.(true);
		expect(toasts).toEqual([['Key +1 on the TV now', KEY_TOAST_MS]]);
	});
	test('a refusal rolls the value back and toasts nothing here (the queue says why)', () => {
		const n = now();
		const { sent, run } = runner();
		const toasts: string[] = [];
		setKey(n, -2, run, (m) => toasts.push(m));
		expect(n.keyShift).toBe(-2);
		sent[0]!.undo?.();
		sent[0]!.o.onSettled?.(false);
		expect(n.keyShift).toBe(0);
		expect(toasts).toEqual([]);
	});
});

describe('setGuide', () => {
	test('sends play.guide with the level, shown at once, rolled back on a refusal', () => {
		const n = now();
		const { sent, run } = runner();
		setGuide(n, 0.5, run);
		expect(sent[0]!.op).toEqual({ op: 'play.guide', turnId: 't1', level: 0.5 });
		expect(n.guideLevel).toBe(0.5);
		sent[0]!.undo?.();
		expect(n.guideLevel).toBe(1);
	});
});
