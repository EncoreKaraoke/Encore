// S-01's timing (01 AR-25, AR-25b): the banner shows after 3 s of trouble, and "Connected" for 2 s on return.
// A blip shorter than 3 s shows nothing at all; a new drop while "Connected" shows goes straight back (S-01 §11).
import type { Connection } from '$lib/party/store.svelte';

export const SHOW_AFTER_MS = 3_000;
export const CONNECTED_MS = 2_000;

export type BannerShow = 'offline' | 'back' | 'none';

/** The states the banner reads as trouble. `left`, `removed` and `full` end the socket on purpose: their screen says
 *  why, so no "Reconnecting…" (#2265). */
export const isTrouble = (c: Connection): boolean => c === 'connecting' || c === 'reconnecting' || c === 'offline';

/** What the Now bar pill shows for the banner's state (02 C1): the pill and the banner change together.
 *  @knipignore Built with S-01: the first caller is the Now bar's switch PR (G-18). */
export const pillConnection = (s: BannerShow): 'online' | 'reconnecting' | 'back' =>
	s === 'offline' ? 'reconnecting' : s === 'back' ? 'back' : 'online';

export class ConnectionBannerTimer {
	showFor = $state<BannerShow>('none');
	#timer: ReturnType<typeof setTimeout> | null = null;
	#trouble = false;

	/** `held`: the trouble is already past the 3 s (`?offline=1`, 01 §7.1), so it shows at once. */
	set(trouble: boolean, held = false) {
		if (trouble === this.#trouble) return;
		this.#trouble = trouble;
		this.#clear();
		if (trouble) {
			if (held || this.showFor === 'back') this.showFor = 'offline';
			else this.#timer = setTimeout(() => (this.showFor = 'offline'), SHOW_AFTER_MS);
		} else if (this.showFor === 'offline') {
			this.showFor = 'back';
			this.#timer = setTimeout(() => (this.showFor = 'none'), CONNECTED_MS);
		}
	}

	stop() {
		this.#clear();
	}

	#clear() {
		if (this.#timer) clearTimeout(this.#timer);
		this.#timer = null;
	}
}

/** The page's one banner state, like its one PartyClient (AR-18): it outlives either group's shell, so moving between
 *  (client) and (moment) mid-trouble keeps its 3 s count. The Now bar reads the same value (`pillConnection`).
 *  @knipignore Read by the Now bar from its switch PR (G-18). */
export const connectionBanner = new ConnectionBannerTimer();

/** `trouble`: the socket isn't online (`isTrouble(party.connection)`), or, before joining, the page's own check. */
export function useConnectionBanner(trouble: () => boolean, held = false): { readonly showFor: BannerShow } {
	$effect(() => connectionBanner.set(trouble(), held));
	return {
		get showFor() {
			return connectionBanner.showFor;
		}
	};
}
