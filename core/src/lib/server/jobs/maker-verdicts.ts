// The room's make, fetch and shift verdicts: whether anything connected can make karaoke, fetch a search result or make
// a key, each with its own grace clock. Split from worker-hub.ts (#5852); the hub owns one `MakerVerdicts`.

import type { JobType, ProcessSettings } from '../../contract';
import { requiredCapability } from './dispatch';

/** How long the fleet may lack a maker before the room is told it cannot make karaoke, counted from the loss or from
 *  boot. A worker redials 0.5, 1, 2 s apart, then every 3 s, ±50 % jitter (`transport/client.py` BACKOFF_SEC), so it
 *  is back within 4.5 s of core listening, inside this grace for a blip and for a core restart. */
export const MAKER_GRACE_MS = 10_000;

/** The steps EVERY song needs before it can be sung (both gates in `contract/queue/gates.ts`). Not `fetch`: a library
 *  upload needs none, so a fleet without a fetcher still makes those; a search result it cannot fetch is told per turn,
 *  by `unservable`, as before. */
const MAKES_KARAOKE: readonly JobType[] = ['stems', 'align'];

/** The room verdicts `queue:sync` carries, each a boolean with its own grace clock. `canShift`: something connected
 *  makes keys ahead (#5645), so a TV that can't change the key live still plays the singer's key. */
type MakerVerdict = 'canMake' | 'canFetch' | 'canShift';

export class MakerVerdicts {
	/** Fired when a verdict flips, so app.ts can re-send the room its `queue:sync`. */
	#onChange: () => void;
	/** What the room was last told by `canMake()` and `canFetch()`. TRUE at boot, inside the grace: after a core restart
	 *  the worker redials within seconds, and starting false flashed "can't make" on the TV until its hello landed. A
	 *  box with no worker says so once the grace runs out. */
	#verdict: Record<MakerVerdict, boolean> = { canMake: true, canFetch: true, canShift: true };
	/** Armed while the fleet lacks one and the room still reads it true (MAKER_GRACE_MS). */
	#grace: Record<MakerVerdict, ReturnType<typeof setTimeout> | null> = {
		canMake: null,
		canFetch: null,
		canShift: null
	};
	constructor(onChange: () => void) {
		this.#onChange = onChange;
		// Boot counts as a loss: nothing is connected yet. Armed directly, not via `review`, because app.ts's settings
		// sink is not wired until the hub is constructed.
		this.#armGrace('canMake');
		this.#armGrace('canFetch');
		this.#armGrace('canShift');
	}

	get canMake(): boolean {
		return this.#verdict.canMake;
	}

	get canFetch(): boolean {
		return this.#verdict.canFetch;
	}

	get canShift(): boolean {
		return this.#verdict.canShift;
	}

	/** Moves each verdict toward what the fleet offers now: true at once, false only after MAKER_GRACE_MS without. */
	review(offered: Set<string>, settings: ProcessSettings | undefined): void {
		this.#review(
			'canMake',
			MAKES_KARAOKE.every((step) => offered.has(requiredCapability(step, settings)))
		);
		this.#review('canFetch', offered.has(requiredCapability('fetch', settings)));
		this.#review('canShift', offered.has('shift'));
	}

	#review(key: MakerVerdict, now: boolean): void {
		const grace = this.#grace[key];
		if (now) {
			if (grace) clearTimeout(grace);
			this.#grace[key] = null;
			this.#setVerdict(key, true);
		} else if (this.#verdict[key] && !grace) this.#armGrace(key);
	}

	/** Counts from the LOSS: a later fleet change still without one neither restarts nor adds a clock. */
	#armGrace(key: MakerVerdict): void {
		const grace = setTimeout(() => {
			this.#grace[key] = null;
			this.#setVerdict(key, false);
		}, MAKER_GRACE_MS);
		// A hub in a test or a short-lived script must not keep the process alive for the grace.
		grace.unref?.();
		this.#grace[key] = grace;
	}

	#setVerdict(key: MakerVerdict, value: boolean): void {
		if (value === this.#verdict[key]) return;
		this.#verdict[key] = value;
		this.#onChange();
	}
}
