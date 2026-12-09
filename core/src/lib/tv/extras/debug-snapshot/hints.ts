// #2204: the `dbg.*` hints' parser, loaded only with debug on (`../../debug`'s `loadHints`), so /tv's boot path has none of it.
import { debugOn, type DebugHints } from '../../debug';

const CATEGORIES: readonly string[] = ['interactive', 'balanced', 'playback'];
const num = (q: URLSearchParams, key: string): number | null => {
	const raw = q.get(key)?.trim() ?? '';
	const n = raw === '' ? Number.NaN : Number(raw);
	return Number.isFinite(n) ? n : null;
};
const oneOf = (n: number | null, values: readonly number[]) => (n !== null && values.includes(n) ? n : undefined);
const within = (n: number | null, lo: number, hi: number, whole = false) =>
	n !== null && n >= lo && n <= hi && (!whole || Number.isInteger(n)) ? n : undefined;

/** Each `dbg.*` param checked against #2204's range; an invalid one is ignored, never clamped into something else. */
export function parseHints(search: string): DebugHints {
	if (!debugOn(search)) return {};
	const q = new URLSearchParams(search);
	const latency = q.get('dbg.latencyHint')?.trim() ?? '';
	const motion = q.get('dbg.reduceMotion');
	const hints: DebugHints = {
		latencyHint: CATEGORIES.includes(latency)
			? (latency as AudioContextLatencyCategory)
			: within(num(q, 'dbg.latencyHint'), 0.01, 0.5),
		vizFps: oneOf(num(q, 'dbg.vizFps'), [0, 15, 30, 60]),
		vizScale: oneOf(num(q, 'dbg.vizScale'), [0.5, 0.75, 1]),
		reduceMotion: motion === '1' ? true : motion === '0' ? false : undefined,
		uiHz: within(num(q, 'dbg.uiHz'), 1, 10, true),
		reactionsCap: within(num(q, 'dbg.reactionsCap'), 0, 20, true)
	};
	for (const k of Object.keys(hints) as (keyof DebugHints)[]) if (hints[k] === undefined) delete hints[k];
	return hints;
}
