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
	/** Fixture overrides (D-32), e.g. T-13's `role: 'board'`. */
	overrides?: Record<string, string>;
}

export interface TvScreen {
	id: `T-${string}`;
	/** Where the screen renders, e.g. `/tv?ui=next`. */
	path: string;
	states: TvScreenState[];
	/** SHARED §12.1a's row. */
	budget: Required<Pick<ScreenBudget, 'maxDom' | 'maxLayers' | 'maxAnimations'>>;
}

export const TV_SCREENS: TvScreen[] = [
	// T-01 Attract (#2106): `T-01` makes any moment the doors (not started, nothing on stage), so each state runs at
	// every crowd. "Joined" and "Code expired" are the screen's holds after a change; a run that opens on them shows
	// the state the room is left in, and T-01.spec.ts drives the change itself.
	{
		id: 'T-01',
		path: '/tv?ui=next',
		states: [
			{ name: 'default', state: 'T-01' },
			{ name: 'joined', state: 'T-01,T-01/joined' },
			{ name: 'waiting', state: 'T-01,T-01/waiting' },
			{ name: 'expired', state: 'T-01,T-01/expired' },
			{ name: 'full', state: 'T-01,T-01/full' }
		],
		budget: { maxDom: 120, maxLayers: 3, maxAnimations: 3 }
	},
	// T-11 So far (#2121): `T-11` is the night so far asked for between songs, at any crowd; at the doors nothing has
	// been sung, so the cards say so.
	{
		id: 'T-11',
		path: '/tv?ui=next',
		states: [
			{ name: 'so far', state: 'T-11' },
			{ name: 'no cheers', state: 'T-11', at: 'doors' }
		],
		budget: { maxDom: 150, maxLayers: 2, maxAnimations: 1 }
	},
	// T-15 Copy: shut out (#2125): `screen=removed|too-many` shuts this screen out whatever the room's scene, so both
	// states run at every crowd.
	{
		id: 'T-15',
		path: '/tv?ui=next',
		states: [
			{ name: 'removed', overrides: { screen: 'removed' } },
			{ name: 'too many', overrides: { screen: 'too-many' } }
		],
		budget: { maxDom: 40, maxLayers: 1, maxAnimations: 0 }
	},
	// T-08 Test screen (#2118): the tone and the size check at the doors. It shows no people, so one moment does.
	{
		id: 'T-08',
		path: '/tv?ui=next',
		states: [{ name: 'default', at: 'doors', state: 'T-08' }],
		budget: { maxDom: 100, maxLayers: 2, maxAnimations: 2 }
	},
	// T-09 Phase change (#2119): each `T-09/*` state is the room just changed to that phase, between songs, at any
	// crowd. The veil's fade is the change itself, which T-09.spec.ts drives.
	{
		id: 'T-09',
		path: '/tv?ui=next',
		states: [
			{ name: 'warmup', state: 'T-09/warmup' },
			{ name: 'peak', state: 'T-09/peak' },
			{ name: 'late', state: 'T-09/late' }
		],
		budget: { maxDom: 150, maxLayers: 3, maxAnimations: 2 }
	},
	// T-03 Singer intro (#2112): each `T-03/*` state puts a turn on stage in its 5 s intro at any crowd; `last` is the
	// night's last song at its own moment.
	{
		id: 'T-03',
		path: '/tv?ui=next',
		states: [
			{ name: 'one singer', state: 'T-03' },
			{ name: 'duet', state: 'T-03/duet' },
			{ name: "everyone's up", state: 'T-03/room' },
			{ name: 'last song', state: 'T-03/last' }
		],
		budget: { maxDom: 150, maxLayers: 2, maxAnimations: 2 }
	},
	// T-05 Song being made (#2113): `T-05` makes the song on stage at any moment still being made, so both states run
	// at every crowd.
	{
		id: 'T-05',
		path: '/tv?ui=next',
		states: [
			{ name: 'getting ready', state: 'T-05' },
			{ name: 'it failed', state: 'T-05/error' }
		],
		budget: { maxDom: 150, maxLayers: 2, maxAnimations: 2 }
	},
	// T-10 Featured crate (#2120): a crate just featured, between songs, at any crowd; `long` names it at the
	// 24-character cap, so the name takes 2 lines and the column drops its footer.
	{
		id: 'T-10',
		path: '/tv?ui=next',
		states: [
			{ name: 'belters', state: 'T-10' },
			{ name: 'long', state: 'T-10/long' }
		],
		budget: { maxDom: 150, maxLayers: 2, maxAnimations: 1 }
	},
	// T-13 Up next board (#2123): `role=board` makes this screen the board whatever the room's scene, so each state
	// runs at every crowd; `doors` has nobody on stage (the mic-free card), `maker=off` the held rows.
	{
		id: 'T-13',
		path: '/tv?ui=next',
		states: [
			{ name: 'default', overrides: { role: 'board' } },
			{ name: 'mic free', at: 'doors', overrides: { role: 'board' } },
			{ name: 'late', at: 'late', overrides: { role: 'board' } },
			{ name: 'songs on hold', overrides: { role: 'board', maker: 'off' } }
		],
		budget: { maxDom: 300, maxLayers: 2, maxAnimations: 1 }
	},
	// T-14 Copy: Words only (#2124): `role=words` makes this screen the words copy whatever the scene; a song on stage,
	// a duet, no lyrics, and the doors (nobody on stage: "The mic is free").
	{
		id: 'T-14',
		path: '/tv?ui=next',
		states: [
			{ name: 'singing', at: 'theo', overrides: { role: 'words' } },
			{ name: 'duet', at: 'duet', overrides: { role: 'words' } },
			{ name: 'no lyrics', at: 'theo', state: 'T-04/nolyrics', overrides: { role: 'words' } },
			{ name: 'mic free', at: 'doors', overrides: { role: 'words' } }
		],
		budget: { maxDom: 100, maxLayers: 3, maxAnimations: 2 }
	},
	// T-04 Mid-song lyric stage (#2111): a song on stage, so each state names its moment; the line changes and the
	// pause are driven by t04-stage.spec.ts.
	{
		id: 'T-04',
		path: '/tv?ui=next',
		states: [
			{ name: 'singing', at: 'theo' },
			// No moment: every crowd (3, 8, 13, 20), each with a song on stage (T-04-AT-02).
			{ name: 'crowd' },
			{ name: 'duet', at: 'duet' },
			{ name: 'finale', at: 'finale' },
			{ name: 'paused', at: 'theo', state: 'T-04/paused' },
			{ name: 'get ready', at: 'theo', state: 'T-04/soon' },
			{ name: 'no lyrics', at: 'theo', state: 'T-04/nolyrics' }
		],
		budget: { maxDom: 250, maxLayers: 4, maxAnimations: 4 }
	},
	// T-12 Finale (#2122): the night just ended, at any crowd and at the finale (all six cards); `thanks` is long past
	// the last card. T-12.spec.ts walks each card itself.
	{
		id: 'T-12',
		path: '/tv?ui=next',
		states: [
			{ name: 'reel', state: 'T-12' },
			{ name: 'finale', at: 'finale', state: 'T-12' },
			{ name: 'thanks', state: 'T-12/end' }
		],
		budget: { maxDom: 120, maxLayers: 2, maxAnimations: 1 }
	},
	// T-07 Tap for sound (#2117): `T-07` holds the page's sound blocked, over the doors at every crowd.
	{
		id: 'T-07',
		path: '/tv?ui=next',
		states: [{ name: 'blocked', at: 'doors', state: 'T-07' }],
		budget: { maxDom: 50, maxLayers: 1, maxAnimations: 1 }
	}
];

/** Every run a screen spec makes: each state over host × font scale, and over the crowds when it names no moment. */
export function tvRuns(screen: TvScreen): { state: TvScreenState; at: Moment; c: TvCase }[] {
	return screen.states.flatMap((state) =>
		tvMatrix()
			.filter((c) => !state.at || c.crowd === TV_CROWDS[0])
			.map((c) => ({ state, at: state.at ?? c.crowd, c }))
	);
}
