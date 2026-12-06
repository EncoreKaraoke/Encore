// Live updates land in batches at most every `flushMs` (motion.coalesce, 250 ms: at most 4 UI updates a second);
// playback and the you're-up / removed / ended moments never wait (01 §4.4, AR-16, AR-17). The TV's `tv.now` is its
// playback (SHARED TVS-21).
import type { Delta } from './types';

const IMMEDIATE: ReadonlySet<Delta['type']> = new Set([
	'playback',
	'tv.now',
	'turn.you-up',
	'room.removed-you',
	'room.ended'
]);

/** Keys whose merged delta keeps the first one's place in the batch: `tv.patch` goes first, so the people a later
 *  `tv.line` names are there (D-21). */
const KEEPS_PLACE: ReadonlySet<Delta['type']> = new Set(['tv.patch']);

/** The most reaction floats one batch carries (03 D-06: `recent` is oldest first, at most 8 bursts). */
export const MAX_FLOATS = 8;

/** Deltas about the same thing share a key, so the later one replaces the earlier within a batch. */
function keyOf(d: Delta): string {
	switch (d.type) {
		case 'turn.upsert':
			return `turn:${d.turn.id}`;
		case 'turn.remove':
			return `turn:${d.id}`;
		case 'person.upsert':
			return `person:${d.person.singerId}`;
		case 'person.remove':
			return `person:${d.id}`;
		case 'song.upsert':
			return `song:${d.song.id}`;
		default:
			return d.type;
	}
}

function merge(prev: Delta | undefined, d: Delta): Delta {
	if (prev?.type === 'room.patch' && d.type === 'room.patch') return { ...d, patch: { ...prev.patch, ...d.patch } };
	if (prev?.type === 'me.patch' && d.type === 'me.patch') return { ...d, patch: { ...prev.patch, ...d.patch } };
	if (d.type === 'cheers') return { ...d, recent: d.recent.slice(-MAX_FLOATS) };
	// The TV's partial deltas: each writes only what it carries, so two in a batch are one with both.
	if (prev?.type === 'tv.ideas' && d.type === 'tv.ideas') return { ...prev, ...d };
	if (prev?.type === 'tv.patch' && d.type === 'tv.patch') {
		const patch = { ...prev.patch, ...d.patch };
		for (const k of d.drop ?? []) delete patch[k];
		const drop = [...new Set([...(prev.drop ?? []).filter((k) => !(k in d.patch)), ...(d.drop ?? [])])];
		return { type: 'tv.patch', patch, ...(drop.length ? { drop } : {}) };
	}
	return d;
}

/** How one channel's deltas coalesce: the party's below, the admin channel's in $lib/admin (ENC-ADMA-002). */
export interface CoalesceRules<D extends { type: string }> {
	keyOf: (d: D) => string;
	merge: (prev: D | undefined, d: D) => D;
	immediate?: ReadonlySet<D['type']>;
	/** Types whose merged delta keeps the first one's place in the batch instead of moving to the newer one's. */
	keepsPlace?: ReadonlySet<D['type']>;
}

export function createKeyedCoalescer<D extends { type: string }>(
	flushMs: number,
	apply: (batch: D[]) => void,
	rules: CoalesceRules<D>,
	/** `leading`: a frame that arrives with no window open applies at once and opens one; what lands inside it waits
	 *  for its end, so still at most one batch per `flushMs` (the TV: tap to first slide <= 300 ms). */
	{ leading = false }: { leading?: boolean } = {}
) {
	// Insertion order is the order deltas apply in; a repeat moves its key to where the newer delta arrived.
	const queue = new Map<string, D>();
	let timer: ReturnType<typeof setTimeout> | null = null;

	function flush(after: readonly D[] = []) {
		if (timer) clearTimeout(timer);
		timer = null;
		if (!queue.size && !after.length) return;
		const batch = [...queue.values(), ...after];
		queue.clear();
		apply(batch);
	}

	// A leading window: its end applies what waited and, if anything did, opens the next one.
	function openWindow() {
		timer = setTimeout(() => {
			timer = null;
			if (!queue.size) return;
			flush();
			openWindow();
		}, flushMs);
	}

	return {
		/** One server frame's deltas, in order. A frame with an immediate delta applies at once, whole, with what was
		 *  waiting first, in ONE batch: the store prunes unused songs after each batch, so a `turn.remove` applied
		 *  apart from the `playback` that names its song dropped that song (#2989, #3000). */
		push(...ds: D[]) {
			if (ds.some((d) => rules.immediate?.has(d.type))) return flush(ds);
			for (const d of ds) {
				const key = rules.keyOf(d);
				const next = rules.merge(queue.get(key), d);
				if (!rules.keepsPlace?.has(d.type)) queue.delete(key);
				queue.set(key, next);
			}
			if (!ds.length || timer) return;
			if (!leading) timer = setTimeout(() => flush(), flushMs);
			else {
				flush();
				openWindow();
			}
		},
		/** Drops what is waiting without applying it: a resync's snapshot replaces it (ST-004). */
		clear() {
			if (timer) clearTimeout(timer);
			timer = null;
			queue.clear();
		}
	};
}

export function createCoalescer(flushMs: number, apply: (batch: Delta[]) => void, opts?: { leading?: boolean }) {
	return createKeyedCoalescer(flushMs, apply, { keyOf, merge, immediate: IMMEDIATE, keepsPlace: KEEPS_PLACE }, opts);
}
