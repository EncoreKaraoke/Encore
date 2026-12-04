// AR-08: a (client) page imports each sheet only when it opens, so the page's chunk carries none of them. `open` loads
// the module once and pushes the sheet's shallow entry, so Back closes it (AR-32). A confirm or event sheet has no
// entry (AR-34): it calls `load` and shows itself, and holds Back itself while it shows (back-hold.ts).
import type { Component } from 'svelte';
import { openSheet } from './history.svelte';

export interface LazySheet<C> {
	/** The sheet, once its module has loaded; null before. */
	readonly component: C | null;
	/** Load the module, no history entry. */
	load(): Promise<C>;
	/** Load it and push its shallow entry; `path` is the sheet's own URL, '' for one with none. */
	open(path?: string): Promise<void>;
}

/** `C extends Component<never>`: any sheet's component, whatever its props. */
export function lazySheet<C extends Component<never>>(name: string, load: () => Promise<{ default: C }>): LazySheet<C> {
	let component = $state<C | null>(null);
	const loaded = async () => (component ??= (await load()).default);
	return {
		get component() {
			return component;
		},
		load: loaded,
		async open(path = '') {
			await loaded();
			openSheet(path, name);
		}
	};
}
