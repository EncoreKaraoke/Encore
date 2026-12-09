// #4067, #3797: a screen's first mount pays Svelte's first-use template parse and V8's first compile of each of its
// components. The screen before it renders them once, off the page, and unmounts each in the same task: the templates
// are cached, and no effect runs (Svelte runs them at the next flush, after the unmount), so nothing measures,
// animates or registers.
import { mount, unmount, type Component } from 'svelte';

/** How many of each key's steps have run, and the keys warming now. */
const ran = new Map<string, number>();
const running = new Map<string, object>();

/** One off-page mount of `C`, unmounted in the same task. */
export const mountOff = <P extends Record<string, unknown>>(C: Component<P>, props: P): void =>
	void unmount(mount(C, { target: document.createElement('div'), props }));

/** Runs `steps` a task each, once per page for `key`: a call while they run, or after they all ran, does nothing. The
 *  returned stop ends the rest (the screen left early), and the next call for `key` runs only those; so does a step
 *  that throws, past it. A stop only ends its own run. Each step stays under 50 ms at 6×. */
export function warmOnce(key: string, steps: (() => void)[]): () => void {
	let i = ran.get(key) ?? 0;
	if (running.has(key) || i >= steps.length) return () => {};
	const mine = {};
	running.set(key, mine);
	let t: ReturnType<typeof setTimeout> | undefined;
	const end = () => {
		clearTimeout(t);
		if (running.get(key) === mine) running.delete(key);
	};
	const next = () => {
		ran.set(key, i + 1);
		try {
			steps[i++]!();
		} catch (e) {
			end();
			return reportError(e);
		}
		if (i < steps.length) t = setTimeout(next);
		else end();
	};
	t = setTimeout(next);
	return end;
}
