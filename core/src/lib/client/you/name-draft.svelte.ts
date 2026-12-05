import { untrack } from 'svelte';
import type { MeView, Slot } from '$lib/contract';

/** G-30's draft name and slot. They follow `me` until the guest types or picks (§7). Its name and slot are read on
 *  every run because the store patches `me` in place, so a new value never arrives as a new object. Call it during a
 *  component's setup. */
export function nameDraft(me: () => Pick<MeView, 'name' | 'slot'> | null) {
	const draft = $state({ name: '', slot: 1 as Slot, touched: false });
	$effect(() => {
		const m = me();
		if (!m) return;
		const { name, slot } = m;
		untrack(() => {
			if (draft.touched) return;
			draft.name = name;
			draft.slot = slot;
		});
	});
	return draft;
}
