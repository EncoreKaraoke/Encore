// D-48 `hype-meter` (SHARED §13.1, DL-BLD-51): how full the room's cheering is. Each new cheer burst adds to the
// level, which falls back to empty over about 4 s of quiet; a full meter fires the one-shot flare, at most once per
// 20 s. Pure; the meter reads it a few times a second. Times are ms on one clock (`performance.now()`).
import type { ReactionBurst } from '$lib/contract';

/** Cheers that fill the meter at once: a burst of 12 inside the decay (T-04 §6 calls ≥ 8 in a second a burst). */
export const HYPE_FULL = 12;
/** Full to empty with no new cheer. */
export const HYPE_DECAY_MS = 4_000;
/** "The room loves this!" runs this long, and not again for the cooldown after it fired. */
export const FLARE_MS = 1_500;
export const FLARE_COOLDOWN_MS = 20_000;

const keyOf = (b: ReactionBurst) => `${b.by.singerId}@${b.at}@${b.kind}`;

/** `history`: the bursts the screen painted with, never counted (a reload adds nothing). */
export function createHype(history: readonly ReactionBurst[] = []) {
	let seen = new Set(history.map(keyOf));
	let level = 0;
	let at = 0;
	let flaredAt = -Infinity;
	// Full is reached the moment a delta lands, and the meter is read a few times a second after it has begun to
	// fall, so "full" means "reached full since the last look".
	let peaked = false;
	const now = (t: number) => {
		level = Math.max(0, level - (t - at) / HYPE_DECAY_MS);
		at = t;
		return level;
	};
	return {
		/** A delta's `recent` at `t`: each burst not counted before adds 1/HYPE_FULL, the meter capped at full. */
		offer(recent: readonly ReactionBurst[], t: number): void {
			now(t);
			for (const b of recent) {
				const k = keyOf(b);
				if (seen.has(k)) continue;
				seen.add(k);
				level = Math.min(1, level + 1 / HYPE_FULL);
			}
			if (level >= 1) peaked = true;
			// Bounded (TVS-42): only keys a later delta can still carry need remembering.
			if (seen.size > 64) seen = new Set(recent.map(keyOf));
		},
		/** The level at `t`, 0..1. */
		level(t: number): number {
			return now(t);
		},
		/** True once when the meter has been full since the last call and the last flare is a cooldown ago. */
		flare(t: number): boolean {
			now(t);
			const full = peaked;
			peaked = false;
			if (!full || t - flaredAt < FLARE_COOLDOWN_MS) return false;
			flaredAt = t;
			return true;
		}
	};
}
