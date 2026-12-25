// AT-W-29: a string about this device, in the words of the shell drawing it (the phone's under 37.5em, "this device"
// on the canvas). Read inside a template or a `$derived`, so crossing the breakpoint changes it.
// `layout.canvas`'s query, made on first use in the browser only, so the shell's plain modules (screen titles, the ops
// queue's words) can use this and still load in unit tests.
import { MediaQuery } from 'svelte/reactivity';
import { CANVAS_QUERY } from '$lib/components/enc/layout-queries';
import { deviceWords } from '$lib/components/enc/device-words';

let query: MediaQuery | undefined;
const onCanvas = (): boolean => {
	if (typeof window === 'undefined') return false;
	query ??= new MediaQuery(CANVAS_QUERY, false);
	return query.current;
};

export const here = (s: string): string => (onCanvas() ? deviceWords(s) : s);

/** A copy block with every string (and every string a function returns) read through `here`. */
export type Here<T> = T extends string
	? string
	: T extends (...args: infer A) => infer R
		? (...args: A) => Here<R>
		: T extends object
			? { [K in keyof T]: Here<T[K]> }
			: T;

export function hereAll<T>(words: T): Here<T> {
	if (!onCanvas()) return words as Here<T>;
	return swap(words) as Here<T>;
}

function swap(v: unknown): unknown {
	if (typeof v === 'string') return deviceWords(v);
	if (typeof v === 'function') return (...args: unknown[]) => swap((v as (...a: unknown[]) => unknown)(...args));
	if (Array.isArray(v)) return v.map(swap);
	if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swap(x)]));
	return v;
}
