<!-- C17 status plate (02 §7, C-23 §3, §5): an ok plate (solid edge), a warn plate (dashed), or a quiet hint (dashed,
  no fill), with an icon, a bold lead and the rest of the line, and an optional action. -->
<script lang="ts">
	import type { Component, Snippet } from 'svelte';
	import DotLine from '$lib/components/enc/DotLine.svelte';

	interface Props {
		tone: 'ok' | 'warn' | 'hint';
		icon: Component;
		lead: string;
		text: string;
		action?: Snippet;
		[attr: string]: unknown;
	}
	let { tone, icon: Icon, lead, text, action, ...rest }: Props = $props();
</script>

<div class="plate" data-tone={tone} {...rest}>
	<Icon aria-hidden="true" />
	<p><DotLine text={lead + text} lead /></p>
	{#if action}{@render action()}{/if}
</div>

<style>
	.plate {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		gap: var(--enc-space-sm);
		padding: var(--enc-space-md);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-status-ok-plate);
		border: var(--enc-border-line) solid var(--enc-color-status-ok-fg);
	}
	.plate[data-tone='warn'] {
		background: var(--enc-color-status-warn-plate);
		border-style: dashed;
		border-color: var(--enc-color-status-warn-fg);
	}
	.plate > :global(svg) {
		flex: none;
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		margin-top: var(--enc-space-3xs);
		color: var(--enc-color-status-ok-fg);
	}
	.plate[data-tone='warn'] > :global(svg) {
		color: var(--enc-color-status-warn-fg);
	}
	.plate[data-tone='hint'] {
		background: transparent;
		border-style: dashed;
		border-color: var(--enc-color-border-subtle);
	}
	.plate[data-tone='hint'] > :global(svg) {
		color: var(--enc-color-text-secondary);
	}
	/* Sized from its longest word, at any text size, so the action wraps under the line once that word and the action
	   no longer fit side by side, rather than squeezing a name into a column too narrow for it (#5060). Ordinary names
	   at 100 % still fit beside it, so the plate is unchanged there. */
	p {
		flex: 1 1 min-content;
		min-width: 0;
		margin: 0;
		/* The prototype's `.okplate` and `.warnplate` read in primary; only the hint is secondary. */
		color: var(--enc-color-text-primary);
	}
	/* Wrapped under the line, the action keeps the plate's end. */
	.plate > :global(:last-child:not(p, svg)) {
		margin-inline-start: auto;
	}
	.plate[data-tone='hint'] p {
		color: var(--enc-color-text-secondary);
	}
	p :global(b) {
		color: var(--enc-color-text-primary);
	}
</style>
