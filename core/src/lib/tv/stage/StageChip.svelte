<!-- shortcut: stands in for the TV chip (02 C7 TvChipProps; src/lib/tv/chips/TvChip.svelte, not built yet). These are
     the props the stage passes, typed exactly as TvChipProps types them, so swapping the import is the whole change. -->
<script lang="ts">
	import type { PersonView } from '$lib/party/types';
	import { personInitial, slotColour } from '$lib/components/enc/singer/singer';

	interface TvChipProps {
		person: PersonView;
		size: 'sm' | 'md' | 'lg';
		partner?: PersonView;
		lit?: boolean;
	}

	let { person, partner, size, lit = false }: TvChipProps = $props();
</script>

<span class="chip" data-size={size} data-lit={lit ? '' : undefined} style:--chip={slotColour(person.slot)}>
	<!-- The avatars sit directly in the chip, beside the names their colours belong to (DS-06). -->
	<span class="avatar" aria-hidden="true" style:--a={slotColour(person.slot)}>{personInitial(person)}</span>
	{#if partner}
		<span class="avatar" aria-hidden="true" style:--a={slotColour(partner.slot)}>{personInitial(partner)}</span>
	{/if}
	<bdi class="name">{person.firstName}</bdi>
	{#if partner}
		<span class="amp" aria-hidden="true">&amp;</span>
		<bdi class="name">{partner.firstName}</bdi>
	{/if}
</span>

<style>
	.chip {
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-xs);
		min-width: 0;
		padding: var(--enc-space-3xs) var(--enc-space-md) var(--enc-space-3xs) var(--enc-space-3xs);
		border: var(--enc-border-tv-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-tv-pill);
		background: var(--enc-color-surface-base);
		color: var(--enc-color-text-primary);
		font-family: var(--enc-font-family-body);
		font-size: var(--enc-font-size-tv960-name);
		font-weight: var(--enc-font-weight-semibold);
		line-height: 1.2;
		white-space: nowrap;
	}
	/* The Ring (04 §4.1): no blur, dimmed per phase by opacity of the outline only. */
	.chip[data-lit] {
		border: var(--enc-border-tv-tube) solid var(--chip);
		outline: var(--enc-border-tv-hairline) solid color-mix(in srgb, var(--chip) 40%, transparent);
		outline-offset: var(--enc-border-tv-tube);
	}
	.avatar {
		flex: none;
		display: inline-grid;
		place-items: center;
		inline-size: 2rem;
		block-size: 2rem;
		border-radius: var(--enc-radius-tv-pill);
		background: var(--a);
		color: var(--enc-color-text-on-neon);
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-tv960-secondary);
		font-weight: var(--enc-font-weight-black);
	}
	/* Overlapped by half the chip's gap again, as the duet avatars were in their own row. */
	.avatar + .avatar {
		margin-inline-start: calc(-1 * var(--enc-space-xs) - 0.5rem);
	}
	[data-size='sm'] .avatar {
		inline-size: 1.75rem;
		block-size: 1.75rem;
	}
	.name {
		min-width: 0;
		max-width: 7.5em;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.amp {
		color: var(--enc-color-text-secondary);
	}
</style>
