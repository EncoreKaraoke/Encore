<!-- C17 summary rows (02 §7, C-22 §3, C-25): an icon in status ok and a sentence with a bold lead. -->
<script lang="ts">
	import type { Component } from 'svelte';

	interface Props {
		rows: { icon: Component<{ 'aria-hidden'?: boolean | 'true' | 'false' }>; lead: string; text: string }[];
	}
	let { rows }: Props = $props();
</script>

<ul class="sum" data-region="sum-rows">
	{#each rows as row (row.lead)}
		<li><row.icon aria-hidden="true" /><span><b>{row.lead}</b>{row.text}</span></li>
	{/each}
</ul>

<style>
	.sum {
		display: grid;
		gap: var(--enc-space-xs);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	li {
		display: flex;
		gap: var(--enc-space-sm);
		align-items: flex-start;
	}
	li :global(svg) {
		flex: none;
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		margin-top: var(--enc-space-3xs);
		color: var(--enc-color-status-ok-fg);
	}
	span {
		text-wrap: pretty;
	}
	b {
		color: var(--enc-color-text-primary);
	}
</style>
