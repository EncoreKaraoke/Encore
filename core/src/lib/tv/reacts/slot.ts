// TvReacts tier 1 (NEW-08, AT-TV-13): the header's middle slot names the newest cheer. It rises in and holds lit for
// 2 s, then settles to "<newest> +N", N being the other cheers since the slot last emptied. A combo (AT-TV-14): one
// sender's cheers under 1.5 s apart grow one entry, "Jo x12", lit from x10, and never become 12 entries. Pure; the
// caller's clock.
import type { CheerSender, ReactionBurst } from '$lib/contract';

export const HOLD_MS = 2000;
/** shortcut: the slot empties this long after the last cheer, a default until tiers 2-4 bring the decay. */
export const QUIET_MS = 6000;
/** cheers.md, combo: one sender's cheers under this far apart are one combo; it ends this long after the last. */
export const COMBO_MS = 1500;
/** A combo is lit from this count. */
export const COMBO_LIT = 10;

export interface Slot {
	/** The newest entry: a new key rises in. A combo keeps its key as it grows, so its box never moves. */
	key: string;
	kind: ReactionBurst['kind'];
	/** The emoji an `emoji` cheer sent (#5933); absent for a built-in. */
	emoji?: string;
	singerId: string;
	/** The other cheers since the slot came up ("+N"); 0 for none. */
	more: number;
	/** The newest sender's combo ("xN"), 2 and up; 0 for none. */
	combo: number;
	lit: boolean;
	/** When the newest arrived, on the caller's clock. */
	at: number;
}

const keyOf = (b: ReactionBurst) => `${b.by.singerId}@${b.at}@${b.kind}${b.emoji ?? ''}`;
/** What the slot shows of a burst: its kind, and the emoji when it sent one. */
const face = (b: ReactionBurst) => (b.emoji ? { kind: b.kind, emoji: b.emoji } : { kind: b.kind });

interface Run {
	/** Their cheers for the song as last counted. */
	n: number;
	/** Their newest cheer, on the server's clock. */
	at: number;
	/** Their cheers in the current run, each under COMBO_MS after the one before. */
	run: number;
}

/** The slot's state over the TV's `recent` bursts and `senders` counts. `history`: what the screen first painted
 *  with, never shown. */
export function createSlot(history: readonly ReactionBurst[] = [], historySenders: readonly CheerSender[] = []) {
	// Bounded: only the keys a later delta can still carry (it holds at most 8) are kept.
	let seen = new Set(history.map(keyOf));
	let runs = new Map<string, Run>();
	let slot: Slot | null = null;

	/** Each sender's run as of `senders`: the server's counts, one a second, so a run is measured on their `at`. */
	function count(senders: readonly CheerSender[]): void {
		for (const s of senders) {
			const id = s.by.singerId;
			const prev = runs.get(id);
			const at = Date.parse(s.at);
			const grew = s.n - (prev?.n ?? 0);
			if (grew <= 0) {
				// Their count went down (Delete me): start again from it.
				if (grew < 0) runs.set(id, { n: s.n, at, run: 0 });
				continue;
			}
			const run = prev && at - prev.at < COMBO_MS ? prev.run + grew : grew;
			runs.set(id, { n: s.n, at, run });
		}
	}
	count(historySenders);

	return {
		/** A delta's `recent` and `senders` at `now`: new bursts light the slot with the newest. */
		offer(recent: readonly ReactionBurst[], senders: readonly CheerSender[], now: number): Slot | null {
			const fresh = recent.filter((b) => !seen.has(keyOf(b)));
			seen = new Set(recent.map(keyOf));
			count(senders);
			const newest = fresh.at(-1);
			if (!newest) return slot;
			const id = newest.by.singerId;
			const run = runs.get(id)?.run ?? 0;
			const combo = run >= 2 ? run : 0;
			// A combo's own cheers are its "xN": only the others' add to "+N".
			const others = combo ? fresh.filter((b) => b.by.singerId !== id).length : fresh.length - 1;
			if (slot && combo && slot.singerId === id) {
				// The same sender's combo grows in place.
				const { key } = slot;
				slot = {
					key,
					...face(newest),
					singerId: id,
					more: slot.more + others,
					combo,
					lit: combo >= COMBO_LIT,
					at: now
				};
				return slot;
			}
			const more = (slot ? slot.more + 1 : 0) + others;
			const lit = combo ? combo >= COMBO_LIT : true;
			slot = { key: keyOf(newest), ...face(newest), singerId: id, more, combo, lit, at: now };
			return slot;
		},
		/** The slot at `now`: a cheer settled once held 2 s, a combo unlit once it ends, empty once quiet. */
		at(now: number): Slot | null {
			if (!slot) return null;
			if (now - slot.at >= QUIET_MS) slot = null;
			else if (slot.lit && now - slot.at >= litFor(slot)) slot = { ...slot, lit: false };
			return slot;
		},
		/** When the slot next changes on its own, in ms from `now`, or null. */
		nextIn(now: number): number | null {
			if (!slot) return null;
			return Math.max(0, slot.at + (slot.lit ? litFor(slot) : QUIET_MS) - now);
		},
		/** A new song: the slot and every run empty. */
		clear(): void {
			slot = null;
			runs = new Map();
		}
	};
}

/** A cheer holds lit 2 s; a lit combo until it ends. */
const litFor = (s: Slot) => (s.combo ? COMBO_MS : HOLD_MS);
