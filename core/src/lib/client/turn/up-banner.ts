// ENC-NGSH-003 (shell.md §4, rules.md NG-037 rule 3): the You're up banner holds one turn for at most 5 s, and a new
// turn's telling starts its own 5 s. Pure, with the clock passed in, so unit-tested.
export const UP_BANNER_MS = 5000;

export interface UpBannerClock {
	after: (ms: number, run: () => void) => unknown;
	cancel: (id: unknown) => void;
}

export interface UpBanner {
	/** Shows the banner for this turn, from now (another turn's banner gives way to it). */
	show: (turnId: string) => void;
	/** Takes it down at once (a tap, or the turn's own screen opening). */
	hide: () => void;
}

export function createUpBanner(set: (turnId: string | null) => void, clock: UpBannerClock): UpBanner {
	let id: unknown = null;
	const hide = () => {
		if (id !== null) clock.cancel(id);
		id = null;
		set(null);
	};
	return {
		show(turnId) {
			if (id !== null) clock.cancel(id);
			set(turnId);
			id = clock.after(UP_BANNER_MS, hide);
		},
		hide
	};
}
