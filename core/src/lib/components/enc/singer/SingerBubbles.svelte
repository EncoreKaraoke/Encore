<script lang="ts">
	// C7 bubble stack (02 C7): newest first, overlapped 12 %, then "+ n more" for everyone past `max`.
	import type { PersonView } from '$lib/party/types';
	import SingerBubble from './SingerBubble.svelte';

	interface SingerBubblesProps {
		people: PersonView[];
		/** "+ n more", from the caller's copy. */
		moreLabel: (n: number) => string;
		/** The real headcount when it is more than `people` holds. */
		count?: number;
		max?: number;
		size?: 'sm' | 'md' | 'lg';
	}

	let { people, moreLabel, count, max = 8, size = 'md' }: SingerBubblesProps = $props();

	const shown = $derived(people.slice(0, max));
	const more = $derived(Math.max(0, (count ?? people.length) - shown.length));
</script>

<span class="stack {size}">
	<ul>
		{#each shown as p (p.id)}<li><SingerBubble person={p} size={size} /></li>{/each}
	</ul>
	{#if more > 0}<span class="more">{moreLabel(more)}</span>{/if}
</span>

<style>
	.stack {
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-xs);
		max-width: 100%;
		--d: var(--enc-size-avatar);
	}
	.sm {
		--d: var(--enc-size-avatar-sm);
	}
	.lg {
		--d: var(--enc-size-avatar-lg);
	}
	ul {
		display: flex;
		margin: 0;
		padding: 0;
		list-style: none;
		min-width: 0;
	}
	li + li {
		margin-left: calc(var(--d) * -0.12);
	}
	/* Overlapped bubbles keep apart by a ring in the page colour; a bubble on its own has none, as C7 and the
	   prototype draw it (C-24's line rows and now card). */
	li:not(:only-child) :global(.bubble) {
		box-shadow: 0 0 0 var(--enc-border-tube) var(--enc-color-bg);
	}
	.more {
		flex: none;
		white-space: nowrap;
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
		font-weight: var(--enc-font-weight-semibold);
	}
</style>
