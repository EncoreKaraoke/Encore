// AR-08: a (client) page imports each sheet only when its shallow route opens, so the page's chunk carries none of
// them. `open` loads the module once, then pushes the shallow entry, so Back closes the sheet (01 §6.2).
import type { Component } from 'svelte';
import { pushState } from '$app/navigation';

export interface LazySheet<C> {
	/** The sheet, once its module has loaded; null before. */
	readonly component: C | null;
	open(): Promise<void>;
}

/** `C extends Component<never>`: any sheet's component, whatever its props. */
export function lazySheet<C extends Component<never>>(name: string, load: () => Promise<{ default: C }>): LazySheet<C> {
	let component = $state<C | null>(null);
	return {
		get component() {
			return component;
		},
		async open() {
			component ??= (await load()).default;
			pushState('', { sheet: name });
		}
	};
}
