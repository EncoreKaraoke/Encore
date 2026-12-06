// The page's one stage player (TV-32): one `<audio>` element, captured once, for every song, on the page's one clock
// (`audioClock`, which the lifecycle suspends on hidden, TV-43). The screen that is up gets the reports.
import type { TelemetryFrame } from '../telemetry';
import { audioClock } from '../clock';
import { createStageAudio } from './stageAudio';

type Sink = {
	send: (f: TelemetryFrame) => void;
	onSlow: (on: boolean) => void;
	onRun: (on: boolean) => void;
	onSeek: () => void;
};
const quiet: Sink = { send: () => {}, onSlow: () => {}, onRun: () => {}, onSeek: () => {} };
let sink: Sink = quiet;
let page: { clock: typeof audioClock; player: ReturnType<typeof createStageAudio> } | null = null;

/** Made on first use and kept for the page; `s` (the screen that is up) gets its reports from now on. */
export function pageAudio(s: Sink = sink) {
	sink = s;
	if (!page) {
		const clock = audioClock;
		const el = new Audio();
		el.preload = 'auto';
		page = {
			clock,
			player: createStageAudio(el, clock, {
				send: (f) => sink.send(f),
				onSlow: (on) => sink.onSlow(on),
				onRun: (on) => sink.onRun(on),
				onSeek: () => sink.onSeek()
			})
		};
	}
	return page;
}

/** A screen that stopped being the room's TV: the page's player stops and reports to no one. */
export function quietStageAudio(): void {
	sink = quiet;
	void page?.player.update(null);
}

/** The room has no song (it drained): the page's player stops, still reporting to whoever is up. Nothing is made. */
export function stopStageAudio(): void {
	void page?.player.update(null);
}

/** #3077: T-03 builds the graph during the intro, so T-04's arrival doesn't. Nothing plays until T-04's `update`. */
export function prepareStageAudio(): void {
	void pageAudio().player.prepare();
}
