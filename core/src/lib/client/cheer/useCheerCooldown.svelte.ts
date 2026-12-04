// The cheer cooldown (02 C10): after `motion.cheer.cooldown-taps` (5) taps within 3 s the button rests on "Nice!"
// for 2 s and sends nothing. The server dedupes per person per song anyway; this only keeps a mashed button calm.
import { cheer } from '$lib/design/tokens';

const WINDOW_MS = 3_000;
const REST_MS = 2_000;

export class CheerCooldown {
	resting = $state(false);
	#taps: number[] = [];
	#timer: ReturnType<typeof setTimeout> | null = null;

	/** One tap. True when it may be sent. */
	tap(now = Date.now()): boolean {
		if (this.resting) return false;
		this.#taps = this.#taps.filter((t) => now - t < WINDOW_MS);
		this.#taps.push(now);
		if (this.#taps.length >= cheer['cooldown-taps']) {
			this.#taps = [];
			this.resting = true;
			this.#timer = setTimeout(() => {
				this.resting = false;
				this.#timer = null;
			}, REST_MS);
		}
		return true;
	}

	stop() {
		if (this.#timer) clearTimeout(this.#timer);
		this.#timer = null;
	}
}

/** G-27 §4: one counter per page, so taps on the pill's Clap and the card's reactions count together. Its rest
 *  timer ends on its own in 2 s, so no caller stops it: one leaving the page must not end another's rest. */
const page = new CheerCooldown();

export function useCheerCooldown(): CheerCooldown {
	return page;
}
