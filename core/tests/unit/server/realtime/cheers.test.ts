// ENC-API-030 (D-06): reactions counted in people, capped at here minus the singers, with a cooldown.
import { describe, expect, test } from 'bun:test';
import {
	COOLDOWN_MS,
	COOLDOWN_TAPS,
	COOLDOWN_WINDOW_MS,
	RECENT_MAX,
	cheerOnce,
	createCheers,
	reactRefusal,
	type Cheerer
} from '$lib/server/realtime/cheers';

const T0 = 1_700_000_000_000;
const fan = (n: number): Cheerer => ({ key: `s${n}`, by: { singerId: `s${n}` }, firstName: `Fan${n}` });

function tally() {
	const clock = { now: T0 };
	return { clock, cheers: createCheers(() => clock.now) };
}

describe('counted in people', () => {
	test('AC1: 10 taps by one person count 1', () => {
		const { clock, cheers } = tally();
		for (let i = 0; i < 10; i++) {
			cheers.react('t1', fan(1), 'clap');
			// Slow enough that no tap is turned away, so all ten are counted taps.
			clock.now += COOLDOWN_WINDOW_MS;
		}
		expect(cheers.view('t1', 10).people).toBe(1);
		expect(cheers.cheerers('t1')).toEqual(new Map([['s1', T0]]));
	});

	test('AC2: the count never exceeds here minus singers', () => {
		const { cheers } = tally();
		for (let i = 0; i < 6; i++) cheers.react('t1', fan(i), 'love');
		expect(cheers.view('t1', 4).people).toBe(4);
		expect(cheers.view('t1', 0).people).toBe(0);
		expect(cheers.view('t1', -1).people).toBe(0);
		expect(cheers.view('t1', 20).people).toBe(6);
	});

	test('the two newest cheerers are named, newest first; cheering again makes you newest', () => {
		const { clock, cheers } = tally();
		for (const n of [1, 2, 3]) {
			cheers.react('t1', fan(n), 'fire');
			clock.now += 10;
		}
		expect(cheers.view('t1', 10).cheering).toEqual(['Fan3', 'Fan2']);
		cheers.react('t1', fan(1), 'star');
		expect(cheers.view('t1', 10).cheering).toEqual(['Fan1', 'Fan3']);
	});

	test('recent keeps the newest 8 bursts, oldest first', () => {
		const { clock, cheers } = tally();
		for (let i = 0; i < 12; i++) {
			cheers.react('t1', fan(i), 'again');
			clock.now += 1;
		}
		const { recent } = cheers.view('t1', 20);
		expect(recent).toHaveLength(RECENT_MAX);
		expect(recent[0]).toEqual({ kind: 'again', by: { singerId: 's4' }, at: new Date(T0 + 4).toISOString() });
		expect(recent.at(-1)!.by).toEqual({ singerId: 's11' });
	});

	test('Delete me mid-song: the person leaves the count, the names and the bursts at once', () => {
		const { clock, cheers } = tally();
		const kept: Cheerer = { key: 'p-maya', by: { singerId: 's-maya', personId: 'p-maya' }, firstName: 'Maya' };
		cheers.react('t1', fan(1), 'clap');
		clock.now += 10;
		cheers.react('t1', kept, 'love');
		expect(cheers.view('t1', 10).cheering).toEqual(['Maya', 'Fan1']);
		expect(cheers.forget(['p-maya', 's-maya'])).toBe(true);
		const after = cheers.view('t1', 10);
		expect(after.people).toBe(1);
		expect(after.cheering).toEqual(['Fan1']);
		expect(after.recent.map((b) => b.by.singerId)).toEqual(['s1']);
		// Nothing of theirs is left, so a second forget changes nothing and broadcasts nothing.
		expect(cheers.forget(['p-maya', 's-maya'])).toBe(false);
	});

	test('a new turn starts from nothing; an old turn reads as nothing', () => {
		const { cheers } = tally();
		cheers.react('t1', fan(1), 'clap');
		cheers.react('t2', fan(2), 'clap');
		expect(cheers.forget(['s1'])).toBe(false);
		expect(cheers.view('t1', 10)).toEqual({ people: 0, cheering: [], recent: [] });
		expect(cheers.view('t2', 10).people).toBe(1);
		expect(cheers.view(null, 10).people).toBe(0);
	});
});

describe('cooldown', () => {
	test(`after ${COOLDOWN_TAPS} accepted taps within ${COOLDOWN_WINDOW_MS} ms, taps are refused for ${COOLDOWN_MS} ms`, () => {
		const { clock, cheers } = tally();
		for (let i = 0; i < COOLDOWN_TAPS; i++) {
			expect(cheers.react('t1', fan(1), 'clap')).toBe('ok');
			clock.now += 100;
		}
		expect(cheers.react('t1', fan(1), 'clap')).toBe('cooldown');
		// Someone else is not held back by it.
		expect(cheers.react('t1', fan(2), 'clap')).toBe('ok');
		clock.now = T0 + (COOLDOWN_TAPS - 1) * 100 + COOLDOWN_MS - 1;
		expect(cheers.react('t1', fan(1), 'clap')).toBe('cooldown');
		clock.now += 1;
		expect(cheers.react('t1', fan(1), 'clap')).toBe('ok');
	});

	test('taps spread wider than the window never rest', () => {
		const { clock, cheers } = tally();
		for (let i = 0; i < 20; i++) {
			expect(cheers.react('t1', fan(1), 'clap')).toBe('ok');
			clock.now += COOLDOWN_WINDOW_MS / (COOLDOWN_TAPS - 1);
		}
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
	test('#5428: a react is recorded for the night only once counted; a refused or rested tap records nothing', () => {
		const { cheers } = tally();
		const recorded: string[] = [];
		const record = (turnId: string, by: { singerId: string }) => recorded.push(`${turnId}:${by.singerId}`);
		const ctx = { actorSingerId: 's1', onStage: stage, enabled: true };
		const tap = { turnId: 't1', kind: 'clap' as const };
		expect(cheerOnce(cheers, tap, { ...ctx, actorSingerId: undefined }, null, record)).toBe('not_joined');
		for (let i = 0; i < COOLDOWN_TAPS; i++) expect(cheerOnce(cheers, tap, ctx, fan(1), record)).toBeNull();
		expect(cheerOnce(cheers, tap, ctx, fan(1), record)).toBe('cooldown');
		expect(recorded).toEqual(Array(COOLDOWN_TAPS).fill('t1:s1'));
	});
});
