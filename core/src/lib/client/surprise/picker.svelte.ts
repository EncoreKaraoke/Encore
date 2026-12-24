// G-11 Surprise me's pick and Add, shared by the phone's sheet and the canvas's pick in place (AT-W-21): the server's
// pick (D-36), and offline one from Discover's cached Ready tonight shelf under the same rules.
import { page } from '$app/state';
import { party } from '$lib/party/store.svelte';
import type { Song } from '$lib/party/phone-view';
import { songViewOf } from '$lib/party/song-view';
import { AddSong } from '$lib/client/songs/add.svelte';
import { afterAnother, fetchPick, pickOffline, shouldAsk, type SurprisePick } from './surprise';

export class SurprisePicker {
	pick = $state<SurprisePick | null>(null);
	/** The pick showing came from the server, not from the offline shelf. */
	#fromServer = $state(false);
	#ctl: AbortController | null = null;
	readonly cached: () => Song[];
	readonly sung: () => string[];
	readonly adder = new AddSong();
	readonly view = $derived(this.pick && 'song' in this.pick ? songViewOf(this.pick.song) : null);

	/** `cached`: Discover's Ready tonight songs, for an offline Another (§7); `sung`: songs sung tonight, left out too. */
	constructor(cached: () => Song[], sung: () => string[]) {
		this.cached = cached;
		this.sung = sung;
	}

	/** Added (§5): the pick is in your songs, or, in a room that was idle, already on stage as yours. */
	isAdded(id: string): boolean {
		return (
			this.adder.mine.has(id) ||
			(party.now?.songId === id &&
				[party.now.singer, party.now.partner].some((p) => p?.singerId === party.me?.singerId))
		);
	}

	/** Busy songs for the offline pick: on stage, in the line, yours, sung tonight (F14). */
	#busy(): ReadonlySet<string> {
		const line = party.lineOrder.map((id) => party.turns.get(id)?.songId);
		const ids = [...this.sung(), party.now?.songId, ...line, ...this.adder.mine];
		return new Set(ids.filter((s): s is string => !!s)); // eslint-disable-line svelte/prefer-svelte-reactivity -- local lookup
	}

	/** A new pick, never the one showing; a newer ask replaces an older one still on the way (§11). With no other song
	 *  to offer, the card showing stays (`afterAnother`). */
	async next(): Promise<void> {
		const not = this.view?.id ?? null;
		this.#ctl?.abort();
		if (party.connection !== 'online') {
			const song = pickOffline(this.cached(), this.#busy(), not);
			this.pick = afterAnother(this.pick, song ? { song } : { empty: true });
			this.#fromServer = false;
			return;
		}
		const mine = (this.#ctl = new AbortController());
		// The first pick follows the page's `?seed=` (G-11 §6); Another doesn't.
		const got = await fetchPick(not, mine.signal, this.pick === null ? page.url.searchParams.get('seed') : null);
		if (this.#ctl !== mine) return;
		this.pick = afterAnother(this.pick, got);
		this.#fromServer = true;
	}

	/** Asks when it should (#5968); call from an effect while the pick shows. */
	askIfDue(): void {
		if (shouldAsk(this.pick, this.#fromServer, party.connection)) void this.next();
	}
}
