// OD-10 (was OPEN-Q8): the once-per-turn rule for the phone's two buzzes, apart from the browser. buzz.svelte.ts wires
// it to the store and navigator. See 01 §6.3.

/** G-22: your place first becomes 2. */
export const PLACE_BUZZ = 20;
/** G-24 §7.6: `turn.you-up` for a turn of yours. */
export const UP_BUZZ = [60, 40, 120];
/** G-27 §6, NEW-08: each cheer's light tick, where allowed. */
export const CLAP_BUZZ = 12;
/** NEW-08: every 10th cheer of a combo, a medium one. */
export const CHEER_TENTH_BUZZ = 30;

export interface BuzzDeps {
	vibrate: ((pattern: number | number[]) => boolean) | undefined;
	/** Device Buzz on, and the page has had a user gesture (a vibrate before one is refused, and logs). */
	allowed: () => boolean;
}

/** A turn's first known place is only recorded, so a reload or a page opened at place 2 does not buzz again; a later
 *  move onto 2 does, once. Each turn buzzes at most once at place 2 and once at You're up. */
export function createBuzz(deps: BuzzDeps) {
	const lastPlace = new Map<string, number | null>();
	const placed = new Set<string>();
	const upped = new Set<string>();
	const fire = (pattern: number | number[]) => {
		if (deps.vibrate && deps.allowed()) deps.vibrate(pattern);
	};
	return {
		/** A turn of yours, at its current place (null once it is on, or out of the line). */
		place(turnId: string, place: number | null): void {
			const seen = lastPlace.has(turnId);
			const before = lastPlace.get(turnId);
			lastPlace.set(turnId, place);
			if (!seen || place !== 2 || before === 2 || placed.has(turnId)) return;
			placed.add(turnId);
			fire(PLACE_BUZZ);
		},
		/** `turn.you-up` for a turn of yours. */
		youUp(turnId: string): void {
			if (upped.has(turnId)) return;
			upped.add(turnId);
			fire(UP_BUZZ);
		},
		/** A cheer sent from this phone, the `n`th of its combo: a light tick, every 10th a medium one. */
		cheer(n: number): void {
			fire(n % 10 === 0 ? CHEER_TENTH_BUZZ : CLAP_BUZZ);
		}
	};
}
