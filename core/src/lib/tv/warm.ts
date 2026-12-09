// #4067, #3797: a screen's first mount pays Svelte's first-use template parse and V8's first compile of each of its
// components. The screen before it renders them once, off the page, and unmounts each in the same task: the templates
// are cached, and no effect runs (Svelte runs them at the next flush, after the unmount), so nothing measures,
// animates or registers.
import { mount, unmount, type Component } from 'svelte';

const warmed = new Set<string>();

/** One off-page mount of `C`, unmounted in the same task. */
export const mountOff = <P extends Record<string, unknown>>(C: Component<P>, props: P): void =>
	void unmount(mount(C, { target: document.createElement('div'), props }));

/** Runs `steps` a task each, once per page for `key` (a later call does nothing); the returned stop ends the rest
 *  (the screen left early). Each step stays under 50 ms at 6×. */
export function warmOnce(key: string, steps: (() => void)[]): () => void {
	if (warmed.has(key)) return () => {};
	warmed.add(key);
	const left = [...steps];
	let t: ReturnType<typeof setTimeout> | undefined;
	const next = () => {
		left.shift()?.();
		if (left.length) t = setTimeout(next);
	};
	t = setTimeout(next);
	return () => clearTimeout(t);
}
