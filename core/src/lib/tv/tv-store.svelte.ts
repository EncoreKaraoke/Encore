// SHARED §8.1 (TVS-21, TV-41, TV-44): one TV screen's `TvSnapshot`, written only by its socket (PartyClient's `tv`
// sink): the page's first paint, then the socket's snapshot, then deltas through the coalescer. Nothing lives only
// here: a reload rebuilds it from the server.
import type { Delta, TvSnapshot } from '$lib/contract';
import type { PersonView, TvNoticeView, TvTurnView } from '$lib/party/types';
import { patch } from '$lib/party/store.svelte';
import { noticeViews } from './notices/queue';
import { hostIdOf, personOf } from './person';
import { turnViewOf } from './screens/t04';
import { applyTvDelta } from './tv-apply';
import { probe } from './debug';

/** #3840: the views every TV screen reads, derived once per change of the snapshot, not once per screen. */
export class TvViews {
	readonly #tv: () => TvSnapshot | null;
	constructor(tv: () => TvSnapshot | null) {
		this.#tv = tv;
	}
	readonly notices: TvNoticeView[] = $derived.by(() => {
		const tv = this.#tv();
		return tv ? noticeViews(tv.notices, tv.people, hostIdOf(tv)) : [];
	});
	readonly host: PersonView | null = $derived.by(() => {
		const tv = this.#tv();
		return tv ? this.person(hostIdOf(tv)) : null;
	});
	readonly nextUp: TvTurnView | null = $derived.by(() => {
		const tv = this.#tv();
		return tv ? turnViewOf(tv.nextUp, tv.people, hostIdOf(tv)) : null;
	});
	person(id: string | undefined): PersonView | null {
		const tv = this.#tv();
		return tv ? personOf(tv.people, id, hostIdOf(tv)) : null;
	}
}

/** What `/tv`'s server load hands over (TV-41): the snapshot and the moment it is of. */
export interface TvFirstPaint {
	epoch: string;
	rev: number;
	tv: TvSnapshot;
}

export class TvStore {
	/** Null only until the first snapshot, when the page load had none (prerender). */
	tv = $state<TvSnapshot | null>(null);
	readonly views = new TvViews(() => this.tv);
	/** `tv` as the last write left it, as a copy no later write changes: the scene that powers down keeps the moment it
	 *  had (TvApp, #3857). Shallow, made once per write: every write replaces a top-level part whole, and `room.patch`
	 *  replaces `room.settings` inside `room`, so `room` is copied too. Nothing it shares with `tv` changes after it.
	 *  A deep `$state.snapshot` per update in TvApp cost ~5 ms at 6x with the cheer feed on (#4222). */
	held = $state.raw<TvSnapshot | null>(null);
	#epoch: string | null = null;
	#rev = -1;

	constructor(first: TvFirstPaint | null) {
		if (first) this.snapshot(first.tv, first.epoch, first.rev);
	}

	#hold(): void {
		const tv = this.tv;
		this.held = tv && { ...tv, room: { ...tv.room } };
	}

	/** A newer moment (another epoch, or a later rev) replaces the screen. The same moment is written field by field:
	 *  the socket's snapshot of it re-renders only what the page load could not know (this screen's seat and its
	 *  own state), so nothing on screen flashes (TVS-21, TVS-21a). */
	snapshot(s: TvSnapshot, epoch: string, rev: number): void {
		if (!this.tv || epoch !== this.#epoch || rev > this.#rev) this.tv = s;
		else patch(this.tv, s, true);
		this.#epoch = epoch;
		this.#rev = Math.max(this.#rev, rev);
		this.#hold();
		probe.uiUpdates++;
	}

	/** One delta, as the coalescer hands it over (≤ 4 batches a second, `tv.now` at once). */
	delta(d: Delta): void {
		if (!this.tv) return;
		applyTvDelta(this.tv, d);
		this.#hold();
		probe.uiUpdates++;
	}
}
