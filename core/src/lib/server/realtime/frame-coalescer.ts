// One socket's outgoing deltas, coalesced (03 API-06, ENC-API-002): at most one frame per 250 ms window, deltas about
// the same row merged so the last write wins, and `playback`, `turn.you-up`, `room.removed-you` and `room.ended` sent
// at once. A frame covers every rev it gathered (`from..rev`), so the client's gap rule still holds. The merge rules
// match the client's (src/lib/party/coalesce.ts), which the server cannot import (it reads `$lib`).

import type { Delta } from '../../contract/state';

export const COALESCE_MS = 250;

// `tv.now` is the TV channel's `playback` (D-21).
const IMMEDIATE: ReadonlySet<Delta['type']> = new Set([
	'playback',
	'tv.now',
	'turn.you-up',
	'room.removed-you',
	'room.ended'
]);

/** Deltas about the same row share a key, so the later one replaces the earlier within a window. */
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
	if (prev?.type === 'tv.patch' && d.type === 'tv.patch') {
		const patch = { ...prev.patch, ...d.patch };
		for (const k of d.drop ?? []) delete patch[k];
		const drop = [...new Set([...(prev.drop ?? []), ...(d.drop ?? [])])].filter((k) => !(k in d.patch));
		return { type: 'tv.patch', patch, ...(drop.length ? { drop } : {}) };
	}
	return d;
}

/** What one frame carries: the revs it covers, the merged deltas, and whatever rides along unmerged (`T`). */
export interface Batch<T> {
	from: number;
	rev: number;
	d: Delta[];
	extra: T[];
}

export function createFrameCoalescer<T>(
	send: (b: Batch<T>) => void,
	schedule: (ms: number, run: () => void) => unknown = (ms, run) => setTimeout(run, ms),
	cancel: (handle: unknown) => void = (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
	windowMs = COALESCE_MS
) {
	// Insertion order is apply order; a repeat moves its key to where the newer delta arrived.
	const queue = new Map<string, Delta>();
	let extra: T[] = [];
	let from: number | null = null;
	let rev = 0;
	let timer: unknown = null;

	function flush(): void {
		if (timer !== null) cancel(timer);
		timer = null;
		if (from === null) return;
		const batch = { from, rev, d: [...queue.values()], extra };
		queue.clear();
		extra = [];
		from = null;
		send(batch);
	}

	return {
		/** One logged broadcast: its rev, this socket's deltas for it (maybe none), and what rides with them. */
		push(at: number, d: readonly Delta[], ride: readonly T[] = []): void {
			from ??= at;
			rev = at;
			extra.push(...ride);
			let now = false;
			for (const x of d) {
				if (IMMEDIATE.has(x.type)) now = true;
				const key = keyOf(x);
				const next = merge(queue.get(key), x);
				queue.delete(key);
				queue.set(key, next);
			}
			if (now) return flush();
			timer ??= schedule(windowMs, flush);
		},
		flush,
		/** Drops what waits: a snapshot to this socket replaces it. */
		clear(): void {
			if (timer !== null) cancel(timer);
			timer = null;
			queue.clear();
			extra = [];
			from = null;
		}
	};
}
