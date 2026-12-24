import { describe, expect, test } from 'bun:test';
import type { CheerSender, ReactionBurst } from '$lib/contract';
import { COMBO_LIT, COMBO_MS, createSlot, HOLD_MS, QUIET_MS } from '$lib/tv/reacts/slot';

const burst = (singerId: string, at: string, kind: ReactionBurst['kind'] = 'fire'): ReactionBurst => ({
	kind,
	by: { singerId } as ReactionBurst['by'],
	at
});
const T0 = Date.parse('2026-12-23T20:00:00.000Z');
const iso = (ms: number) => new Date(T0 + ms).toISOString();
const sender = (singerId: string, n: number, atMs: number): CheerSender => ({
	by: { singerId } as CheerSender['by'],
	firstName: singerId,
	n,
	at: iso(atMs)
});

describe('TvReacts tier 1 slot (AT-TV-13)', () => {
	test('one cheer rises lit, holds 2 s, settles, then empties when quiet', () => {
		const s = createSlot();
		const jo = burst('jo', 't1');
		expect(s.offer([jo], [], 0)).toMatchObject({ singerId: 'jo', kind: 'fire', more: 0, combo: 0, lit: true });
		expect(s.at(HOLD_MS - 1)?.lit).toBe(true);
		expect(s.at(HOLD_MS)).toMatchObject({ singerId: 'jo', more: 0, lit: false });
		expect(s.nextIn(HOLD_MS)).toBe(QUIET_MS - HOLD_MS);
		expect(s.at(QUIET_MS)).toBeNull();
	});

	test('#5933: an emoji cheer shows its emoji; a built-in after it shows none', () => {
		const s = createSlot();
		const tada: ReactionBurst = { ...burst('jo', iso(0), 'emoji'), emoji: '🎉' };
		expect(s.offer([tada], [], 0)).toMatchObject({ kind: 'emoji', emoji: '🎉', lit: true });
		// Two emoji at the same instant are two cheers, not one seen twice.
		const fire: ReactionBurst = { ...tada, emoji: '🔥' };
		expect(s.offer([tada, fire], [], 10)).toMatchObject({ emoji: '🔥', more: 1 });
		expect(s.offer([tada, fire, burst('sam', iso(20), 'clap')], [], 20)).not.toHaveProperty('emoji');
	});

	test('the newest names the slot and the others count as "+N"', () => {
		const s = createSlot();
		s.offer([burst('ana', 't1')], [], 0);
		const slot = s.offer([burst('ana', 't1'), burst('sam', 't2'), burst('mo', 't3'), burst('jo', 't4')], [], 500);
		expect(slot).toMatchObject({ singerId: 'jo', more: 3, lit: true, at: 500 });
		const next = s.offer([burst('mo', 't3'), burst('jo', 't4'), burst('li', 't5')], [], 900);
		expect(next).toMatchObject({ singerId: 'li', more: 4 });
	});

	test('a delta that repeats shown bursts changes nothing, and history is never shown', () => {
		const first = burst('jo', 't1');
		const s = createSlot([first]);
		expect(s.offer([first], [], 0)).toBeNull();
		s.offer([first, burst('sam', 't2')], [], 10);
		expect(s.offer([first, burst('sam', 't2')], [], 20)).toMatchObject({ singerId: 'sam', more: 0, at: 10 });
	});

	test('a new song empties the slot', () => {
		const s = createSlot();
		s.offer([burst('jo', 't1')], [], 0);
		s.clear();
		expect(s.at(1)).toBeNull();
		expect(s.nextIn(1)).toBeNull();
	});
});

describe('TvReacts combos (AT-TV-14)', () => {
	/** Jo taps every `gapMs`, `taps` times, each tap its own once-a-second delta (gaps over 1 s). */
	function taps(gapMs: number, count: number) {
		const s = createSlot();
		const seen: ReturnType<typeof s.offer>[] = [];
		const recent: ReactionBurst[] = [];
		for (let i = 0; i < count; i++) {
			recent.push(burst('jo', iso(i * gapMs), 'clap'));
			seen.push(s.offer(recent.slice(-8), [sender('jo', i + 1, i * gapMs)], i * gapMs));
		}
		return { s, seen };
	}

	test('12 taps under 1.5 s apart: one entry, "Jo x12", lit from x10, its key never changes', () => {
		const { seen } = taps(1_200, 12);
		const last = seen.at(-1)!;
		expect(last).toMatchObject({ singerId: 'jo', combo: 12, more: 0, lit: true });
		// One entry: every step keeps the first cheer's key, so nothing rises again and nothing is added.
		expect(new Set(seen.map((x) => x!.key)).size).toBe(1);
		expect(seen.map((x) => x!.combo)).toEqual([0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
		expect(seen.map((x) => x!.lit)).toEqual([true, ...Array(8).fill(false), true, true, true]);
		expect(COMBO_LIT).toBe(10);
	});

	test('a held stream, 8 a second batched into one delta a second, is one combo too', () => {
		const s = createSlot();
		const recent: ReactionBurst[] = [];
		let slot = null;
		for (let sec = 0; sec < 3; sec++) {
			for (let k = 0; k < 4; k++) recent.push(burst('jo', iso(sec * 1000 + k * 250), 'clap'));
			slot = s.offer(recent.slice(-8), [sender('jo', (sec + 1) * 8, sec * 1000 + 875)], sec * 1000 + 900);
		}
		expect(slot).toMatchObject({ combo: 24, lit: true, more: 0 });
	});

	test('taps 1.5 s apart or more are no combo: each is a new tier 1 entry', () => {
		const { seen } = taps(COMBO_MS, 4);
		expect(seen.map((x) => x!.combo)).toEqual([0, 0, 0, 0]);
		expect(new Set(seen.map((x) => x!.key)).size).toBe(4);
		expect(seen.at(-1)!.more).toBe(3);
	});

	test('a lit combo goes unlit 1.5 s after its last cheer, and the slot empties when quiet', () => {
		const { s } = taps(500, 10);
		const end = 9 * 500;
		expect(s.at(end + COMBO_MS - 1)?.lit).toBe(true);
		expect(s.nextIn(end)).toBe(COMBO_MS);
		expect(s.at(end + COMBO_MS)).toMatchObject({ combo: 10, lit: false });
		expect(s.at(end + QUIET_MS)).toBeNull();
	});

	test("another sender's cheers mid-combo count as +N, and the combo keeps its entry", () => {
		const s = createSlot();
		const recent = [burst('jo', iso(0), 'clap')];
		s.offer(recent, [sender('jo', 1, 0)], 0);
		recent.push(burst('sam', iso(400), 'love'), burst('jo', iso(800), 'clap'));
		const slot = s.offer(recent, [sender('jo', 2, 800), sender('sam', 1, 400)], 900);
		expect(slot).toMatchObject({ singerId: 'jo', combo: 2, more: 1 });
		// Sam's next cheer is the newest: it takes the slot, rising in as a new entry.
		recent.push(burst('sam', iso(1200), 'love'));
		const next = s.offer(recent, [sender('jo', 2, 800), sender('sam', 2, 1200)], 1300);
		expect(next!.singerId).toBe('sam');
		expect(next!.key).not.toBe(slot!.key);
	});

	test('a count that drops (Delete me) starts again, and a new song forgets every run', () => {
		const s = createSlot();
		s.offer([burst('jo', iso(0))], [sender('jo', 5, 0)], 0);
		s.offer([burst('jo', iso(0)), burst('jo', iso(500))], [sender('jo', 1, 500)], 600);
		const after = s.offer([burst('jo', iso(500)), burst('jo', iso(900))], [sender('jo', 2, 900)], 1000);
		expect(after!.combo).toBe(0);
		s.clear();
		expect(s.offer([burst('jo', iso(1200))], [sender('jo', 1, 1200)], 1300)).toMatchObject({ combo: 0, lit: true });
	});
});
