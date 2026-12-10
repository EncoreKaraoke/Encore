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

	/** The server's own cooldown answered (another phone of yours, or taps from before a reload): rest as if mashed. */
	rest() {
		if (this.resting) return;
		this.#taps = [];
		this.resting = true;
		this.#timer = setTimeout(() => {
			this.resting = false;
			this.#timer = null;
		}, REST_MS);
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

/** G-27 §5, §7, §11 (#4972): a refused `react` says nothing (`stale` after the song moved on, `forbidden` once
 *  reactions are off, `rate_limited`); the server's `cooldown` starts this phone's rest too. The ops queue's
 *  `refusalCopy`: null is silent. */
export function cheerRefusal(code: string, cooldown: CheerCooldown = page): null {
	if (code === 'cooldown') cooldown.rest();
	return null;
}
