<script lang="ts">
	// C7 Singer chip (02 C7): the slot colour always beside the name (DS-06).
	import type { Snippet } from 'svelte';
	import { t } from '$lib/copy';
	import type { PersonView } from '$lib/party/types';
	import Chip from '../chip/Chip.svelte';
	import { personInitial, slotColour } from './singer';

	interface SingerChipProps {
		person: PersonView;
		size: 'sm' | 'md' | 'lg';
		you?: boolean;
		showHost?: boolean;
		truncate?: boolean;
		blank?: boolean;
		/** Tags inside the chip, after the name (A-17's ADMIN, as the prototype's `chip(id, tags)`). */
		children?: Snippet;
	}

	let {
		person,
		size,
		you = false,
		showHost = false,
		truncate = false,
		blank = false,
		children
	}: SingerChipProps = $props();

	const name = $derived(you ? t.singer.you : person.name);
	const away = $derived(person.away && !blank);
	const colour = $derived(slotColour(person.slot));
</script>

<!-- The classes are the ones screens place the chip by (`.chip.lg`). -->
<Chip
	surface="phone"
	size={size}
	ring={colour}
	dashed={away}
	muted={blank}
	class={[size, { away, blank, truncate }]}
	style="--c: {colour}"
	data-slot={person.slot}
>
	<i aria-hidden="true">{blank ? '' : personInitial(person)}</i>
	<!-- Less text (lean G-01): a blank chip is the swatch alone, with no name to read: the field's label says it (#5195). -->
	{#if !blank}<span class="name">{name}</span>{/if}
	{#if away}<span class="away-word">{t.singer.away}</span>{/if}
	{#if showHost && person.isHost && !blank}<span class="host">{t.singer.host}</span>{/if}
	{@render children?.()}
</Chip>

<style>
	i {
		flex: none;
		width: var(--enc-size-avatar);
		height: var(--enc-size-avatar);
		display: grid;
		place-items: center;
		border-radius: 50%;
		background: var(--c);
		color: var(--enc-color-text-on-neon);
		font-family: var(--enc-font-family-sign);
		/* The letter stops at most of the circle (#5387 nit 7). */
		font-size: min(var(--enc-font-size-phone-min), var(--av, var(--enc-size-avatar)) * 0.7);
		line-height: 1;
		font-style: normal;
		font-weight: var(--enc-font-weight-black);
	}
	.name {
		min-width: 0;
		white-space: nowrap;
	}
	:global(.chip.truncate) .name {
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.away-word {
		flex: none;
		white-space: nowrap;
	}
	.away-word::before {
		content: '· ';
	}
	.host {
		flex: none;
		padding: 0 var(--enc-space-2xs);
		border-radius: var(--enc-radius-xs);
		background: var(--enc-color-accent-cheer);
		color: var(--enc-color-text-on-neon);
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-min);
		font-weight: var(--enc-font-weight-black);
		letter-spacing: var(--enc-font-tracking-caps);
		text-transform: uppercase;
	}
	:global(.chip.sm) i {
		--av: var(--enc-size-avatar-sm);
		width: var(--enc-size-avatar-sm);
		height: var(--enc-size-avatar-sm);
	}
	:global(.chip.lg) i {
		width: var(--enc-size-avatar-lg);
		height: var(--enc-size-avatar-lg);
		font-size: min(var(--enc-font-size-phone-title), var(--enc-size-avatar-lg) * 0.7);
	}
	:global(.chip.away) i {
		background: transparent;
		border: var(--enc-border-tube) solid var(--c);
		color: var(--c);
	}
	/* Before a name is typed (R4A-24): your colour with an empty initial, ringed dashed, as the prototype's. */
	:global(.chip.blank) i {
		border: var(--enc-border-line) dashed var(--enc-color-text-on-neon);
	}
</style>
