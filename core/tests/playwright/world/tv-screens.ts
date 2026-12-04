// The TV screens the `tv` and `tv-perf` projects run (ENC-TVP-001, SHARED §12): each T- screen task adds its entry
// here, and every spec that walks the screens (paint guards, fit, budget) picks it up over `tvMatrix()`.
import type { Moment } from '$lib/server/dev/fixture-registry';
import { TV_CROWDS, tvMatrix, type ScreenBudget, type TvCase } from './tv';

export interface TvScreenState {
	/** The state's name in the screen file, e.g. `default` or `long names`. */
	name: string;
	/** The fixture moment it loads (D-32). Absent, the state runs at each of the matrix's crowd moments. */
	at?: Moment;
	/** The `?state=` name, when the moment alone isn't it. */
	state?: string;
}

export interface TvScreen {
	id: `T-${string}`;
	/** Where the screen renders, e.g. `/tv?ui=next`. */
	path: string;
	states: TvScreenState[];
	/** SHARED §12.1a's row. */
	budget: Required<Pick<ScreenBudget, 'maxDom' | 'maxLayers' | 'maxAnimations'>>;
}

// shortcut: empty until the first T- screen lands (ENC-TVF-*); the helpers are proved on fixture pages meanwhile.
export const TV_SCREENS: TvScreen[] = [];

/** Every run a screen spec makes: each state over host × font scale, and over the crowds when it names no moment. */
export function tvRuns(screen: TvScreen): { state: TvScreenState; at: Moment; c: TvCase }[] {
	return screen.states.flatMap((state) =>
		tvMatrix()
			.filter((c) => !state.at || c.crowd === TV_CROWDS[0])
			.map((c) => ({ state, at: state.at ?? c.crowd, c }))
	);
}
