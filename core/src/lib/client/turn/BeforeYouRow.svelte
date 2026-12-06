<!-- G-22 §3 row 3: one read-only row of "Before you". The place (or, on the song on stage, a mic and "Now singing"
  for screen readers), the title in full, and its singer or "A + B". A row of yours carries the YOU tag. C6 LineRow
  needs edit callbacks and shows ⋯ and the grip, so these rows are the screen's own. -->
<script lang="ts">
	import { t } from '$lib/copy';
	import type { PersonView } from '$lib/party/types';
	import SingerBubble from '$lib/components/enc/singer/SingerBubble.svelte';
	import Mic from '$lib/components/enc/icons/Mic.svelte';

	interface Props {
		/** null on the song on stage. */
		place: number | null;
		title: string;
		singer: PersonView;
		partner: PersonView | null;
		mine: boolean;
	}
	let { place, title, singer, partner, mine }: Props = $props();
</script>

<div class="row" class:now={place === null}>
	<span class="place">
		{#if place === null}<Mic aria-hidden="true" /><span class="vh">{t.turn.waiting.nowSinging}</span>{:else}{place}{/if}
	</span>
	<span class="words">
		<span class="title">{title}</span>
		<span class="who">
			<SingerBubble person={singer} size="sm" /><span class="name">{singer.firstName}</span>
			{#if partner}<span aria-hidden="true">+</span><SingerBubble person={partner} size="sm" /><span class="name"
					>{partner.firstName}</span
				>{/if}
			{#if mine}<span class="you">{t.turn.waiting.you}</span>{/if}
		</span>
	</span>
</div>

<style>
	.row {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-row);
		padding: var(--enc-space-2xs) var(--enc-space-3xs) var(--enc-space-2xs) var(--enc-space-sm);
		border: var(--enc-border-hairline) solid transparent;
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-surface-base);
	}
	/* The song on stage: the mic in pink, the row's border lit. */
	.now {
		border-color: var(--enc-color-accent-primary);
		--enc-glow-color: var(--enc-color-accent-primary);
		box-shadow: var(--enc-glow-sm);
	}
	.place {
		flex: none;
		width: var(--enc-size-avatar);
		display: grid;
		place-items: center;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-black);
		font-size: var(--enc-font-size-phone-title);
		font-variant-numeric: tabular-nums;
		color: var(--enc-color-text-secondary);
	}
	.place :global(svg) {
		width: var(--enc-size-icon);
		height: var(--enc-size-icon);
		color: var(--enc-color-accent-primary);
		/* The prototype's `.qi .pl svg`: the mic glows as the row's tube does. */
		filter: drop-shadow(0 0 var(--enc-glow-blur-tube) var(--enc-color-accent-primary));
	}
	/* The prototype's `.qi .tx`: the title over the singers, with no gap. */
	.words {
		display: grid;
		min-width: 0;
	}
	.title {
		font-weight: var(--enc-font-weight-bold);
		overflow-wrap: anywhere;
	}
	.who {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-2xs);
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.name {
		font-weight: var(--enc-font-weight-semibold);
		color: var(--enc-color-text-primary);
		overflow-wrap: anywhere;
	}
	.you {
		font-size: var(--enc-font-size-phone-min);
		font-weight: var(--enc-font-weight-bold);
		color: var(--enc-color-accent-add);
	}
	@media (min-width: 64em) {
		.you {
			display: none;
		}
	}
</style>
