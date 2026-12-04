// Which toasters to wake when a toast is wanted (#2305): the phone layout's and, on new screens, EncToaster's. Apart
// from toast.ts so it can be tested without svelte-sonner.
let needed = false;
const wakes = new Set<() => void>();

/** Runs `load` whenever a toast is wanted: now, if one already was. `load` returns early once it has the toaster.
 *  Returns the call that stops it, for a toaster that unmounts. */
export function whenToastNeeded(load: () => void): () => void {
	wakes.add(load);
	if (needed) load();
	return () => void wakes.delete(load);
}

export function need(): void {
	needed = true;
	for (const load of wakes) load();
}
