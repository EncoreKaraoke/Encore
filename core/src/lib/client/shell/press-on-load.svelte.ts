// D-32 (01 §7.1): a confirm has no URL (AR-34), so a fixture build's `?state=<name>` presses the control that opens it
// once, as soon as it can be pressed, for the parity pairs the prototype opens by hash.
import { page } from '$app/state';

// vite.config.ts `define`: true in dev and fixture builds only.
declare const __ENCORE_FIXTURES__: boolean | undefined;

/** Whether a fixture build was loaded with `?state=` naming `name`. */
export const fixtureState = (name: string): boolean =>
	typeof __ENCORE_FIXTURES__ !== 'undefined' &&
	!!__ENCORE_FIXTURES__ &&
	!!page.url.searchParams.get('state')?.split(',').includes(name);

/** Call from a component's setup. `ready` reads the state the control waits on, so the press runs when it renders. */
export function pressOnLoad(name: string, selector: string, ready: () => unknown): void {
	if (!fixtureState(name)) return;
	let pending = $state(true);
	// The control can render a frame or two after `ready` (a Loading block), or be dimmed until the socket is up (a
	// tap there only toasts, #5431), so look again each frame until it can be pressed, for up to 30 s of wall time.
	$effect(() => {
		if (!pending || !ready()) return;
		let frame = 0;
		const until = performance.now() + 30_000;
		const press = () => {
			const button = document.querySelector<HTMLButtonElement>(
				`${selector}:not(:disabled):not([aria-disabled="true"])`
			);
			if (button) {
				pending = false;
				button.click();
			} else if (performance.now() < until) frame = requestAnimationFrame(press);
		};
		press();
		return () => cancelAnimationFrame(frame);
	});
}
