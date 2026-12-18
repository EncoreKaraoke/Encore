// G-26 §6-§7: the Sound sheet's writes show at once, roll back on a refusal, and a landed key change says so for 2 s.
import { describe, expect, test } from 'bun:test';
import type { Now, RoomOp } from '$lib/contract';
import type { RunOptions } from '$lib/party/ops';
import { t } from '$lib/copy';
import {
	KEY_TOAST_MS,
	SOUND_UNDO_MS,
	extendRun,
	keyLanding,
	setGuide,
	setKey,
	settledKey,
	soundChanges
} from '$lib/client/turn/sound';

const now = () => ({ turnId: 't1', keyShift: 0, guideLevel: 1 }) as Now;
function runner() {
	const sent: { op: RoomOp; o: RunOptions; undo?: () => void }[] = [];
	const run = (op: RoomOp, o: RunOptions) => {
		sent.push({ op, o, undo: o.apply?.() });
	};
	return { sent, run };
}

describe('#5645: a key on a TV that plays made keys', () => {
	test('a run of taps sends once, after the last has held still; stop sends nothing', async () => {
		let sent = 0;
		const taps = settledKey(() => sent++, 30);
		for (let i = 0; i < 5; i++) {
			taps.tap();
			await Bun.sleep(10);
		}
		expect(sent).toBe(0);
		await Bun.sleep(60);
		expect(sent).toBe(1);
		taps.tap();
		taps.stop();
		await Bun.sleep(60);
		expect(sent).toBe(1);
	});

	test('the ack says nothing; the key heard says when it lands, and a key still being made says it is coming', () => {
		const n = now();
		const { sent, run } = runner();
		const toasts: string[] = [];
		setKey(n, 2, run, (m) => toasts.push(m), true);
		sent[0]!.o.onSettled?.(true);
		expect(toasts).toEqual([]);
		const was = { key: 0, heard: 0 };
		expect(keyLanding(was, { key: 2, heard: 0, unmade: false })).toBe('Key +2 in about 10 s');
		expect(keyLanding({ key: 2, heard: 0 }, { key: 2, heard: 2, unmade: false })).toBe('Key +2 on the TV now');
		// Already made, or back to the original: it lands at once.
		expect(keyLanding(was, { key: 2, heard: 2, unmade: false })).toBe('Key +2 on the TV now');
		expect(keyLanding({ key: 2, heard: 2 }, { key: 0, heard: 0, unmade: false })).toBe(
			`Key ${t.turn.key.value(0)} on the TV now`
		);
		// Couldn't make it: the sheet says so, no toast; nothing moved, nothing said.
		expect(keyLanding({ key: 2, heard: 0 }, { key: 3, heard: 0, unmade: true })).toBeNull();
		expect(keyLanding({ key: 2, heard: 0 }, { key: 2, heard: 0, unmade: false })).toBeNull();
	});

	test('refused (the party not started, the turn moved on): the key is never applied, so nothing toasts', () => {
		const n = now();
		const { sent, run } = runner();
		const toasts: string[] = [];
		let settled = 0;
		const toast = (m: string) => void toasts.push(m);
		setKey(n, 2, run, toast, true, () => settled++);
		// Only the server moves the key: nothing shows as set before it answers, so a refusal has nothing to roll back.
		expect(sent[0]!.op).toEqual({ op: 'play.key', turnId: 't1', keyShift: 2 });
		expect(sent[0]!.undo).toBeUndefined();
		expect(n.keyShift).toBe(0);
		sent[0]!.o.onSettled?.(false);
		expect(settled).toBe(1);
		expect(n.keyShift).toBe(0);
		// The landing effect reads the room's key and the key heard, which never moved: no "in about 10 s", no "Key 0".
		expect(keyLanding({ key: 0, heard: 0 }, { key: n.keyShift, heard: 0, unmade: false })).toBeNull();
		expect(toasts).toEqual([]);
	});
});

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

describe('#5674: who else changed it (G-26 §5-§7)', () => {
	test('a run keeps its first `before` while its toast is up, for the same person on the same turn', () => {
		const a = extendRun(null, 't1', 'theo', 0, 1000);
		expect(a).toEqual({ turnId: 't1', by: 'theo', before: 0, until: 1000 + SOUND_UNDO_MS });
		expect(extendRun(a, 't1', 'theo', -1, 2000).before).toBe(0);
		expect(extendRun(a, 't1', 'theo', -1, 1000 + SOUND_UNDO_MS).before).toBe(-1);
		expect(extendRun(a, 't2', 'theo', -1, 2000).before).toBe(-1);
		expect(extendRun(a, 't1', 'priya', -1, 2000).before).toBe(-1);
	});
	test('the singer hears of a move someone else made, not their own or a new turn', () => {
		const was = { turnId: 't1', key: 0, guide: 1, keyBy: null, guideBy: null };
		expect(soundChanges(was, { ...was, key: -1, keyBy: 'theo' }, 'maya')).toEqual(['key']);
		expect(soundChanges(was, { ...was, key: -1, keyBy: 'theo', guide: 0, guideBy: 'jo' }, 'maya')).toEqual([
			'key',
			'guide'
		]);
		expect(soundChanges(was, { ...was, key: -1, keyBy: 'maya' }, 'maya')).toEqual([]);
		// Maya's own −1 in flight still shows Theo as the setter: not news. Theo's −2 after it is.
		const own = (kind: 'key' | 'guide', v: number | null) => kind === 'key' && (v === 0 || v === -1);
		expect(soundChanges(was, { ...was, key: -1, keyBy: 'theo' }, 'maya', own)).toEqual([]);
		expect(soundChanges(was, { ...was, key: -2, keyBy: 'theo' }, 'maya', own)).toEqual(['key']);
		expect(soundChanges(was, { ...was, turnId: 't2', key: -1, keyBy: 'theo' }, 'maya')).toEqual([]);
		expect(soundChanges(null, was, 'maya')).toEqual([]);
	});
});
