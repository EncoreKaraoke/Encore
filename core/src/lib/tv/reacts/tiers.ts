// TvReacts tiers 2-4 (NEW-08, ENC-NGTV-006): the room's volume over a rolling window of the server's once-a-second
// aggregate, read as a tier. 2 Flurry from 8 cheers in 3 s; 3 Frenzy from 25 in 5 s; 4 Max hype once tier 3 has held
// 8 s, up to 4 s, then 30 s before it may come again. A tier drops one step after 3 s below its threshold. Pure; the
// caller's clock (cheers.md §4, TV: four tiers).
import type { CheerKind, CheerSender } from '$lib/contract';

export type Tier = 1 | 2 | 3 | 4;

export const FLURRY = { n: 8, ms: 3000 } as const;
export const FRENZY = { n: 25, ms: 5000 } as const;
/** Tier 3 held this long brings tier 4. */
export const MAX_AFTER_MS = 8000;
/** Tier 4 plays up to this long. */
export const MAX_MS = 4000;
/** After tier 4 ends, it may not come again for this long; tiers 2 and 3 have none. */
export const COOL_MS = 30_000;
/** A tier steps down once the volume has been under its threshold this long. */
export const DECAY_MS = 3000;
/** The edge glow fades out over this as tier 3 ends. */
export const GLOW_FADE_MS = 600;

/** The order a tie between kinds is settled in: the built-ins as the phone lists them, then an emoji. */
export const KINDS: readonly CheerKind[] = ['clap', 'love', 'fire', 'star', 'again', 'emoji'];

export interface TierView {
	tier: Tier;
	/** The kind with the most cheers in the last 5 s: the glow's, the tally's and tier 4's colour and form. */
	dominant: CheerKind;
	/** Tiers 2-4: up to 3 kinds for the header's stack, the most cheered in the last 5 s first. */
	stack: CheerKind[];
	/** Tier 2: the cheers since the flurry began, the stack's "+N". */
	more: number;
	/** The song's cheers so far: the tally's "xN" from tier 3. */
	total: number;
	/** When tier 4 began, on the caller's clock: one moment per key. Null outside tier 4. */
	maxAt: number | null;
}

/** Each fan's cheers for the song so far, by person (the aggregate's `senders`). */
export type Fans = Readonly<Record<string, number>>;

/** Keyed as the server keys `senders`, so a kept fan who switches device stays one fan (#6235). */
export const fansOf = (s: readonly CheerSender[] | undefined): Fans | undefined =>
	s && Object.fromEntries(s.map((x) => [x.by.personId ?? x.by.singerId, x.n]));

interface Sample {
	at: number;
	total: number;
	kinds: Partial<Record<CheerKind, number>>;
	fans?: Fans;
}

const sum = (kinds: Partial<Record<CheerKind, number>>) => KINDS.reduce((n, k) => n + (kinds[k] ?? 0), 0);

/** The tiers over a song's aggregates. `history`: what the screen first painted with, the count the windows start from. */
export function createTiers(
	history: { total?: number; kinds?: Partial<Record<CheerKind, number>>; fans?: Fans } = {},
	now = 0
) {
	let samples: Sample[] = [];
	let base: Tier = 1;
	/** When the volume first fell under the current tier's threshold; null while it holds. */
	let below: number | null = null;
	/** When tier 3 began, while it holds. */
	let frenzySince: number | null = null;
	let maxAt: number | null = null;
	let coolUntil = -Infinity;
	let dominant: CheerKind = 'clap';
	/** The total the flurry's "+N" counts from. */
	let flurryFrom = 0;

	function reset(total: number, kinds: Partial<Record<CheerKind, number>>, at: number, fans?: Fans) {
		samples = [{ at, total, kinds, fans }];
		base = 1;
		below = null;
		frenzySince = null;
		maxAt = null;
		coolUntil = -Infinity;
		flurryFrom = total;
	}
	reset(history.total ?? sum(history.kinds ?? {}), history.kinds ?? {}, now, history.fans);

	/** The newest sample at or before `at`, or the oldest kept: the window's start. */
	function sampleAt(at: number): Sample {
		let s = samples[0]!;
		for (const x of samples) {
			if (x.at > at) break;
			s = x;
		}
		return s;
	}
	const newest = () => samples.at(-1)!;
	/** The room's cheers in the last `ms`, for a tier whose threshold is `n`. Tiers measure the room, so one fan counts
	 *  for at most `n - 1`: a combo alone, however long, never raises the tier (AT-TV-14, conductor-ruled on #6205).
	 *  Without per-fan counts, every cheer counts. */
	function within(ms: number, n: number, now: number): number {
		const [from, to] = [sampleAt(now - ms), newest()];
		if (!to.fans) return to.total - from.total;
		let got = 0;
		for (const [who, c] of Object.entries(to.fans)) got += Math.min(n - 1, Math.max(0, c - (from.fans?.[who] ?? 0)));
		return got;
	}

	/** Cheers by kind in the last `ms`. */
	function kindsWithin(ms: number, now: number): Partial<Record<CheerKind, number>> {
		const from = sampleAt(now - ms).kinds;
		const to = newest().kinds;
		const out: Partial<Record<CheerKind, number>> = {};
		for (const k of KINDS) {
			const n = (to[k] ?? 0) - (from[k] ?? 0);
			if (n > 0) out[k] = n;
		}
		return out;
	}

	function ranked(now: number): CheerKind[] {
		const k = kindsWithin(FRENZY.ms, now);
		return KINDS.filter((x) => (k[x] ?? 0) > 0).sort((a, b) => (k[b] ?? 0) - (k[a] ?? 0));
	}

	/** The tier the volume asks for now, before any decay. */
	function wanted(now: number): 1 | 2 | 3 {
		if (within(FRENZY.ms, FRENZY.n, now) >= FRENZY.n) return 3;
		if (within(FLURRY.ms, FLURRY.n, now) >= FLURRY.n) return 2;
		return 1;
	}

	function step(now: number): void {
		const want = wanted(now);
		if (want >= base) {
			if (want > base) {
				if (base < 2) flurryFrom = sampleAt(now - FLURRY.ms).total;
				base = want;
			}
			below = null;
		} else if (below === null) below = now;
		else if (now - below >= DECAY_MS) {
			base = (base - 1) as Tier;
			// One step at a time: the next starts its own 3 s.
			below = want < base ? now : null;
		}
		frenzySince = base >= 3 ? (frenzySince ?? now) : null;
		if (maxAt !== null && (now - maxAt >= MAX_MS || base < 3)) {
			coolUntil = now + COOL_MS;
			maxAt = null;
		}
		if (maxAt === null && frenzySince !== null && now - frenzySince >= MAX_AFTER_MS && now >= coolUntil) {
			maxAt = now;
		}
		const top = ranked(now)[0];
		if (top) dominant = top;
	}

	function view(now: number): TierView {
		const tier: Tier = maxAt !== null ? 4 : base;
		return {
			tier,
			dominant,
			stack: tier >= 2 ? ranked(now).slice(0, 3) : [],
			more: tier === 2 ? Math.max(0, newest().total - flurryFrom) : 0,
			total: newest().total,
			maxAt
		};
	}

	return {
		/** A delta's aggregate at `now`: the song's total, its counts by kind and by fan. */
		offer(
			total: number | undefined,
			kinds: Partial<Record<CheerKind, number>> | undefined,
			now: number,
			fans?: Fans
		): TierView {
			const k = kinds ?? {};
			const t = total ?? sum(k);
			// A count that went down (Delete me) starts the windows again from it.
			if (t < newest().total) reset(t, k, now, fans);
			else {
				samples.push({ at: now, total: t, kinds: k, fans });
				// Keep one sample older than the longest window: the window's start.
				while (samples.length > 2 && samples[1]!.at <= now - FRENZY.ms) samples.shift();
			}
			step(now);
			return view(now);
		},
		/** The tiers at `now`, the clock moved on with no new count. */
		at(now: number): TierView {
			step(now);
			return view(now);
		},
		/** When the tiers next change on their own, in ms from `now`, or null while nothing can. */
		nextIn(now: number): number | null {
			if (base === 1 && maxAt === null && newest().total === sampleAt(now - FRENZY.ms).total) return null;
			// A 250 ms check is cheap and well inside every edge (decay, the windows emptying, tier 4's start); tier 4's
			// end is met on time, so the moment never runs past 4 s.
			if (maxAt !== null) return Math.max(0, Math.min(250, maxAt + MAX_MS - now));
			return 250;
		},
		/** A new song: the windows start again from its count. */
		clear(total = 0, kinds: Partial<Record<CheerKind, number>> = {}, now = 0, fans?: Fans): void {
			reset(total, kinds, now, fans);
			dominant = 'clap';
		}
	};
}
