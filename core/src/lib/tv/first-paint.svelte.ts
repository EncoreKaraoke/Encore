// #3067: a screen that arrives mounts what the room reads first and the rest one task after its first frame, so the
// arrival is two short tasks instead of one long one. Call it while the component initialises.
import { onFrame } from './frame';

export function afterFirstPaint(): { readonly done: boolean } {
	let done = $state(false);
	$effect(() => {
		let t: ReturnType<typeof setTimeout> | undefined;
		const off = onFrame(() => (t = setTimeout(() => (done = true))), { once: true });
		return () => {
			off();
			clearTimeout(t);
		};
	});
	return {
		get done() {
			return done;
		}
	};
}
