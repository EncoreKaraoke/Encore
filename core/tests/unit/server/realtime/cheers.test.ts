// ENC-API-030 (D-06): reactions counted in people, capped at here minus the singers. NEW-08 (ENC-NGBE-011): never
// refused for volume, counted in cheers per kind and per person too, and shown as the last once-a-second count.
import { describe, expect, test } from 'bun:test';
import { RECENT_MAX, SENT_MAX, cheerOnce, createCheers, reactRefusal, type Cheerer } from '$lib/server/realtime/cheers';

const T0 = 1_700_000_000_000;
const fan = (n: number): Cheerer => ({ key: `s${n}`, by: { singerId: `s${n}` }, firstName: `Fan${n}` });

function tally() {
	const clock = { now: T0 };
	const cheers = createCheers(() => clock.now);
	/** The count as the room is shown it once the second's count goes out. */
	const seen = (id: string | null, cap: number) => (cheers.publish(), cheers.view(id, cap));
	return { clock, cheers, seen };
}

describe('counted in people', () => {
	test('AC1: 10 taps by one person count 1', () => {
		const { clock, cheers, seen } = tally();
		for (let i = 0; i < 10; i++) {
			cheers.react('t1', fan(1), 'clap');
			clock.now += 100;
		}
		expect(seen('t1', 10).people).toBe(1);
		expect(cheers.cheerers('t1')).toEqual(new Map([['s1', T0]]));
	});

	test('AC2: the count never exceeds here minus singers', () => {
		const { cheers, seen } = tally();
		for (let i = 0; i < 6; i++) cheers.react('t1', fan(i), 'love');
		expect(seen('t1', 4).people).toBe(4);
		expect(seen('t1', 0).people).toBe(0);
		expect(seen('t1', -1).people).toBe(0);
		expect(seen('t1', 20).people).toBe(6);
	});

	test('the two newest cheerers are named, newest first; cheering again makes you newest', () => {
		const { clock, cheers, seen } = tally();
		for (const n of [1, 2, 3]) {
			cheers.react('t1', fan(n), 'fire');
			clock.now += 10;
		}
		expect(seen('t1', 10).cheering).toEqual(['Fan3', 'Fan2']);
		cheers.react('t1', fan(1), 'star');
		expect(seen('t1', 10).cheering).toEqual(['Fan1', 'Fan3']);
	});

	test('recent keeps the newest 8 bursts, oldest first', () => {
		const { clock, cheers, seen } = tally();
		for (let i = 0; i < 12; i++) {
			cheers.react('t1', fan(i), 'again');
			clock.now += 1;
		}
		const { recent } = seen('t1', 20);
		expect(recent).toHaveLength(RECENT_MAX);
		expect(recent[0]).toEqual({ kind: 'again', by: { singerId: 's4' }, at: new Date(T0 + 4).toISOString() });
		expect(recent.at(-1)!.by).toEqual({ singerId: 's11' });
	});

	test('Delete me mid-song: the person leaves the count, the names, the bursts and the total at once', () => {
		const { clock, cheers, seen } = tally();
		const kept: Cheerer = { key: 'p-maya', by: { singerId: 's-maya', personId: 'p-maya' }, firstName: 'Maya' };
		cheers.react('t1', fan(1), 'clap');
		clock.now += 10;
		cheers.react('t1', kept, 'love', 5);
		cheers.react('t1', kept, 'clap', 2);
		expect(seen('t1', 10).cheering).toEqual(['Maya', 'Fan1']);
		expect(cheers.forget(['p-maya', 's-maya'])).toBe(true);
		// What the room was shown goes too, before the next second's count.
		const after = cheers.view('t1', 10);
		expect(after.people).toBe(1);
		expect(after.cheering).toEqual(['Fan1']);
		expect(after.recent.map((b) => b.by.singerId)).toEqual(['s1']);
		expect(after.total).toBe(1);
		// Their share of each kind goes too, so no kind's count is more than the total (#6108).
		expect(after.kinds).toEqual({ clap: 1 });
		expect(after.senders!.map((s) => s.firstName)).toEqual(['Fan1']);
		// Nothing of theirs is left, so a second forget changes nothing and broadcasts nothing.
		expect(cheers.forget(['p-maya', 's-maya'])).toBe(false);
	});

	test('a new turn starts from nothing; an old turn reads as nothing', () => {
		const { cheers, seen } = tally();
		cheers.react('t1', fan(1), 'clap');
		cheers.react('t2', fan(2), 'clap');
		expect(cheers.forget(['s1'])).toBe(false);
		expect(seen('t1', 10)).toEqual({ people: 0, cheering: [], recent: [] });
		expect(seen('t2', 10).people).toBe(1);
		expect(seen(null, 10).people).toBe(0);
	});
});

describe('NEW-08: unlimited, counted in cheers', () => {
	test('AT-CH-01: one guest 200 cheers in 25 s, none refused; the total is 200', () => {
		const { clock, cheers, seen } = tally();
		const ctx = { actorSingerId: 's1', onStage: { turnId: 't1', singerIds: ['singer'] }, enabled: true };
		const recorded: number[] = [];
		// A held stream: 8 a second, batched into 4 ops of 2.
		for (let i = 0; i < 100; i++) {
			expect(
				cheerOnce(cheers, { turnId: 't1', kind: 'clap', n: 2 }, ctx, fan(1), (_t, _b, n) => recorded.push(n))
			).toBe(null);
			clock.now += 250;
		}
		const view = seen('t1', 10);
		expect(view.total).toBe(200);
		expect(view.kinds).toEqual({ clap: 200 });
		expect(view.senders).toEqual([
			{ by: { singerId: 's1' }, firstName: 'Fan1', n: 200, at: new Date(T0 + 99 * 250).toISOString() }
		]);
		expect(recorded.reduce((a, b) => a + b)).toBe(200);
	});

	test('per kind and per person, the newest sender last', () => {
		const { clock, cheers, seen } = tally();
		cheers.react('t1', fan(1), 'clap', 8);
		clock.now += 10;
		cheers.react('t1', fan(2), 'fire', 3);
		clock.now += 10;
		cheers.react('t1', fan(1), 'fire');
		const view = seen('t1', 10);
		expect(view.total).toBe(12);
		expect(view.kinds).toEqual({ clap: 8, fire: 4 });
		expect(view.senders!.map((s) => [s.firstName, s.n])).toEqual([
			['Fan2', 3],
			['Fan1', 9]
		]);
	});

	test('the room is shown the count as the last publish took it', () => {
		const { cheers, seen } = tally();
		cheers.react('t1', fan(1), 'clap');
		expect(cheers.publish()).toBe(true);
		cheers.react('t1', fan(2), 'love', 4);
		expect(cheers.view('t1', 10).total).toBe(1);
		expect(seen('t1', 10).total).toBe(5);
		// Nothing new since: no count to send.
		expect(cheers.publish()).toBe(false);
	});

	test('a command that throws takes its cheers back, the shown count too (#5721)', () => {
		const { cheers, seen } = tally();
		cheers.react('t1', fan(1), 'clap');
		cheers.publish();
		const undo = cheers.saved();
		cheers.react('t1', fan(2), 'love', 4);
		cheers.publish();
		undo();
		expect(cheers.view('t1', 10).total).toBe(1);
		expect(seen('t1', 10).total).toBe(1);
	});
});

describe('#5933: emoji cheers and each person’s recent row (ENC-NGBE-008, NEW-01)', () => {
	test('an emoji cheer is a burst with its emoji, counted under kinds.emoji', () => {
		const { cheers, seen } = tally();
		cheers.react('t1', fan(1), 'emoji', 2, '🎉');
		cheers.react('t1', fan(2), 'clap');
		const v = seen('t1', 10);
		expect(v.recent[0]).toEqual({ kind: 'emoji', emoji: '🎉', by: { singerId: 's1' }, at: new Date(T0).toISOString() });
		expect(v.recent[1]).not.toHaveProperty('emoji');
		expect(v.kinds).toEqual({ emoji: 2, clap: 1 });
		expect(v.total).toBe(3);
	});

	test('the row: newest first, each cheer once, at most SENT_MAX; true only when it moved', () => {
		const { cheers } = tally();
		expect(cheers.sentBy('s1')).toEqual([]);
		expect(cheers.react('t1', fan(1), 'emoji', 1, '🎉')).toBe(true);
		// The same cheer again leaves the row as it is.
		expect(cheers.react('t1', fan(1), 'emoji', 1, '🎉')).toBe(false);
		expect(cheers.react('t1', fan(1), 'clap')).toBe(true);
		expect(cheers.react('t1', fan(1), 'emoji', 1, '🔥')).toBe(true);
		expect(cheers.react('t1', fan(1), 'emoji', 1, '🎉')).toBe(true);
		expect(cheers.sentBy('s1')).toEqual([
			{ kind: 'emoji', emoji: '🎉' },
			{ kind: 'emoji', emoji: '🔥' },
			{ kind: 'clap' }
		]);
		cheers.react('t1', fan(1), 'love');
		cheers.react('t1', fan(1), 'star');
		expect(SENT_MAX).toBe(4);
		expect(cheers.sentBy('s1')).toEqual([
			{ kind: 'star' },
			{ kind: 'love' },
			{ kind: 'emoji', emoji: '🎉' },
			{ kind: 'emoji', emoji: '🔥' }
		]);
		expect(cheers.sentBy('s2')).toEqual([]);
	});

	test('the row outlives the song, Delete me empties it, and a refused op’s restore puts it back', () => {
		const { cheers } = tally();
		cheers.react('t1', fan(1), 'clap');
		cheers.react('t2', fan(1), 'emoji', 1, '🎉');
		expect(cheers.sentBy('s1')).toEqual([{ kind: 'emoji', emoji: '🎉' }, { kind: 'clap' }]);
		const restore = cheers.saved();
		cheers.react('t2', fan(1), 'love');
		restore();
		expect(cheers.sentBy('s1')).toEqual([{ kind: 'emoji', emoji: '🎉' }, { kind: 'clap' }]);
		cheers.forget(['s1']);
		expect(cheers.sentBy('s1')).toEqual([]);
	});
});

describe('who may react (D-06 Auth)', () => {
	const stage = { turnId: 't1', singerIds: ['singer'] };
	test('joined, not singing, the turn on stage, reactions on', () => {
		expect(reactRefusal('t1', { actorSingerId: 'fan', onStage: stage, enabled: true })).toBeNull();
	});
	test('each refusal has its code', () => {
		expect(reactRefusal('t1', { actorSingerId: undefined, onStage: stage, enabled: true })).toBe('not_joined');
		expect(reactRefusal('t1', { actorSingerId: 'fan', onStage: stage, enabled: false })).toBe('forbidden');
		expect(reactRefusal('t1', { actorSingerId: 'fan', onStage: null, enabled: true })).toBe('forbidden');
		expect(reactRefusal('t0', { actorSingerId: 'fan', onStage: stage, enabled: true })).toBe('stale');
		expect(reactRefusal('t1', { actorSingerId: 'singer', onStage: stage, enabled: true })).toBe('forbidden');
	});
	test('#5133 (G-27 §4): nobody cheers a song still waiting for its Start', () => {
		expect(reactRefusal('t1', { actorSingerId: 'fan', onStage: stage, intro: true, enabled: true })).toBe('forbidden');
	});
	test('#5428: a react is recorded for the night only once counted; a refused one records nothing', () => {
		const { cheers } = tally();
		const recorded: string[] = [];
		const record = (turnId: string, by: { singerId: string }, n: number) =>
			recorded.push(`${turnId}:${by.singerId}:${n}`);
		const ctx = { actorSingerId: 's1', onStage: stage, enabled: true };
		const tap = { turnId: 't1', kind: 'clap' as const };
		expect(cheerOnce(cheers, tap, { ...ctx, actorSingerId: undefined }, null, record)).toBe('not_joined');
		for (let i = 0; i < 10; i++) expect(cheerOnce(cheers, tap, ctx, fan(1), record)).toBeNull();
		expect(cheerOnce(cheers, { ...tap, n: 8 }, ctx, fan(1), record)).toBeNull();
		expect(recorded).toEqual([...Array(10).fill('t1:s1:1'), 't1:s1:8']);
	});
});
