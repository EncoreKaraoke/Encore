<!-- G-15's tick row (C-SET-05, screen-local): one list, name over count, and a tick box. Multi-select, so a pressed
  button rather than a C13 settings row; the row and its box are the kit's TickRow. -->
<script lang="ts">
	import { t } from '$lib/copy';
	import type { PlaylistSummary } from '$lib/party/phone-view';
	import TickRow from '$lib/components/enc/tick-row/TickRow.svelte';

	let {
		playlist,
		on,
		busy = false,
		ontoggle
	}: {
		playlist: PlaylistSummary;
		on: boolean;
		busy?: boolean;
		ontoggle: () => void;
	} = $props();

	const tap = (): void => void (busy || ontoggle());
</script>

<TickRow
	kind="box"
	on={on}
	aria-busy={busy || undefined}
	aria-label={`${playlist.name}, ${t.playlist.count(playlist.count)}`}
	onclick={tap}
>
	<span class="tx" aria-hidden="true">
		<b>{playlist.name}</b>
		<span class="n">{t.playlist.count(playlist.count)}</span>
	</span>
</TickRow>

<style>
	/* app.css: the name inline, the count a block under it. */
	.tx {
		flex: 1;
		min-width: 0;
	}
	b {
		overflow-wrap: anywhere;
	}
	.n {
		display: block;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
</style>
