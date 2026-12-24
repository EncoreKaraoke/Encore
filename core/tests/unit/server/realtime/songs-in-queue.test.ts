// AT-SET-02 (ENC-NGSET-001, NG-073): Songs in queue now takes any whole number from 1 to 20, and a singer with that
// many waiting is refused the next add with the phone's pick_limit line. The steppers' value mapping is here too.
import { expect, test } from 'bun:test';
import { DEFAULT_ROOM_SETTINGS, queueOverCap, type QueueEntry } from '$lib/contract';
import { pickLimitRefusal } from '$lib/server/realtime/queue-refusals';
import { en } from '$lib/copy/en';
import { errorCopy } from '$lib/copy/errors';
import { NO_LIMIT_STEP, boxFromStep, boxSteps, queueFromStep, queueSteps } from '$lib/settings-limits';

const waiting = (n: number, singerId: string): QueueEntry[] =>
	Array.from({ length: n }, (_, i) => ({
		id: `e${singerId}${i}`,
		mediaId: `m${i}`,
		singerId,
		status: 'queued',
		rotationSeq: i,
		addedAt: i + 1
	}));
const deps = (limit: number | null, entries: QueueEntry[]) =>
	({
		getSettings: () => ({ room: { ...DEFAULT_ROOM_SETTINGS, songsPerGuest: limit } }),
		state: { entries }
	}) as never;

test('AT-SET-02: at the default 10, the 10th waiting song is fine and the 11th is refused with pick_limit', () => {
	expect(DEFAULT_ROOM_SETTINGS.songsPerGuest).toBe(10);
	expect(pickLimitRefusal(deps(10, waiting(9, 'ana')), { id: 'new', singerId: 'ana' })).toBeNull();
	const refused = pickLimitRefusal(deps(10, waiting(10, 'ana')), { id: 'new', singerId: 'ana' });
	expect(refused?.code).toBe('pick_limit');
	expect(errorCopy({ ok: false, code: 'pick_limit', retryable: false })).toBe(en.errors.pick_limit);
	expect(en.errors.pick_limit).toStartWith("That's all you can have in the line for now");
	// Another singer's songs don't count, and a widened 17 holds the same way.
	expect(pickLimitRefusal(deps(10, waiting(10, 'bo')), { id: 'new', singerId: 'ana' })).toBeNull();
	expect(pickLimitRefusal(deps(17, waiting(17, 'ana')), { id: 'new', singerId: 'ana' })?.code).toBe('pick_limit');
});

test('NG-071 (5): Songs in queue may not sit over Processing at once; an uncapped box takes anything', () => {
	expect(queueOverCap(10, 10)).toBe(false);
	expect(queueOverCap(10, 11)).toBe(true);
	expect(queueOverCap(10, null)).toBe(true);
	expect(queueOverCap(0, null)).toBe(false);
	expect(queueOverCap(0, 20)).toBe(false);
});

test('AT-SET-04, AT-SET-05: the Songs in queue stepper stops at the cap, and offers No limit only when uncapped', () => {
	expect(queueSteps(10, 12)).toEqual({ value: 10, min: 1, max: 12 });
	expect(queueSteps(null, 0)).toEqual({ value: NO_LIMIT_STEP, min: 1, max: NO_LIMIT_STEP });
	expect(queueSteps(20, 0).max).toBe(NO_LIMIT_STEP);
	expect([queueFromStep(NO_LIMIT_STEP), queueFromStep(7)]).toEqual([null, 7]);
});

test('AT-SET-03: the Processing at once stepper stops at the room’s Songs in queue; No limit sits past 20', () => {
	expect(boxSteps(10, 10)).toEqual({ value: 10, min: 10, max: NO_LIMIT_STEP });
	expect(boxSteps(0, 10).value).toBe(NO_LIMIT_STEP);
	// A room with No limit holds the box at No limit.
	expect(boxSteps(0, null)).toEqual({ value: NO_LIMIT_STEP, min: NO_LIMIT_STEP, max: NO_LIMIT_STEP });
	expect([boxFromStep(NO_LIMIT_STEP), boxFromStep(12)]).toEqual([0, 12]);
});
