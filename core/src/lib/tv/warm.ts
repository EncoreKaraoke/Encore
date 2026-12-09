// #4067, #3797: a screen's first mount pays Svelte's first-use template parse and V8's first compile of each of its
// components. The screen before it renders them once, off the page, and unmounts each in the same task: the templates
// are cached, and no effect runs (Svelte runs them at the next flush, after the unmount), so nothing measures,
// animates or registers.
import { mount, unmount, type Component } from 'svelte';

/** How many of each key's steps have run, and the keys warming now. */
const ran = new Map<string, number>();
const running = new Set<string>();

/** One off-page mount of `C`, unmounted in the same task. */
export const mountOff = <P extends Record<string, unknown>>(C: Component<P>, props: P): void =>
	void unmount(mount(C, { target: document.createElement('div'), props }));

/** Runs `steps` a task each, once per page for `key`: a call while they run, or after they all ran, does nothing. The
 *  returned stop ends the rest (the screen left early), and the next call for `key` runs only those. Each step stays
 *  under 50 ms at 6×. */
export function warmOnce(key: string, steps: (() => void)[]): () => void {
	let i = ran.get(key) ?? 0;
	if (running.has(key) || i >= steps.length) return () => {};
	running.add(key);
	let t: ReturnType<typeof setTimeout> | undefined;
	const next = () => {
		steps[i++]!();
		ran.set(key, i);
		if (i < steps.length) t = setTimeout(next);
		else running.delete(key);
	};
	t = setTimeout(next);
	return () => (clearTimeout(t), running.delete(key));
}
