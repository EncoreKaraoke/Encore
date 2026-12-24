// TvReacts margin particles (NEW-08, tiers 2-4, AT-TV-15/17/19): icons in the safe margins only, outside the frame,
// in each kind's colour. At most 24 / 36 / 48 on screen at tiers 2 / 3 / 4; a new one replaces the oldest, and one
// stands for many cheers when the count runs ahead. One finite animation each. Pure; the caller's clock and dice.
import type { CheerKind } from '$lib/contract';
import { KINDS, MAX_MS, type Tier } from './tiers';

export const CAP: Record<Tier, number> = { 1: 0, 2: 24, 3: 36, 4: 48 };
/** cheers.md: 1800 ms a particle, started 0-720 ms after its batch. */
export const LIFE_MS = 1800;
/** The delays a batch staggers over, 0-720 ms, as the prototype draws them. */
const DELAYS = [0, 90, 270, 450, 540, 720];
/** Tier 4's flames: this many a side, for the whole moment. */
export const FLAMES_A_SIDE = 6;

/** Which margin: left, right, bottom, or top (tier 4's full edge only). */
export type Edge = 'l' | 'r' | 'b' | 't';
/** How it is drawn: the kind's icon, a confetti bit (Star), a flame (On fire) or a spin (Again!). */
export type Form = 'icon' | 'bit' | 'flame' | 'spin';

export interface Particle {
	id: number;
	kind: CheerKind;
	/** An emoji cheer's glyph. */
	emoji?: string;
	edge: Edge;
	/** Where along its margin, 0-1: down a side, across the bottom or top. */
	pos: number;
	/** Its start after the batch, ms. */
	d: number;
	rot: number;
	form: Form;
	/** Its tier: the size. */
	tier: Tier;
	/** Its batch's time, on the caller's clock. */
	at: number;
	/** How long it shows from its start. */
	life: number;
}

/** Tier 4's form for each kind (cheers.md: flames, confetti, hearts, hands, a lime spin, the emoji itself). */
export const FORM: Record<CheerKind, Form> = {
	fire: 'flame',
	star: 'bit',
	love: 'icon',
	clap: 'icon',
	again: 'spin',
	emoji: 'icon'
};

/** Cheers per batch: one particle may stand for many, and a batch is at most half the cap, so about two batches
 *  (one a second, 2.5 s each) fill it. */
export function batchOf(tier: Tier, fresh: number): number {
	const cap = CAP[tier];
	if (!cap) return 0;
	return Math.min(cap / 2, Math.max(cap / 4, fresh));
}

/** Each kind's share of `n` particles, by its fresh cheers; the largest remainders take the rest. */
export function shares(n: number, fresh: Partial<Record<CheerKind, number>>): CheerKind[] {
	const kinds = KINDS.filter((k) => (fresh[k] ?? 0) > 0);
	const all = kinds.reduce((s, k) => s + fresh[k]!, 0);
	if (!all || n <= 0) return [];
	const exact = kinds.map((k) => ({ k, x: (fresh[k]! / all) * n }));
	const out = exact.flatMap(({ k, x }) => Array<CheerKind>(Math.floor(x)).fill(k));
	const rest = [...exact].sort((a, b) => (b.x % 1) - (a.x % 1));
	for (let i = 0; out.length < n; i++) out.push(rest[i % rest.length]!.k);
	return out;
}

export function createParticles(rand: () => number = Math.random) {
	let live: Particle[] = [];
	let next = 1;
	/** The tier 4 moment the flames are for. */
	let flamesFor: number | null = null;

	const pick = <T>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length) % xs.length]!;
	const along = () => 0.04 + rand() * 0.92;
	const rot = () => Math.round(rand() * 60 - 30);

	function add(p: Omit<Particle, 'id'>, cap: number): void {
		live.push({ ...p, id: next++ });
		// The cap: a new particle replaces the oldest.
		while (live.length > cap) live.shift();
	}

	return {
		/** A batch for `fresh` cheers by kind at `tier`. Tier 4 draws `dominant`'s form; `maxAt` keys its flames. */
		spawn(
			tier: Tier,
			fresh: Partial<Record<CheerKind, number>>,
			now: number,
			opts: { dominant?: CheerKind; maxAt?: number | null; emoji?: string } = {}
		): Particle[] {
			const cap = CAP[tier];
			if (!cap) return live;
			const total = KINDS.reduce((s, k) => s + (fresh[k] ?? 0), 0);
			const dominant = opts.dominant ?? 'clap';
			const max = tier === 4;
			if (max && FORM[dominant] === 'flame') {
				// The flames stand up the side margins once for the moment, flickering till it ends.
				if (opts.maxAt != null && flamesFor !== opts.maxAt) {
					flamesFor = opts.maxAt;
					for (const edge of ['l', 'r'] as const)
						for (let i = 0; i < FLAMES_A_SIDE; i++)
							add(
								{
									kind: 'fire',
									edge,
									pos: 0.2 + ((i + rand() * 0.6) / FLAMES_A_SIDE) * 0.72,
									d: pick(DELAYS),
									rot: Math.round(rand() * 16) + 8,
									form: 'flame',
									tier,
									at: now,
									life: MAX_MS
								},
								cap
							);
				}
				return live;
			}
			if (!total) return live;
			const kinds = shares(batchOf(tier, total), fresh);
			for (const k of kinds) {
				// Tier 4 is the dominant kind's form; Star's confetti keeps every kind's colour, the others are its own.
				const form: Form = max ? FORM[dominant] : 'icon';
				const kind = max && form !== 'bit' ? dominant : k;
				const edges: readonly Edge[] = max ? ['l', 'r', 'b', 't'] : ['l', 'r', 'b'];
				add(
					{
						kind,
						...(kind === 'emoji' && opts.emoji ? { emoji: opts.emoji } : {}),
						edge: pick(edges),
						pos: along(),
						d: pick(DELAYS),
						rot: rot(),
						form,
						tier,
						at: now,
						life: LIFE_MS
					},
					cap
				);
			}
			return live;
		},
		/** The particles still showing at `now`. */
		prune(now: number): Particle[] {
			const kept = live.filter((p) => p.at + p.d + p.life > now);
			if (kept.length !== live.length) live = kept;
			return live;
		},
		/** When the next one ends, in ms from `now`, or null with none. */
		nextIn(now: number): number | null {
			if (!live.length) return null;
			return Math.max(0, Math.min(...live.map((p) => p.at + p.d + p.life)) - now);
		},
		/** A new song, or reduced motion: none. */
		clear(): void {
			live = [];
			flamesFor = null;
		}
	};
}
