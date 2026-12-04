// AR-08: a (client) page imports each sheet only when it opens, so the page's chunk carries none of them. `open` loads
// the module once and pushes the sheet's shallow entry, so Back closes it (AR-32). A confirm or event sheet has no
// entry (AR-34): it calls `load` and shows itself, and holds Back itself while it shows (back-hold.ts).
import type { Component } from 'svelte';
import { t } from '$lib/copy';
import { toast } from '$lib/components/enc/toast/toast';
import { openSheet } from './history.svelte';

export interface LazySheet<C> {
	/** The sheet, once its module has loaded; null before. */
	readonly component: C | null;
	/** Load the module, no history entry; null when it failed (the toast is shown). */
	load(): Promise<C | null>;
	/** Load it and push its shallow entry; `path` is the sheet's own URL, '' for one with none. Nothing on a failure. */
	open(path?: string): Promise<void>;
}

/** A chunk that didn't load: "Couldn't load this", and Try again reloads the page. A browser keeps a failed
 *  `import()` failed for the page's life, its chunk's own imports too (#1309, #1424), so only a reload fetches it. */
const failed = (): void => toast.fail(t.state.couldntLoad, { onretry: () => location.reload() });

/** `C extends Component<never>`: any sheet's component, whatever its props. */
export function lazySheet<C extends Component<never>>(name: string, load: () => Promise<{ default: C }>): LazySheet<C> {
	let component = $state<C | null>(null);
	// One attempt at a time, so the taps and effects that race share it and its one toast.
	let pending: Promise<C | null> | null = null;
	const loaded = (): Promise<C | null> =>
		component
			? Promise.resolve(component)
			: (pending ??= load()
					.then(
						(m) => (component = m.default),
						() => (failed(), null)
					)
					.finally(() => (pending = null)));
	return {
		get component() {
			return component;
		},
		load: loaded,
		async open(path = '') {
			if (await loaded()) openSheet(path, name);
		}
	};
}
