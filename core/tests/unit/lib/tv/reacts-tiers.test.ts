import { describe, expect, test } from 'bun:test';
import type { CheerKind } from '$lib/contract';
import { COOL_MS, createTiers, DECAY_MS, fansOf, FLURRY, FRENZY, MAX_AFTER_MS, MAX_MS } from '$lib/tv/reacts/tiers';
import { batchOf, CAP, createParticles, FLAMES_A_SIDE, LIFE_MS, shares } from '$lib/tv/reacts/particles';

type Kinds = Partial<Record<CheerKind, number>>;

/** The server's once-a-second count, `perSec` more `kind` cheers each second from `from` (ms) for `secs`. */
function storm(t: ReturnType<typeof createTiers>, kinds: Kinds, from: number, secs: number, perSec: Kinds) {
	let view = t.at(from);
	for (let i = 1; i <= secs; i++) {
		for (const [k, n] of Object.entries(perSec)) kinds[k as CheerKind] = (kinds[k as CheerKind] ?? 0) + n!;
		const total = Object.values(kinds).reduce((a, b) => a + (b ?? 0), 0);
		view = t.offer(total, { ...kinds }, from + i * 1000);
	}
	return view;
}

describe('TvReacts tiers 2-4 (ENC-NGTV-006)', () => {
	test('tier 2 from 8 in 3 s; 7 stays tier 1', () => {
		const t = createTiers();
		expect(t.offer(7, { clap: 7 }, 1000).tier).toBe(1);
		const v = t.offer(FLURRY.n, { clap: 8 }, 2000);
		expect(v).toMatchObject({ tier: 2, stack: ['clap'], more: 8 });
	});

	test('tier 3 from 25 in 5 s, with the dominant kind and the song total for the tally', () => {
		const t = createTiers({ total: 40, kinds: { clap: 40 } });
		const v = storm(t, { clap: 40 }, 0, 5, { fire: 4, love: 1 });
		expect(v.tier).toBe(3);
		expect(v.dominant).toBe('fire');
		expect(v.stack).toEqual(['fire', 'love']);
		expect(v.total).toBe(65);
		expect(FRENZY.n).toBe(25);
	});

	test('the history the screen painted with is never counted', () => {
		const t = createTiers({ total: 300, kinds: { star: 300 } });
		expect(t.offer(300, { star: 300 }, 1000).tier).toBe(1);
	});

	test('decay: one tier down after 3 s below its threshold, then the next', () => {
		const t = createTiers();
		const kinds: Kinds = {};
		expect(storm(t, kinds, 0, 5, { clap: 6 }).tier).toBe(3);
		// Quiet from 5 s: 5 s windows empty by 10 s, but the tier holds 3 s under each threshold.
		expect(t.at(6000).tier).toBe(3);
		const lastSix = 6000; // the 5 s window still holds 25+ until here
		expect(t.at(lastSix + 1000).tier).toBe(3);
		let n = 7000;
		while (t.at(n).tier === 3) n += 250;
		const down = n;
		expect(t.at(down).tier).toBe(2);
		while (t.at(n).tier === 2) n += 250;
		expect(n - down).toBeGreaterThanOrEqual(DECAY_MS);
		expect(t.at(n).tier).toBe(1);
		expect(t.nextIn(n + 6000)).toBeNull();
	});

	test('tier 4 after tier 3 held 8 s, up to 4 s, then 30 s cool-down', () => {
		const t = createTiers();
		const kinds: Kinds = {};
		let v = storm(t, kinds, 0, 5, { star: 6 });
		expect(v.tier).toBe(3);
		const frenzyAt = 5000;
		v = storm(t, kinds, 5000, 7, { star: 6 });
		expect(v.tier).toBe(3); // 12 s: held 7 s
		v = storm(t, kinds, 12_000, 1, { star: 6 });
		expect(v.tier).toBe(4);
		expect(v.maxAt).toBe(frenzyAt + MAX_AFTER_MS);
		expect(v.dominant).toBe('star');
		const maxAt = v.maxAt!;
		v = storm(t, kinds, 13_000, 3, { star: 6 });
		expect(v.tier).toBe(4);
		v = storm(t, kinds, 16_000, 1, { star: 6 });
		expect(v.tier).toBe(3); // 4 s up
		// Still in a storm, it may not come again for 30 s.
		v = storm(t, kinds, 17_000, 28, { star: 6 });
		expect([v.tier, v.maxAt]).toEqual([3, null]);
		v = storm(t, kinds, 45_000, 2, { star: 6 });
		expect(v.tier).toBe(4);
		expect(v.maxAt! - (maxAt + MAX_MS)).toBeGreaterThanOrEqual(COOL_MS);
	});

	test('tier 4 ends early once tier 3 decays', () => {
		const t = createTiers();
		const kinds: Kinds = {};
		const v = storm(t, kinds, 0, 13, { fire: 6 });
		expect(v.tier).toBe(4);
		let n = 13_000;
		while (t.at(n).tier === 4) n += 250;
		expect(n - 13_000).toBeLessThanOrEqual(MAX_MS);
	});

	test("tier 4's end is checked on time", () => {
		const t = createTiers();
		const v = storm(t, {}, 0, 13, { fire: 6 });
		expect(v.tier).toBe(4);
		expect(t.nextIn(v.maxAt! + MAX_MS - 40)).toBe(40);
	});

	test('a count that went down (Delete me) starts again from it', () => {
		const t = createTiers();
		storm(t, {}, 0, 2, { clap: 6 });
		expect(t.offer(3, { clap: 3 }, 3000).tier).toBe(1);
	});

	test("one fan's combo never raises the tier; two fans do (AT-TV-14, conductor-ruled)", () => {
		// Jo's 12 taps 400 ms apart, counted once a second: 8 in a 3 s window, at the line on their own.
		const solo = createTiers();
		for (let s = 1; s <= 5; s++) {
			const jo = Math.min(12, Math.round((s * 1000) / 400));
			expect(solo.offer(jo, { clap: jo }, s * 1000, { jo }).tier, `at ${s} s`).toBe(1);
		}
		// One fan holding (8 a second) is still the room's 7, under 8, and never 25.
		const hold = createTiers();
		for (let s = 1; s <= 6; s++) expect(hold.offer(s * 8, { clap: s * 8 }, s * 1000, { jo: s * 8 }).tier).toBe(1);
		// A second fan's 1 makes it the room's 8.
		const two = createTiers();
		two.offer(4, { clap: 4 }, 1000, { jo: 4 });
		expect(two.offer(9, { clap: 9 }, 2000, { jo: 8, mo: 1 }).tier).toBe(2);
		// Without per-fan counts every cheer counts, as before.
		expect(createTiers().offer(8, { clap: 8 }, 1000).tier).toBe(2);
	});

	test('a kept fan who switches device stays one fan (#6235)', () => {
		const jo = (singerId: string, n: number) => ({ by: { singerId, personId: 'p-jo' }, firstName: 'Jo', n, at: '' });
		const mo = { by: { singerId: 's-mo' }, firstName: 'Mo', n: 1, at: '' };
		expect(fansOf([jo('s-phone', 30), mo])).toEqual({ 'p-jo': 30, 's-mo': 1 });
		// Jo's 30 came on the phone; one more from the tablet and Mo's 1 are the room's 2, not 30 new.
		const t = createTiers({ total: 30, kinds: { clap: 30 }, fans: fansOf([jo('s-phone', 30)]) });
		expect(t.offer(32, { clap: 32 }, 1000, fansOf([jo('s-tablet', 31), mo])).tier).toBe(1);
	});

	test('clear: a new song starts at tier 1', () => {
		const t = createTiers();
		storm(t, {}, 0, 5, { clap: 6 });
		t.clear(0, {}, 6000);
		expect(t.at(6000)).toMatchObject({ tier: 1, total: 0, maxAt: null });
	});
});

describe('TvReacts particles (AT-TV-15, AT-TV-19)', () => {
	const dice =
		(seed = 1) =>
		() => {
			seed = (seed * 16807) % 2147483647;
			return seed / 2147483647;
		};

	test('batches stand for many cheers, never more than half the cap', () => {
		expect(batchOf(1, 10)).toBe(0);
		expect([batchOf(2, 3), batchOf(2, 9), batchOf(2, 400)]).toEqual([6, 9, 12]);
		expect(batchOf(4, 400)).toBe(24);
	});

	test('shares follow the kinds', () => {
		expect(shares(6, { fire: 4, clap: 2 }).sort()).toEqual(['clap', 'clap', 'fire', 'fire', 'fire', 'fire']);
		expect(shares(3, {})).toEqual([]);
	});

	test('tiers 2-3 use the side and bottom margins only', () => {
		const p = createParticles(dice());
		const out = p.spawn(3, { clap: 50 }, 0);
		expect(new Set(out.map((x) => x.edge)).has('t')).toBe(false);
		expect(out.every((x) => x.d >= 0 && x.d <= 720 && x.pos > 0 && x.pos < 1)).toBe(true);
	});

	test('the cap holds over a 60 s storm, the newest replacing the oldest', () => {
		const p = createParticles(dice(7));
		let most = 0;
		for (let s = 0; s < 60; s++) {
			p.prune(s * 1000);
			const live = p.spawn(4, { star: 40, clap: 20 }, s * 1000, { dominant: 'star' });
			most = Math.max(most, live.length);
			expect(live.length).toBeLessThanOrEqual(CAP[4]);
		}
		expect(most).toBe(CAP[4]);
	});

	test('tier 4 on fire: flames up both sides, once per moment', () => {
		const p = createParticles(dice());
		const a = p.spawn(4, { fire: 30 }, 0, { dominant: 'fire', maxAt: 0 });
		expect(a.length).toBe(FLAMES_A_SIDE * 2);
		expect(a.every((x) => x.form === 'flame' && (x.edge === 'l' || x.edge === 'r'))).toBe(true);
		expect(p.spawn(4, { fire: 30 }, 1000, { dominant: 'fire', maxAt: 0 }).length).toBe(FLAMES_A_SIDE * 2);
	});

	test('tier 4 on star: confetti in every kind colour, on all four edges', () => {
		const p = createParticles(dice(3));
		const a = p.spawn(4, { star: 30, love: 10 }, 0, { dominant: 'star', maxAt: 0 });
		expect(a.every((x) => x.form === 'bit')).toBe(true);
		expect(new Set(a.map((x) => x.kind))).toEqual(new Set(['star', 'love']));
	});

	test('particles end after their life', () => {
		const p = createParticles(dice());
		p.spawn(2, { clap: 8 }, 0);
		expect(p.nextIn(0)).toBeGreaterThanOrEqual(LIFE_MS);
		expect(p.prune(720 + LIFE_MS).length).toBe(0);
		expect(p.nextIn(0)).toBeNull();
	});
});
