<!-- ENC-NGW-001 (wide.md §2 Line pane): the Line on the canvas's right, its heading for screen readers only, and the
  chevron that folds it to its door in the band (the canvas remembers the fold on this device). Its contents are
  the Line's wide form (PartyLine `wide`, ENC-NGW-005). Widths are the canvas's (shell.css). -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { t } from '$lib/copy';
	import Down from '$lib/components/enc/icons/Down.svelte';

	let { onfold, children }: { onfold: () => void; children: Snippet } = $props();
</script>

<aside class="line" aria-labelledby="enc-line-pane" data-region="line-pane">
	<h2 class="vh" id="enc-line-pane">{t.wide.line}</h2>
	<button type="button" class="pcol" aria-expanded="true" aria-label={t.wide.foldLine} onclick={onfold}>
		<Down aria-hidden="true" />
	</button>
	<div class="pbody">{@render children()}</div>
</aside>

<style>
	.line {
		position: relative;
		display: flex;
		flex-direction: column;
		min-height: 0;
		min-width: 0;
	}
	.vh {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
	.pcol {
		position: absolute;
		top: calc(var(--enc-space-lg) + var(--enc-space-3xs));
		right: var(--enc-space-2xs);
		z-index: 3;
		width: var(--enc-size-tap);
		height: var(--enc-size-tap);
		display: grid;
		place-items: center;
		background: none;
		border: 0;
		border-radius: 50%;
		color: var(--enc-color-text-dim);
		cursor: pointer;
	}
	.pcol :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		transform: rotate(-90deg);
	}
	.pcol:focus-visible {
		color: var(--enc-color-text-primary);
		background: var(--enc-color-surface-raised);
	}
	@media (hover: hover) {
		.pcol:hover {
			color: var(--enc-color-text-primary);
			background: var(--enc-color-surface-raised);
		}
	}
	/* Its own stacking layer under the chevron, so nothing the Line positions can cover the fold. */
	.pbody {
		position: relative;
		z-index: 0;
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		overflow-x: hidden;
		padding: calc(var(--enc-space-lg) + var(--enc-space-3xs)) var(--enc-space-base) var(--enc-space-2xl);
		scrollbar-width: thin;
	}
	/* The Line's first row clears the chevron (TheLine `wide`). */
	/* r6 `.cv .t1` (#6350): a title keeps to one line beside its grip and ⋯, cut with "…". */
	.pbody :global(.tx b) {
		white-space: nowrap;
	}
</style>
