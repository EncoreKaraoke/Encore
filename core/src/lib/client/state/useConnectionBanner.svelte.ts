// S-01's timing (01 AR-25, AR-25b): the banner shows after 3 s of trouble, and "Connected" for 2 s on return.
// A blip shorter than 3 s shows nothing at all.
export const SHOW_AFTER_MS = 3_000;
export const CONNECTED_MS = 2_000;

export type BannerShow = 'offline' | 'back' | 'none';

export class ConnectionBannerTimer {
	showFor = $state<BannerShow>('none');
	#timer: ReturnType<typeof setTimeout> | null = null;
	#trouble = false;

	set(trouble: boolean) {
		if (trouble === this.#trouble) return;
		this.#trouble = trouble;
		this.#clear();
		if (trouble) {
			if (this.showFor === 'back') this.showFor = 'none';
			this.#timer = setTimeout(() => (this.showFor = 'offline'), SHOW_AFTER_MS);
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

/** `trouble`: the socket isn't online (`party.connection !== 'online'`), or, before joining, the page's own check.
 *  @knipignore Built ahead (C16, S-01): the first caller is the shared-states switch PR, #2000. */
export function useConnectionBanner(trouble: () => boolean): { readonly showFor: BannerShow } {
	const timer = new ConnectionBannerTimer();
	$effect(() => timer.set(trouble()));
	$effect(() => () => timer.stop());
	return {
		get showFor() {
			return timer.showFor;
		}
	};
}
