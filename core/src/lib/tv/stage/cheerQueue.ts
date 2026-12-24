// The cheer lane's queue (T-04 §3, DL-BLD-51, TVS-24): the TV's `cheers` delta carries the newest bursts (oldest
// first, at most 8), whole, each time. This keeps the ones not yet shown, in an 8-slot buffer, and hands the lane one
// chip at a time: the oldest waiting burst, carrying every other one that waited as "+N". Pure; no timers.
import type { ReactionBurst } from '$lib/contract';

/** TVS-24: bursts held for the lane; older ones drop first. */
export const CHEER_BUFFER = 8;

export interface CheerChip {
	/** One per burst: who and when, so the same burst in a later delta is never shown twice. */
	key: string;
	kind: ReactionBurst['kind'];
	/** The emoji an `emoji` cheer sent (#5933); absent for a built-in. */
	emoji?: string;
	singerId: string;
	/** The cheers that waited behind it, merged into this chip (`tv.cheer.more`); 0 for none. */
	more: number;
}

const keyOf = (b: ReactionBurst) => `${b.by.singerId}@${b.at}@${b.kind}${b.emoji ?? ''}`;
const chipOf = (b: ReactionBurst, more: number): CheerChip => ({
	key: keyOf(b),
	kind: b.kind,
	...(b.emoji ? { emoji: b.emoji } : {}),
	singerId: b.by.singerId,
	more
});

/** `history`: the bursts the screen first painted with. They are never floated, so a reload replays none (and no
 *  clock is compared: the TV's may disagree with the server's). */
export function createCheerQueue(history: readonly ReactionBurst[] = []) {
	const seen = new Set<string>(history.map(keyOf));
	let waiting: ReactionBurst[] = [];
	return {
		/** A delta's `recent`: the new bursts join the buffer. */
		offer(recent: readonly ReactionBurst[]): void {
			for (const b of recent) {
				const key = keyOf(b);
				if (seen.has(key)) continue;
				seen.add(key);
				waiting.push(b);
			}
			if (waiting.length > CHEER_BUFFER) waiting = waiting.slice(-CHEER_BUFFER);
			// Bounded (TVS-42): only the keys a later delta can still carry need remembering.
			if (seen.size > CHEER_BUFFER * 4) {
				const keep = new Set(recent.map(keyOf));
				for (const k of seen) if (!keep.has(k)) seen.delete(k);
			}
		},
		/** The next chip, or null with nothing waiting. Takes the whole buffer. */
		next(): CheerChip | null {
			const [first, ...rest] = waiting;
			if (!first) return null;
			waiting = [];
			return chipOf(first, rest.length);
		},
		/** The `dense-cheers` fountain's group: the oldest `n` waiting, one chip each. With `foldRest`, the rest ride
		 *  on the last chip as "+N" and nothing waits; without it, they wait for the next group. */
		take(n: number, foldRest: boolean): CheerChip[] {
			const out = waiting.splice(0, Math.max(0, n));
			const chips = out.map((b) => chipOf(b, 0));
			if (foldRest && chips.length) {
				chips[chips.length - 1]!.more = waiting.length;
				waiting = [];
			}
			return chips;
		},
		/** A new song, or the late phase: nothing waits. */
		clear(): void {
			waiting = [];
		},
		get size(): number {
			return waiting.length;
		}
	};
}
