// #3067: T-02 warms the screens it hands over to (`../warm`): T-03's intro, T-10's featured crate, T-11's so far and
// T-04's stage and T-05's making card, a task each. A first arrival on T-03 cost up to 120 ms at 6× on main, a second one
// in the same page none. T-03, T-04 (#4289), T-05, T-10 and T-11 are lazy screens (#3799), so they come from their chunks
// (T-04's is its own) once they are in, never a static import.
import type { TvMaking, TvSnapshot } from '$lib/contract';
import { mountOff, warmOnce } from '../warm';
import { loadScreens, loadStage, screens } from '../screens-load.svelte';
import IdeaCard from './IdeaCard.svelte';

/** Starts the warm-up; the returned stop ends it (T-02 left early). */
export function warmOnward(tv: TvSnapshot): () => void {
	const { now, eager, lazy } = warmSteps(tv);
	let gone = false;
	let stopLazy = () => {};
	const stopEager = warmOnce('onward', eager);
	void loadScreens()
		.then(() => loadStage())
		.then(() => {
			if (!gone && screens.in && screens.stage)
				stopLazy = warmOnce('onward-lazy', lazy(screens.in, screens.stage, now));
		});
	return () => ((gone = true), stopEager(), stopLazy());
}

function warmSteps(tv: TvSnapshot) {
	// The line's first turn on stage, so the intro's dots, song and Then row all render; none of its effects run.
	const turn = tv.nextUp ?? tv.line.turns[0];
	const now: TvSnapshot['now'] = turn
		? {
				turnId: turn.id,
				singer: turn.singer,
				partner: turn.partner,
				songId: turn.songId,
				state: 'intro',
				startedAt: null,
				positionSec: 0,
				positionAt: '',
				durationSec: 0,
				keyShift: 0,
				guideLevel: null,
				lyricsUrl: '',
				canKey: false,
				audio: { stemsUrl: '' },
				...(turn.song && { song: turn.song })
			}
		: null;
	const song = { title: '...', artist: '...' };
	const crate = tv.featuredCrate ?? { id: 'warm', name: '...', songs: [] };
	// At 6× the intro in one task is ~70 ms (a template parse per block, on its first use), so it is drawn in three: as
	// the last song with nobody on stage (its frame), then with the turn on stage (its dots and song), then the Then row.
	const last = { ...tv, now: null, room: { ...tv.room, lastCall: true }, line: { turns: [], more: 0 } };
	const eager = [
		// T-10's song rows mount a task after its first frame (`afterFirstPaint`), so not in the screen's own mount.
		() => mountOff(IdeaCard, { song, sign: 'pink', variant: 'row', ready: true })
	];
	// T-05 for the turn's singers, a step of each running kind, so a pick that isn't ready yet lands warm.
	const making: TvMaking = {
		songId: turn?.songId ?? '',
		...song,
		for: turn?.singer ?? { singerId: '' },
		...(turn?.partner && { partner: turn.partner }),
		steps: [
			{ job: 'fetch', name: 'fetch', state: 'done' },
			{ job: 'stems', name: 'stems', state: 'working' },
			{ job: 'align', name: 'align', state: 'next' }
		],
		pct: 0
	};
	const lazy = (
		{ T03Intro, T05Making, T10Featured, T11SoFar }: NonNullable<typeof screens.in>,
		{ T04Stage }: NonNullable<typeof screens.stage>,
		on: typeof now
	) => [
		// T-04 itself, quiet so it builds no audio; T-03 warms its bands and rows (`warmStage`).
		() => on && mountOff(T04Stage, { tv: { ...tv, now: { ...on, state: 'playing' } }, quiet: true }),
		() => mountOff(T03Intro, { tv: last, quiet: true }),
		() => mountOff(T03Intro, { tv: { ...last, now: on }, quiet: true }),
		() => mountOff(T03Intro, { tv: { ...tv, now: on }, quiet: true }),
		() => mountOff(T10Featured, { tv: { ...tv, featuredCrate: crate } }),
		() => mountOff(T11SoFar, { tv }),
		() => mountOff(T05Making, { tv: { ...tv, scenePayload: { scene: 'making', making } } })
	];
	return { now, eager, lazy };
}
