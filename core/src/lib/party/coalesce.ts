// Live updates land in batches at most every `flushMs` (motion.coalesce, 250 ms: at most 4 UI updates a second);
// playback and the you're-up / removed / ended moments never wait (01 §4.4, AR-16, AR-17).
import type { Delta } from './types';

const IMMEDIATE: ReadonlySet<Delta['type']> = new Set(['playback', 'turn.you-up', 'room.removed-you', 'room.ended']);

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
			queue.delete(key);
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
