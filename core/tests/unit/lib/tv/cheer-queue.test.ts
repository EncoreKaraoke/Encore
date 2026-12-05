// T-04 §3 (DL-BLD-51, TVS-24): the cheer lane's queue, one chip at a time, the rest merged into "+N".
import { expect, test } from 'bun:test';
import type { ReactionBurst } from '$lib/contract';
import { CHEER_BUFFER, createCheerQueue } from '$lib/tv/stage/cheerQueue';

const T0 = Date.parse('2026-12-05T22:40:00Z');
const burst = (who: string, s: number, kind: ReactionBurst['kind'] = 'clap'): ReactionBurst => ({
	kind,
	by: { singerId: who },
	at: new Date(T0 + s * 1000).toISOString()
});

test('one chip carries the oldest waiting burst and the rest as +N; then nothing waits', () => {
	const q = createCheerQueue();
	q.offer([burst('jo', 1, 'fire'), burst('alex', 2), burst('theo', 3)]);
	expect(q.next()).toMatchObject({ singerId: 'jo', kind: 'fire', more: 2 });
	expect(q.next()).toBeNull();
});

test('the same bursts in a later delta are not shown again; only the new one waits', () => {
	const q = createCheerQueue();
	q.offer([burst('jo', 1)]);
	q.next();
	q.offer([burst('jo', 1), burst('alex', 2)]);
	expect(q.next()).toMatchObject({ singerId: 'alex', more: 0 });
});

test('the bursts the screen first painted with are history: a reload floats none of them', () => {
	const q = createCheerQueue([burst('jo', 1), burst('alex', 2)]);
	q.offer([burst('jo', 1), burst('alex', 2)]);
	expect(q.size).toBe(0);
	q.offer([burst('jo', 1), burst('alex', 2), burst('theo', 11)]);
	expect(q.next()).toMatchObject({ singerId: 'theo', more: 0 });
});

test('TVS-24: a wave of 30 keeps at most 8 waiting, the newest; the chip says +7', () => {
	const q = createCheerQueue();
	for (let i = 0; i < 30; i++) q.offer([burst(`p${i}`, i)]);
	expect(q.size).toBe(CHEER_BUFFER);
	expect(q.next()).toMatchObject({ singerId: 'p22', more: 7 });
});

test('over a long night the memory is pruned, and a burst the delta still carries is never shown twice', () => {
	const q = createCheerQueue();
	const recent: ReactionBurst[] = [];
	for (let i = 0; i < 500; i++) {
		recent.push(burst(`p${i % 40}`, i));
		if (recent.length > 8) recent.shift();
		q.offer(recent);
		expect(q.next(), `burst ${i}`).toMatchObject({ singerId: `p${i % 40}`, more: 0 });
	}
	q.offer(recent);
	expect(q.size).toBe(0);
});
