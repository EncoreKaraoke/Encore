// S-01's timing (01 AR-25, AR-25b): the banner shows after 3 s of trouble, and "Connected again" for 2 s on return.
// A blip shorter than 3 s shows nothing at all; a new drop while "Connected again" shows goes straight back (S-01 §11).
// Shared by the phone's banner ($lib/client/state) and admin's (ADM-SH-21), which may not import each other.
import type { Connection } from './store.svelte';

export const SHOW_AFTER_MS = 3_000;
export const CONNECTED_MS = 2_000;

export type BannerShow = 'offline' | 'back' | 'none';

/** The states the banner reads as trouble. `left`, `removed`, `full` and `expired` end the socket on purpose: their
 *  screen says why, so no "Reconnecting…" (#2265). */
export const isTrouble = (c: Connection): boolean => c === 'connecting' || c === 'reconnecting' || c === 'offline';

/** Offline, the phone's one test of it (#5348): the socket dropped, or the browser says so. Not a page's first dial
 *  (`connecting`), which joins and the sheets ride out; a socket op tapped then gets the queue's toast. */
export const offlineNow = (connection: string): boolean =>
	connection === 'offline' ||
	connection === 'reconnecting' ||
	(typeof navigator !== 'undefined' && navigator.onLine === false);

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
