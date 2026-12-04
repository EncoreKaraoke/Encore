// SHARED §8.1 (TVS-21, TV-41, TV-44): one TV screen's `TvSnapshot`, written only by its socket (PartyClient's `tv`
// sink): the page's first paint, then the socket's snapshot, then deltas through the coalescer. Nothing lives only
// here: a reload rebuilds it from the server.
import type { Delta, TvSnapshot } from '$lib/contract';
import { patch } from '$lib/party/store.svelte';
import { applyTvDelta } from './tv-apply';

/** What `/tv`'s server load hands over (TV-41): the snapshot and the moment it is of. */
export interface TvFirstPaint {
	epoch: string;
	rev: number;
	tv: TvSnapshot;
}

export class TvStore {
	/** Null only until the first snapshot, when the page load had none (prerender). */
	tv = $state<TvSnapshot | null>(null);
	#epoch: string | null = null;
	#rev = -1;

	constructor(first: TvFirstPaint | null) {
		if (first) this.snapshot(first.tv, first.epoch, first.rev);
	}

	/** A newer moment (another epoch, or a later rev) replaces the screen. The same moment is written field by field:
	 *  the socket's snapshot of it re-renders only what the page load could not know (this screen's seat and its
	 *  own state), so nothing on screen flashes (TVS-21, TVS-21a). */
	snapshot(s: TvSnapshot, epoch: string, rev: number): void {
		if (!this.tv || epoch !== this.#epoch || rev > this.#rev) this.tv = s;
		else patch(this.tv, s, true);
		this.#epoch = epoch;
		this.#rev = Math.max(this.#rev, rev);
	}

	/** One delta, as the coalescer hands it over (≤ 4 batches a second, `tv.now` at once). */
	delta(d: Delta): void {
		if (this.tv) applyTvDelta(this.tv, d);
	}
}
