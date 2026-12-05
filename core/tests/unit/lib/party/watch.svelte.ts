// Counts how often an effect that reads `read()` runs, so a test can see which readers a write woke.
import { flushSync } from 'svelte';

export function watch(read: () => unknown): { readonly runs: number; stop: () => void } {
	let runs = 0;
	const stop = $effect.root(() => {
		$effect(() => {
			read();
			runs++;
		});
	});
	flushSync();
	return {
		get runs() {
			return runs;
		},
		stop
	};
}

/** Runs `make` in an effect root, as a component's setup would, and settles its first effects. */
export function inRoot<T>(make: () => T): { value: T; stop: () => void } {
	let value!: T;
	const stop = $effect.root(() => {
		value = make();
	});
	flushSync();
	return { value, stop };
}

export { flushSync };
