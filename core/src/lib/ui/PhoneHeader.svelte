<script lang="ts">
	// The header on Sing and the tabs: the wordmark, your name and dot, the gear. Pages wear PageHeader.
	// See docs/FRONTEND.md#the-phone-header.
	import Icon from '$lib/ui/Icon.svelte';
	import { Button } from '$lib/components/ui/button';
	import type { PublicSinger } from '$lib/contract';

	let {
		me,
		title = 'Encore'
	}: {
		/** Who this phone is, once the room has said; null draws the row with its right-hand end empty. */
		me: PublicSinger | null;
		/** The route's one h1. The wordmark is drawn once and named by it: "Encore" on Sing, the tab's name on a tab. */
		title?: string;
	} = $props();
</script>

<header class="page-header">
	<p class="brand" aria-hidden="true"><Icon name="mic" /> <span class="grad-text">Encore</span></p>
	<h1 class="vh">{title}</h1>
	<!-- Always rendered, so its floor is reserved from the first frame and your name arriving moves nothing. -->
	<div class="me-cluster">
		{#if me}
			<div class="me-slot">
				<Button variant="identity" href="/settings/you" aria-label="Your profile">
					<span class="me-name">{me.displayName}</span>
					<span class="me-dot" style="--singer:{me.color};"></span>
				</Button>
			</div>
			<div class="gear-slot">
				<Button variant="ghost" size="icon" href="/settings" aria-label="Settings" title="Settings">
					<Icon name="gear" />
				</Button>
			</div>
		{/if}
	</div>
</header>

<style>
	.page-header {
		display: flex;
		/* Wraps only when the cluster's floor does not fit beside the wordmark (320 at a 32px root). */
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-md);
		padding: var(--step-8) var(--space-2xl) var(--space-sm);
	}
	.brand {
		display: inline-flex;
		align-items: center;
		gap: var(--space-sm);
		font-weight: 800;
		font-size: var(--ph-text-xl);
		margin: 0;
		line-height: inherit;
		min-height: var(--tap);
	}
	/* A zero basis and an explicit floor, so the wrap is decided by the smallest the cluster can be: the name's 4ch,
	   the identity button's padding, border and gap, the 22px dot, this gap, and the gear less its -10px margin.
	   shortcut: the sum restates the parts below; `sing-one-search-box`'s topbar probe catches it drifting. */
	.me-cluster {
		flex: 1 1 0;
		min-width: calc(4ch + 2 * var(--space-xs) + 2px + 2 * var(--space-sm) + 22px + var(--tap) - 10px);
		min-height: var(--tap);
		justify-content: flex-end;
		display: flex;
		align-items: center;
		gap: var(--space-sm);
		font-size: var(--ph-text-sm);
		color: var(--ink-dim);
	}
	.me-slot {
		min-width: 0;
		display: flex;
	}
	/* Button's `size` classes (rem) win over the variant's padding and gap; these are the values the floor sums. */
	.me-slot :global([data-slot='button']) {
		padding-inline: var(--space-xs);
		gap: var(--space-sm);
	}
	.gear-slot {
		margin-right: -10px;
		color: var(--ink-dim);
		display: flex;
	}
	/* The colour arrives as `--singer`, not interpolated into `background:`, so color-mix can derive the halo. */
	.me-dot {
		width: 22px;
		height: 22px;
		border-radius: 50%;
		flex: 0 0 auto;
		background: var(--singer);
		box-shadow: 0 0 0 3px color-mix(in srgb, var(--singer) 19%, transparent);
	}
	/* The one user-supplied width: truncated, with a 4ch floor so a first initial and the ellipsis stay. */
	.me-name {
		display: block;
		min-width: 4ch;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	/* A desktop column is most of the viewport wide, so the two ends share a hairline and read as one header. */
	@media (min-width: 768px) {
		.page-header {
			border-bottom: 1px solid var(--line);
			padding-bottom: var(--space-lg);
		}
	}
	/* A phone held sideways spends almost the whole height on chrome. After the desktop arm, so it wins on both. */
	@media (max-height: 480px) {
		.page-header {
			padding-block: var(--space-xs) var(--space-2xs);
		}
	}
</style>
