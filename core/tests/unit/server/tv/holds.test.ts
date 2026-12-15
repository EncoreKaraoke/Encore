// #2672 (D-21, D-22, D-09, D-17): the TV's between-songs cards: each for its `TvTimings` hold, one at a time in the
// order asked, never over a song, a phase change replacing a phase card, a featured card ending with its crate.
import { describe, expect, test } from 'bun:test';
import { phaseAsk, TvHolds } from '$lib/server/tv/holds';
import { scene } from '$lib/server/tv/scene';
import { TV_TIMINGS } from '$lib/server/tv/tv-snapshot';
import { AuthoritativeState } from '$lib/server/state/store';

const T = 1_000_000;
const { phaseMs, featuredMs, soFarMs } = TV_TIMINGS;

describe('TvHolds', () => {
	test('#5264: one card per gap while a turn waits: T-09 holds it, T-10 waits for the next gap', () => {
		const h = new TvHolds(TV_TIMINGS);
		h.ask(phaseAsk('warmup', 'peak'));
		h.ask({ kind: 'featured' });
		// Waiting is not due: only the card on show holds the turn.
		expect(h.due(T)).toBe(false);
		expect(h.at(T, true, true)?.kind).toBe('phase');
		expect(h.due(T + phaseMs - 1)).toBe(true);
		// T-09 ends: the gap has had its card, so T-10 waits and the turn starts (8 s, not 18 s).
		expect(h.at(T + phaseMs, true, true)).toBeNull();
		expect(h.due(T + phaseMs)).toBe(false);
		// The song plays, ends: the next gap is T-10's.
		h.at(T + phaseMs + 1, false, true);
		expect(h.at(T + 2 * phaseMs, true, true)?.kind).toBe('featured');
	});

	test('#5264: with no turn waiting, the next card follows on the clear stage', () => {
		const h = new TvHolds(TV_TIMINGS);
		h.ask(phaseAsk('warmup', 'peak'));
		h.ask({ kind: 'featured' });
		h.at(T, true);
		expect(h.at(T + phaseMs, true)?.kind).toBe('featured');
	});

	test("#5264: a person's Play ends the card on show and keeps the one behind it", () => {
		const h = new TvHolds(TV_TIMINGS);
		h.ask(phaseAsk('warmup', 'peak'));
		h.ask({ kind: 'featured' });
		h.at(T, true, true);
		h.end();
		expect(h.due(T + 1)).toBe(false);
		h.at(T + 2, false, true);
		expect(h.at(T + 3, true, true)?.kind).toBe('featured');
	});

	test('a phase change shows for phaseMs, then nothing', () => {
		const h = new TvHolds(TV_TIMINGS);
		h.ask(phaseAsk('warmup', 'peak'));
		expect(h.at(T, true)).toEqual({ kind: 'phase', from: 'warmup', to: 'peak', endsAt: T + phaseMs });
		expect(h.endsAt()).toBe(T + phaseMs);
		expect(h.at(T + phaseMs - 1, true)?.kind).toBe('phase');
		expect(h.at(T + phaseMs, true)).toBeNull();
		expect(h.endsAt()).toBeNull();
	});

	test('over a song nothing shows, and a card asked mid-song starts when the stage clears (AR-40)', () => {
		const h = new TvHolds(TV_TIMINGS);
		h.ask({ kind: 'featured' });
		expect(h.at(T, false)).toBeNull();
		expect(h.at(T + 60_000, true)).toEqual({ kind: 'featured', endsAt: T + 60_000 + featuredMs });
	});

	test("a second crate featured while T-10 shows the first restarts the card for it, once, not after the first's", () => {
		const h = new TvHolds(TV_TIMINGS);
		h.ask({ kind: 'featured' });
		expect(h.at(T, true)?.endsAt).toBe(T + featuredMs);
		h.ask({ kind: 'featured' });
		const t = T + 4_000;
		expect(h.at(t, true)).toEqual({ kind: 'featured', endsAt: t + featuredMs });
		expect(h.at(t + featuredMs, true)).toBeNull();
	});

	test('a crate featured while T-10 shows with a phase card waiting restarts behind the phase card (#5023)', () => {
		const h = new TvHolds(TV_TIMINGS);
		h.ask({ kind: 'featured' });
		h.at(T, true);
		h.ask(phaseAsk('warmup', 'peak'));
		h.ask({ kind: 'featured' });
		const t = T + 4_000;
		expect(h.at(t, true)).toEqual({ kind: 'phase', from: 'warmup', to: 'peak', endsAt: t + phaseMs });
		expect(h.at(t + phaseMs, true)).toEqual({ kind: 'featured', endsAt: t + phaseMs + featuredMs });
		expect(h.at(t + phaseMs + featuredMs, true)).toBeNull();
	});

	test('one at a time, in the order asked: the phase card, then the crate it featured, then the night so far', () => {
		const h = new TvHolds(TV_TIMINGS);
		h.ask(phaseAsk('peak', 'late'));
		h.ask({ kind: 'featured' });
		h.ask({ kind: 'so-far' });
		expect(h.at(T, true)?.kind).toBe('phase');
		const f = T + phaseMs;
		expect(h.at(f, true)).toEqual({ kind: 'featured', endsAt: f + featuredMs });
		const s = f + featuredMs;
		expect(h.at(s, true)).toEqual({ kind: 'so-far', endsAt: s + soFarMs });
		expect(h.at(s + soFarMs, true)).toBeNull();
	});

	test('the same kind asked twice waits once; a new phase change replaces the phase card on show (D-22 Undo)', () => {
		const h = new TvHolds(TV_TIMINGS);
		h.ask({ kind: 'so-far' });
		h.ask({ kind: 'so-far' });
		expect(h.at(T, true)?.kind).toBe('so-far');
		expect(h.at(T + soFarMs, true)).toBeNull();
		h.ask(phaseAsk('peak', 'late'));
		expect(h.at(T, true)).toMatchObject({ kind: 'phase', to: 'late' });
		h.ask(phaseAsk('late', 'peak'));
		expect(h.at(T + 20_000, true)).toEqual({ kind: 'phase', from: 'late', to: 'peak', endsAt: T + 20_000 + phaseMs });
	});

	test('a featured card ends with its crate (D-09)', () => {
		const h = new TvHolds(TV_TIMINGS);
		h.ask({ kind: 'featured' });
		expect(h.at(T, true)?.kind).toBe('featured');
		h.drop('featured');
		expect(h.at(T + 1, true)).toBeNull();
	});

	test('a second phase change while cards wait goes ahead of them, replacing the first (the #2677 review)', () => {
		const h = new TvHolds(TV_TIMINGS);
		h.ask(phaseAsk('warmup', 'peak'));
		h.ask({ kind: 'featured' });
		// Mid-song, so nothing shows yet.
		expect(h.at(T, false)).toBeNull();
		h.ask(phaseAsk('peak', 'late'));
		expect(h.at(T + 1, true)).toMatchObject({ kind: 'phase', from: 'peak', to: 'late' });
		expect(h.at(T + 1 + phaseMs, true)?.kind).toBe('featured');
		expect(h.at(T + 1 + phaseMs + featuredMs, true)).toBeNull();
	});

	test('a phase start features its crate right after the phase card, ahead of a waiting so-far (the #2686 review)', () => {
		// Show the night was asked mid-song; then the phase changes and features its crate.
		const h = new TvHolds(TV_TIMINGS);
		h.ask({ kind: 'so-far' });
		h.ask(phaseAsk('warmup', 'peak'));
		h.ask({ kind: 'featured' });
		expect(h.at(T, true)?.kind).toBe('phase');
		expect(h.at(T + phaseMs, true)?.kind).toBe('featured');
		expect(h.at(T + phaseMs + featuredMs, true)?.kind).toBe('so-far');
		// The phase card already on show: the crate still comes next.
		const g = new TvHolds(TV_TIMINGS);
		g.ask(phaseAsk('peak', 'late'));
		expect(g.at(T, true)?.kind).toBe('phase');
		g.ask({ kind: 'so-far' });
		g.ask({ kind: 'featured' });
		expect(g.at(T + phaseMs, true)?.kind).toBe('featured');
		expect(g.at(T + phaseMs + featuredMs, true)?.kind).toBe('so-far');
		// With no phase card, a crate featured by hand waits its turn.
		const k = new TvHolds(TV_TIMINGS);
		k.ask({ kind: 'so-far' });
		k.ask({ kind: 'featured' });
		expect(k.at(T, true)?.kind).toBe('so-far');
		expect(k.at(T + soFarMs, true)?.kind).toBe('featured');
	});

	test('the night closing clears the card on show and every waiting one', () => {
		const h = new TvHolds(TV_TIMINGS);
		h.ask(phaseAsk('peak', 'late'));
		h.ask({ kind: 'so-far' });
		expect(h.at(T, true)?.kind).toBe('phase');
		h.clear();
		expect(h.at(T + 1, true)).toBeNull();
		expect(h.at(T + phaseMs + 1, true)).toBeNull();
		expect(h.endsAt()).toBeNull();
	});

	test('#5351: a card cut short with a turn waiting: its replacement takes the gap, and a drop says so', () => {
		const h = new TvHolds(TV_TIMINGS);
		h.ask(phaseAsk('warmup', 'peak'));
		expect(h.at(T, true, true)?.kind).toBe('phase');
		// The host picks again (or Undoes) inside the card: the way back shows in this gap, from now.
		h.ask(phaseAsk('peak', 'late'));
		expect(h.at(T + 1, true, true)).toMatchObject({ kind: 'phase', to: 'late', endsAt: T + 1 + phaseMs });
		expect(h.cut()).toBe(true);
		expect(h.cut()).toBe(false);
		// The crate on show is unfeatured: nothing replaces it, and the hub hands the gap on.
		const f = new TvHolds(TV_TIMINGS);
		f.ask({ kind: 'featured' });
		expect(f.at(T, true, true)?.kind).toBe('featured');
		f.drop('featured');
		expect(f.at(T + 1, true, true)).toBeNull();
		expect(f.cut()).toBe(true);
		expect(f.due(T + 1)).toBe(false);
	});

	test('#5727: a command that throws takes back the cards it asked for, shown or waiting', () => {
		const state = new AuthoritativeState();
		const h = new TvHolds(TV_TIMINGS, (undo) => state.onRollback(undo));
		h.ask({ kind: 'so-far' });
		expect(h.at(T, true)?.kind).toBe('so-far');
		const thrown = (run: () => void) =>
			expect(() =>
				state.atomically(() => {
					run();
					throw new Error('SQLITE_FULL');
				})
			).toThrow('SQLITE_FULL');
		// A phase switch that threw: no card cut, none waiting, and "Show the night" still on show.
		thrown(() => h.ask(phaseAsk('warmup', 'peak')));
		expect(h.cut()).toBe(false);
		expect(h.at(T + 1, true)?.kind).toBe('so-far');
		expect(h.at(T + soFarMs, true)).toBeNull();
		// A Play that threw: the card it ended still shows, and the next one still waits behind it.
		h.ask({ kind: 'featured' });
		h.ask(phaseAsk('warmup', 'peak'));
		expect(h.at(T + soFarMs, true)?.kind).toBe('phase');
		thrown(() => (h.end(), h.at(T + soFarMs + 1, true)));
		expect(h.at(T + soFarMs + 1, true)?.kind).toBe('phase');
		// Committed, it holds.
		state.atomically(() => h.end());
		expect(h.at(T + soFarMs + 1, true)?.kind).toBe('featured');
	});

	test("the card is the server's scene between songs in a started room", () => {
		const h = new TvHolds(TV_TIMINGS);
		h.ask(phaseAsk('warmup', 'peak'));
		const base = { now: T, here: 3, started: true, boxReady: true, ended: false, audioBlocked: false, testing: false };
		expect(scene({ ...base, stage: null, hold: h.at(T, true) })).toBe('phase');
		expect(scene({ ...base, stage: null, hold: h.at(T + phaseMs, true) })).toBe('lobby');
	});
});
