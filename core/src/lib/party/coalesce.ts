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

export function createCoalescer(flushMs: number, apply: (batch: Delta[]) => void) {
	// Insertion order is the order deltas apply in; a repeat moves its key to where the newer delta arrived.
	const queue = new Map<string, Delta>();
	let timer: ReturnType<typeof setTimeout> | null = null;

	function flush() {
		if (timer) clearTimeout(timer);
		timer = null;
		if (!queue.size) return;
		const batch = [...queue.values()];
		queue.clear();
		apply(batch);
	}

	return {
		push(d: Delta) {
			if (IMMEDIATE.has(d.type)) {
				flush();
				apply([d]);
				return;
			}
			const key = keyOf(d);
			const next = merge(queue.get(key), d);
			if (!KEEPS_PLACE.has(d.type)) queue.delete(key);
			queue.set(key, next);
			timer ??= setTimeout(flush, flushMs);
		},
		/** Drops what is waiting without applying it: a resync's snapshot replaces it (ST-004). */
		clear() {
			if (timer) clearTimeout(timer);
			timer = null;
			queue.clear();
		}
	};
}
