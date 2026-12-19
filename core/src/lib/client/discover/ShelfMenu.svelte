<!-- H-10 §3 (a): the crate shelf's ⋯ menu on Discover, inline under its heading (C6 RowMenu's keyboard model): one
  item per crate shown. With crates locked every item shows the lock and opens C-24; else the featured one says Stop
  featuring, the rest Feature {name} on every phone, disabled under 3 ready songs (each saying so) and offline (the
  menu's foot saying so, once). -->
<script lang="ts">
	import type { CrateSummary } from '$lib/party/phone-view';
	import { t } from '$lib/copy';
	import RowMenu, { type RowMenuItem } from '$lib/components/enc/line-row/RowMenu.svelte';
	import Close from '$lib/components/enc/icons/Close.svelte';
	import Lock from '$lib/components/enc/icons/Lock.svelte';
	import Star from '$lib/components/enc/icons/Star.svelte';
	import { shelfItemOff } from './shelf-menu';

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

	const items = $derived(
		crates.map((c): RowMenuItem => {
			const featured = c.id === featuredId;
			// Locked first: every item, Stop featuring too, shows the lock and opens C-24, and nothing changes here.
			if (locked) return { label: featured ? m.stop(c.name) : m.feature(c.name), icon: Lock, onselect: onlocked };
			// Each disabled item says why (#2782).
			const off = shelfItemOff(c, featured, offline);
			if (featured) return { label: m.stop(c.name), icon: Close, ...off, onselect: () => onfeature(null) };
			return { label: m.feature(c.name), icon: Star, ...off, onselect: () => onfeature(c) };
		})
	);
</script>

<div class="shelf-menu" data-region="shelf-menu">
	<!-- Offline, the one line why, at the menu's foot rather than on every item. -->
	<RowMenu label={m.label} items={items} foot={offline && !locked ? t.state.conn.wait : undefined} onclose={onclose} />
</div>

<style>
	/* §3: under the label row, not indented as a line row's menu is. */
	.shelf-menu :global(.menu) {
		margin-left: 0;
	}
</style>
