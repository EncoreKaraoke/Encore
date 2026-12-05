// The TV's AudioContext latency (#1768). Android TV WebViews often get no fast audio path, and the default
// 'interactive' buffer is then smaller than one hardware period, so it underruns every cycle. See docs/FRONTEND.md.

export type LatencyHint = AudioContextLatencyCategory | number;

const CATEGORIES: readonly string[] = ['interactive', 'balanced', 'playback'];

/** `?audioLatency=` (a category or seconds) wins; an Android shell or WebView gets 'playback'; else the default. */
export function audioLatencyHint(search: string, userAgent: string): LatencyHint | undefined {
	const params = new URLSearchParams(search);
	const asked = params.get('audioLatency')?.trim() ?? '';
	if (CATEGORIES.includes(asked)) return asked as AudioContextLatencyCategory;
	const sec = asked === '' ? Number.NaN : Number(asked);
	if (Number.isFinite(sec) && sec > 0 && sec <= 1) return sec;
	if (androidWebView(search, userAgent)) return 'playback';
	return undefined;
}

/** The Android TV app (`?shell=android`) or any Android WebView, whose `; wv)` token marks the same engine. */
export function androidWebView(search: string, userAgent: string): boolean {
	return new URLSearchParams(search).get('shell') === 'android' || /; wv\)/.test(userAgent);
}

/** The options for every AudioContext the TV page makes: empty unless a hint applies, so other browsers are untouched. */
export function tvAudioContextOptions(): AudioContextOptions {
	// Optional reads: the unit stubs install a `window` with no `location` or `navigator`.
	const latencyHint = audioLatencyHint(globalThis.location?.search ?? '', globalThis.navigator?.userAgent ?? '');
	return latencyHint === undefined ? {} : { latencyHint };
}

/** Seconds from the element to the speakers: `baseLatency` + `outputLatency`, either missing (Safari has no
 *  `outputLatency`) counting as 0, plus `graphSamples` of delay inside the graph (the pitch shifter's). */
export function outputDelaySec(
	ctx: { baseLatency?: number; outputLatency?: number; sampleRate?: number } | null | undefined,
	graphSamples = 0
): number {
	if (!ctx) return 0;
	const sec = (v: number | undefined) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
	const rate = sec(ctx.sampleRate);
	return sec(ctx.baseLatency) + sec(ctx.outputLatency) + (rate > 0 ? sec(graphSamples) / rate : 0);
}

/** The position the room HEARS: the element's clock less the graph's delay, never below 0. */
export function heardSec(elementSec: number, delaySec: number): number {
	return Math.max(0, elementSec - delaySec);
}
