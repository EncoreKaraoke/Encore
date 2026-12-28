// T-03's duties behind whatever it draws (#6057): the lead-in on the page's player, the stage's audio graph and
// templates warmed, T-04's lyrics read ahead, and the count to the song. A singer's turn draws the You're up splash
// (`TvSplash`) and a room song or the night's last song draws `IntroColumn`, so the duties are neither's: `TvApp` runs
// them for as long as T-03 is up, from inside an effect of its own, which owns these and ends them as it leaves.
// `.svelte.ts` for the runes. It comes in the lazy screens' chunk (`lazy-screens.ts`), as T-03 did.
import { untrack } from 'svelte';
import type { TvSnapshot } from '$lib/party/tv-view';
import type { TvTurnView } from '$lib/party/types';
import { tvClock } from '../rotation-clock';
import { serverClock } from '../server-clock.svelte';
import { introLeft, nextStep } from './intro';
import { onFrame } from '../frame';
import { pageAudio, prepareStageAudio } from '../stage/page-audio';
import type { TelemetryFrame } from '../telemetry';
import { readAhead } from '../stage/lyrics-fetch';
import { warmStage } from './t04-warm';

/** `quiet`: a copy, which never builds the graph (only the room's TV plays). `send`: the player's reports, on the
 *  lead-in path. `nextUp`: the turn after this one, from the views the screens draw. */
export interface IntroIn {
	tv: TvSnapshot;
	quiet: boolean;
	send: (f: TelemetryFrame) => void;
	nextUp: TvTurnView | null;
}

/** What the screen draws from the duties: the music is the count while `leadIn`, so no count shows; `left` is the
 *  whole seconds to the song. */
export interface IntroDuties {
	readonly leadIn: boolean;
	readonly left: number;
}

/** Runs T-03's duties; call it where effects may be made (a component's setup or an effect), which owns them. */
export function introDuties(input: () => IntroIn): IntroDuties {
	const tv = $derived(input().tv);
	// Their own deriveds, so an effect that reads them reruns only when they change, not on every snapshot (`input()`
	// carries the whole view): a rerun of the read-ahead would abort the lyrics read in flight and cut its retry wait.
	const quiet = $derived(input().quiet);
	const send = $derived(input().send);
	// §5 Lead-in (DL-OWN-22, 04 TV-78): the server started the song with the intro, so the music is the count. T-03
	// plays it on the page's player, on the clock T-04 takes over 2 s before the first sung line (`update` with the
	// same `now` moves nothing then).
	const leadIn = $derived(tv.now?.state === 'playing');
	$effect(() => {
		const n = tv.now;
		void (n && [n.turnId, n.state, n.positionAt, n.positionSec, n.audio.stemsUrl]);
		const report = send;
		if (quiet || !leadIn || !n) return;
		const sink = { send: (f: TelemetryFrame) => report(f), onSlow: () => {}, onRun: () => {}, onSeek: () => {} };
		untrack(() => void pageAudio(sink).player.update({ ...n }));
	});
	// #3077: the stage's audio graph is built during the intro, a task after its first frame, so T-04's arrival doesn't
	// build it. Nothing plays until T-04's `update`; with the intro off, T-04 builds it as before. #4067: a task after
	// that, the stage's templates are warmed (`warmStage`), on a copy too.
	$effect(() => {
		let t: ReturnType<typeof setTimeout> | undefined;
		let stop = () => {};
		const off = onFrame(
			() => {
				const at = untrack(input);
				if (!at.quiet) t = setTimeout(prepareStageAudio);
				stop = untrack(() => warmStage(at.tv, at.nextUp));
			},
			{ once: true }
		);
		return () => (off(), clearTimeout(t), stop());
	});
	// T-04's lyrics read starts a task after the intro's first frame (`readAhead`), so the song's arrival doesn't make the
	// call and the doc is usually in by then. A turn change drops it at once; leaving drops it a task later unless T-04,
	// arriving in that task, took it (a skip to any other screen). Not on a copy.
	const aheadTurn = $derived(tv.now?.turnId ?? '');
	const aheadSong = $derived(tv.now?.songId ?? '');
	const aheadSrc = $derived(tv.now?.lyricsUrl ?? '');
	$effect(() => {
		const f = { turnId: aheadTurn, songId: aheadSong, src: aheadSrc };
		if (quiet || !f.turnId || !f.src) return;
		let t: ReturnType<typeof setTimeout> | undefined;
		let drop = () => {};
		const off = onFrame(() => (t = setTimeout(() => (drop = readAhead(f)))), { once: true });
		return () => {
			off();
			clearTimeout(t);
			setTimeout(drop);
		};
	});

	// §7: the count from the server's end time on core's clock, stepped at each whole second by one deadline (the
	// TV's clock holds deadlines in its own time, so the step is taken back by the same offset).
	// Shown from T-07's press before the server's scene says so, it counts to the song's own `introUntil` (#5352).
	const endsAt = $derived(
		tv.scenePayload.scene === 'intro'
			? Date.parse(tv.scenePayload.introEndsAt)
			: tv.now?.introUntil
				? Date.parse(tv.now.introUntil)
				: 0
	);
	let now = $state(Date.now());
	// Read again whenever the offset moves (the first pong, a better sample).
	$effect.pre(() => {
		void serverClock.offsetMs;
		now = serverClock.now();
	});
	const left = $derived(introLeft(endsAt, now));
	$effect(() => {
		if (left <= 0) return;
		return tvClock.holdUntil(Date.now() + nextStep(endsAt, now) - now, () => (now = serverClock.now()));
	});
	return {
		get leadIn() {
			return leadIn;
		},
		get left() {
			return left;
		}
	};
}
