// The page's one stage player (TV-32): one `<audio>` element, captured once, for every song, on the page's one clock
// (`audioClock`, which a hide between songs suspends, never one under a song: TV-43, #3585). The screen that is up
// gets the reports.
import type { TelemetryFrame } from '../telemetry';
import { audioClock } from '../clock';
import { createStageAudio } from './stageAudio';
import { link } from '../link.svelte';

type Sink = {
	send: (f: TelemetryFrame) => void;
	onSlow: (on: boolean) => void;
	onRun: (on: boolean) => void;
	onSeek: () => void;
	onStop?: (turnId: string | null) => void;
};
const quiet: Sink = { send: () => {}, onSlow: () => {}, onRun: () => {}, onSeek: () => {} };
let sink: Sink = quiet;
let page: { clock: typeof audioClock; player: ReturnType<typeof createStageAudio> } | null = null;
/** D-37 (#5048): whether the built graph moves the key; null until it is built. */
let canKey: boolean | null = null;
const capsWatchers = new Set<(canKey: boolean) => void>();

/** Calls `fn` with whether the stage can move the key, now if the graph is built and again if that changes. */
export function watchStageCaps(fn: (canKey: boolean) => void): () => void {
	capsWatchers.add(fn);
	if (canKey !== null) fn(canKey);
	return () => void capsWatchers.delete(fn);
}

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
				onSeek: () => sink.onSeek(),
				onStop: (id) => sink.onStop?.(id),
				linkUp: () => navigator.onLine && link.connection === 'online',
				onCaps: (k) => {
					canKey = k;
					for (const fn of capsWatchers) fn(k);
				}
			})
		};
		// #4629: the network back with the socket still open brings no `onOpen`, so it is a relink too.
		addEventListener('online', relinkStageAudio);
	}
	return page;
}

/** #4629: the TV can reach core again (its socket opened, or the network came back): a song the outage stopped is
 *  tried again where the room is. */
export function relinkStageAudio(): void {
	page?.player.relinked();
}

/** A screen that stopped being the room's TV: the page's player stops and reports to no one. */
export function quietStageAudio(): void {
	sink = quiet;
	void page?.player.update(null);
}

/** The room's song is now `turnId` (null: it drained): a player still on another song stops, still reporting to
 *  whoever is up. Nothing is made, and a player already on this song (T-04 got there first) is left alone. */
export function stopStageAudio(turnId: string | null): void {
	if (page && page.player.turnId() !== turnId) void page.player.update(null);
}

/** #3077: T-03 builds the graph during the intro, so T-04's arrival doesn't. Nothing plays until T-04's `update`. */
export function prepareStageAudio(): void {
	void pageAudio().player.prepare();
}
