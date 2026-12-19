<!-- G-16's summary (screen-local): one row per count that has something, ready always; icon and words, never colour
  alone (DS-06). -->
<script lang="ts">
	import type { AddAllReport } from '$lib/party/phone-view';
	import Alert from '$lib/components/enc/icons/Alert.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Clock from '$lib/components/enc/icons/Clock.svelte';
	import Queue from '$lib/components/enc/icons/Queue.svelte';
	import { rowsOf } from './addall';

	let { report }: { report: AddAllReport } = $props();
	// #5160: the songs still to be made wear the clock, as their tags do.
	const icons = { ready: Check, prep: Clock, cant: Alert, already: Queue, dontFit: Alert };
</script>

<ul class="sumrows">
	{#each rowsOf(report) as row (row.kind)}
		{@const Icon = icons[row.kind]}
		<li data-row={row.kind}>
			<Icon aria-hidden="true" /><span
				>{#if row.text[0]}<b>{row.text[0]}</b>{/if}{row.text[1]}</span
			>
		</li>
	{/each}
</ul>

<style>
	.sumrows {
		display: grid;
		gap: var(--enc-space-xs);
		margin: 0;
		padding: 0;
		list-style: none;
		/* The prototype's `.sumrows` rows take the sheet's own text colour, not the sheet body's muted one. */
		color: var(--enc-color-text-primary);
	}
	li {
		display: flex;
		align-items: flex-start;
		gap: var(--enc-space-sm);
	}
	li :global(svg) {
		flex: none;
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	[data-row='ready'] :global(svg) {
		color: var(--enc-color-status-ok-fg);
	}
	[data-row='cant'] :global(svg) {
		color: var(--enc-color-status-error-fg);
	}
	[data-row='dontFit'] :global(svg) {
		color: var(--enc-color-status-warn-fg);
	}
</style>
