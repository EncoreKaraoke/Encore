<!-- H-10 §3 (a): the crate shelf's ⋯ menu on Discover, inline under its heading (C6 RowMenu's keyboard model): one
  item per crate shown. With crates locked every item shows the lock and opens C-24; else the featured one says Stop
  featuring, the rest Feature {name} on every phone, disabled under 3 ready songs and offline. -->
<script lang="ts">
	import type { CrateSummary } from '$lib/contract';
	import { t } from '$lib/copy';
	import RowMenu, { type RowMenuItem } from '$lib/components/enc/line-row/RowMenu.svelte';
	import Close from '$lib/components/enc/icons/Close.svelte';
	import Lock from '$lib/components/enc/icons/Lock.svelte';
	import Star from '$lib/components/enc/icons/Star.svelte';

	interface ShelfMenuProps {
		crates: CrateSummary[];
		featuredId: string | null;
		locked: boolean;
		offline: boolean;
		onfeature: (crate: CrateSummary | null) => void;
		onlocked: () => void;
		onclose: () => void;
	}
	let { crates, featuredId, locked, offline, onfeature, onlocked, onclose }: ShelfMenuProps = $props();

	const m = t.crate.menu;
	/** D-09: a crate needs 3 ready songs to be featured. */
	const MIN_READY = 3;

	const items = $derived(
		crates.map((c): RowMenuItem => {
			const featured = c.id === featuredId;
			// Locked first: every item, Stop featuring too, shows the lock and opens C-24, and nothing changes here.
			if (locked) return { label: featured ? m.stop(c.name) : m.feature(c.name), icon: Lock, onselect: onlocked };
			if (featured) return { label: m.stop(c.name), icon: Close, disabled: offline, onselect: () => onfeature(null) };
			return {
				label: m.feature(c.name),
				icon: Star,
				disabled: offline || c.readyCount < MIN_READY,
				onselect: () => onfeature(c)
			};
		})
	);
</script>

<div class="shelf-menu" data-region="shelf-menu">
	<RowMenu label={m.label} items={items} onclose={onclose} />
</div>

<style>
	/* §3: under the label row, not indented as a line row's menu is. */
	.shelf-menu :global(.menu) {
		margin-left: 0;
	}
</style>
