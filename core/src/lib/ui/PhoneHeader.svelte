<script lang="ts">
	// The header on Songs and the Queue: the wordmark and your avatar, which opens You (#1475). Pages wear PageHeader.
	// See docs/FRONTEND.md#the-phone-header.
	import Icon from '$lib/ui/Icon.svelte';
	import { Button } from '$lib/components/ui/button';
	import type { PublicSinger } from '$lib/contract';

	let {
		me,
		title = 'Encore',
		back = false
	}: {
		/** Who this phone is, once the room has said; null draws the row with its right-hand end empty. */
		me: PublicSinger | null;
		/** The route's one h1. The wordmark is drawn once and named by it: "Encore" on Songs, the page's name elsewhere. */
		title?: string;
		/** A way back to Songs, for a page with no tab bar under it to get there (/queue). */
		back?: boolean;
	} = $props();
</script>

<header class="page-header">
	{#if back}
		<Button variant="ghost" size="icon" href="/" aria-label="Back to Songs" class="back"
			><Icon name="arrow-left" /></Button
		>
	{/if}
	<p class="brand" aria-hidden="true"><Icon name="mic" /> <span class="grad-text">Encore</span></p>
	<h1 class="vh">{title}</h1>
	<!-- Always rendered, so its floor is reserved from the first frame and your avatar arriving moves nothing. -->
	<div class="me-cluster">
		{#if me}
			<!-- The name rides in the label, and in a hidden `.me-name` the page's own readers find by class. -->
			<Button variant="ghost" size="icon" href="/settings/you" aria-label="You: {me.displayName}">
				<span class="me-name" hidden>{me.displayName}</span>
				<span class="avatar" style="--singer:{me.color};" aria-hidden="true"
					>{[...me.displayName.trim()][0] ?? '?'}</span
				>
			</Button>
		{/if}
	</div>
</header>

<style>
	.page-header {
		display: flex;
		align-items: center;
		gap: var(--space-md);
		padding: var(--step-8) var(--space-2xl) var(--space-sm);
	}
	/* The icon button's own inset, so the chevron lines up with the column's edge. */
	.page-header :global(.back) {
		margin-left: -10px;
		margin-right: calc(-1 * var(--space-md));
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
	.me-cluster {
		flex: 1;
		min-height: var(--tap);
		display: flex;
		justify-content: flex-end;
		align-items: center;
		/* The icon button's own inset, so the avatar's edge lines up with the column's. */
		margin-right: -10px;
	}
	/* Your colour, your initial, and a ring of your colour round it, as the TV rings a guest (#1503), so it reads as
	   "me". The colour arrives as `--singer`; the ground-coloured gap is what makes the ring a ring. */
	.avatar {
		display: grid;
		place-items: center;
		width: 32px;
		height: 32px;
		border-radius: 50%;
		background: var(--singer);
		box-shadow:
			0 0 0 2px var(--role-ground),
			0 0 0 4px var(--singer);
		color: var(--role-ground);
		font-weight: 800;
		font-size: var(--ph-text-sm);
		text-transform: uppercase;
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
