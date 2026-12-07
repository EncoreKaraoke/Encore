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
	// The control can render a frame or two after `ready` (a Loading block), so look again each frame, for up to ~5 s.
	$effect(() => {
		if (!pending || !ready()) return;
		let frame = 0;
		let tries = 0;
		const press = () => {
			const button = document.querySelector<HTMLButtonElement>(`${selector}:not(:disabled)`);
			if (button) {
				pending = false;
				button.click();
			} else if (++tries < 300) frame = requestAnimationFrame(press);
		};
		press();
		return () => cancelAnimationFrame(frame);
	});
}
