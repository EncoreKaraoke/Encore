// TVS-38, the conductor's ruling on #3012: what `tvPerf` counts as over budget. Pure, so the unit suite reads it.
//
// - A frame gap is over the budget when it is over `frameGapMs` to the whole millisecond: three 60 Hz frames are
//   50 ms, and rAF jitter reads them a hair over, which the budget ("over 50") does not mean.
// - A long task whose traced work (script, style, layout, paint) totals under `hostPauseWorkMs` is the host pausing
//   the page, not the page's work: it is reported and does not fail, nor does a frame gap it accounts for (what is
//   left of the gap outside the pause is within budget). Only a task the trace covers whole can be judged a pause.

export interface TraceSpan {
	name: string;
	ts: number;
	dur?: number;
}
export interface LongTask {
	/** `performance.now()` ms. */
	start: number;
	ms: number;
	who: string;
}

/** Traced work: script (and its GC), style, layout, paint and compositing. */
export const WORK = new Set([
	'FunctionCall',
	'EvaluateScript',
	'RunMicrotasks',
	'TimerFire',
	'FireAnimationFrame',
	'EventDispatch',
	'ParseHTML',
	'MinorGC',
	'MajorGC',
	'UpdateLayoutTree',
	'Layout',
	'PrePaint',
	'Paint',
	'Layerize',
	'Commit'
]);

/** Work traced on the main thread inside [fromUs, toUs), ms: the union of the work spans, so nesting counts once. */
export function workMs(main: readonly TraceSpan[], fromUs: number, toUs: number): number {
	const spans = main
		.filter((e) => e.dur && WORK.has(e.name) && e.ts < toUs && e.ts + e.dur > fromUs)
		.map((e) => [Math.max(e.ts, fromUs), Math.min(e.ts + e.dur!, toUs)] as const)
		.sort((a, b) => a[0] - b[0]);
	let total = 0;
	let end = -Infinity;
	for (const [s, e] of spans) {
		if (e <= end) continue;
		total += e - Math.max(s, end);
		end = e;
	}
	return total / 1000;
}

export const overGap = (gapMs: number, budgetMs: number) => Math.round(gapMs) > budgetMs;

/** The long tasks over `overMs`, split into the page's (`real`) and the host's (`pauses`, with their traced work).
 *  `anchor` ties the page clock to the trace's: a trace `ts` (µs) and `performance.now()` (ms) read together. With
 *  no anchor every long task is the page's, and so is one the trace doesn't cover whole (it starts before the anchor
 *  or ends past the trace's last event): its work may simply not be in the trace, so it can't be judged a pause. */
export function splitLongTasks(
	long: readonly LongTask[],
	main: readonly TraceSpan[],
	anchor: { ts: number; ms: number } | null,
	overMs: number,
	pauseWorkMs: number
): { real: LongTask[]; pauses: (LongTask & { workMs: number })[] } {
	const real: LongTask[] = [];
	const pauses: (LongTask & { workMs: number })[] = [];
	const traceEnd = main.reduce((end, e) => Math.max(end, e.ts + (e.dur ?? 0)), -Infinity);
	for (const t of long.filter((x) => x.ms > overMs)) {
		if (!anchor) {
			real.push(t);
			continue;
		}
		const from = anchor.ts + (t.start - anchor.ms) * 1000;
		const to = from + t.ms * 1000;
		if (from < anchor.ts || to > traceEnd) {
			real.push(t);
			continue;
		}
		const work = workMs(main, from, to);
		if (work < pauseWorkMs) pauses.push({ ...t, workMs: work });
		else real.push(t);
	}
	return { real, pauses };
}

/** The frame gaps over budget, less those a host pause accounts for: a gap is excused only when what is left of it
 *  outside the pauses is within budget, so a long stall that merely touches a pause still fails. `frames` are rAF
 *  times (ms). */
export function slowGaps(
	frames: readonly number[],
	budgetMs: number,
	pauses: readonly LongTask[]
): { gaps: number[]; excused: number[] } {
	const gaps: number[] = [];
	const excused: number[] = [];
	for (let i = 1; i < frames.length; i++) {
		const [a, b] = [frames[i - 1]!, frames[i]!];
		if (!overGap(b - a, budgetMs)) continue;
		// The pauses' union inside [a, b], so two overlapping pauses aren't taken off twice.
		const parts = pauses
			.map((p) => [Math.max(a, p.start), Math.min(b, p.start + p.ms)] as const)
			.filter(([s, e]) => e > s)
			.sort((x, y) => x[0] - y[0]);
		let covered = 0;
		let end = -Infinity;
		for (const [s, e] of parts) {
			if (e <= end) continue;
			covered += e - Math.max(s, end);
			end = e;
		}
		const outside = b - a - covered;
		(covered > 0 && !overGap(outside, budgetMs) ? excused : gaps).push(b - a);
	}
	return { gaps, excused };
}

/** A promoted layer as `tvBudget` sees it in one layer-tree snapshot. `named`: the snapshot gave it a node, so its
 *  class could be read; `mirror`: it is a lyric row's `.ly-fill`. */
export interface LayerSeen {
	box: string;
	why: readonly string[];
	named: boolean;
	mirror: boolean;
}

/** The layers that count (TVS-28a, the ruling on #2111): a lyric row's clip-and-mirror pair is ONE. A named mirror is
 *  told by its class. A snapshot taken mid-commit can name no node, and then only the pair's shape tells it: the wipe
 *  and its mirror share one box and move by `transform` alone (no fade). So an unnamed layer whose reasons are exactly
 *  `ActiveTransformAnimation`, in the box of one already counted, is the pair's other half; any other unnamed layer
 *  counts, so two fountain groups in one box (`transform` + `opacity`) are two. */
export function countedLayers(layers: readonly LayerSeen[]): LayerSeen[] {
	const out: LayerSeen[] = [];
	const wipeBoxes = new Set<string>();
	for (const l of layers) {
		if (!l.why.length || l.mirror) continue;
		const wipeShaped = l.why.length === 1 && l.why[0] === 'ActiveTransformAnimation';
		if (wipeShaped) {
			if (!l.named && wipeBoxes.has(l.box)) continue;
			wipeBoxes.add(l.box);
		}
		out.push(l);
	}
	return out;
}

/** 04 §8 memory (ENC-TVP-009): the JS heap after each song is under `heapMb`, the last song's is no more than
 *  `heapGrowthMb` over the first's (flat), and the page's memory after them all is under `pageMb`. MB is 10^6 bytes. */
export function memoryFailures(
	heapMb: readonly number[],
	pageMb: number,
	b: { heapMb: number; heapGrowthMb: number; pageMb: number },
	at: string
): string[] {
	const out: string[] = [];
	heapMb.forEach((mb, i) => {
		if (!(mb < b.heapMb)) out.push(`heap: ${mb.toFixed(1)} MB after song ${i + 1}, not under ${b.heapMb} MB, ${at}`);
	});
	const grew = heapMb.at(-1)! - heapMb[0]!;
	if (grew > b.heapGrowthMb)
		out.push(
			`heap not flat: song ${heapMb.length} is ${grew.toFixed(1)} MB over song 1, over ${b.heapGrowthMb} MB, ${at}`
		);
	if (!(pageMb < b.pageMb)) out.push(`page: ${pageMb.toFixed(1)} MB, not under ${b.pageMb} MB, ${at}`);
	return out;
}

/** T-04-AT-12 (TVS-42): at the same moment again, each count is no more than `allow` over the first reading. */
export function growthFailures<K extends string>(
	first: Record<K, number>,
	last: Record<K, number>,
	allow: Record<K, number>,
	at: string
): string[] {
	return (Object.keys(allow) as K[])
		.filter((k) => last[k] - first[k] > allow[k])
		.map((k) => `grew: ${k} ${first[k]} → ${last[k]}, over +${allow[k]}, ${at}`);
}
