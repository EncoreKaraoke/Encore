<script lang="ts">
	// C7 Singer chip (02 C7): the slot colour always beside the name (DS-06).
	import type { Snippet } from 'svelte';
	import { t } from '$lib/copy';
	import type { PersonView } from '$lib/party/types';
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
</script>

<span
	class="chip {size}"
	class:away={person.away && !blank}
	class:blank={blank}
	class:truncate={truncate}
	style="--c: {slotColour(person.slot)}"
	data-slot={person.slot}
>
	<i aria-hidden="true">{blank ? '' : personInitial(person)}</i>
	<!-- Less text (lean G-01): a blank chip is the swatch alone, with no name to read: the field's label says it (#5195). -->
	{#if !blank}<span class="name">{name}</span>{/if}
	{#if person.away && !blank}<span class="away-word">{t.singer.away}</span>{/if}
	{#if showHost && person.isHost && !blank}<span class="host">{t.singer.host}</span>{/if}
	{@render children?.()}
</span>

<style>
	.chip {
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-xs);
		max-width: 100%;
		min-width: 0;
		padding: var(--enc-space-2xs) var(--enc-space-base) var(--enc-space-2xs) var(--enc-space-2xs);
		border-radius: var(--enc-radius-pill);
		border: var(--enc-border-line) solid var(--c);
		background: var(--enc-color-surface-base);
		color: var(--enc-color-text-primary);
		font-size: var(--enc-font-size-phone-label);
		font-weight: var(--enc-font-weight-semibold);
	}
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
		/* The circle keeps its size at 200 %, so the letter stops at most of it (#5387 nit 7). */
		font-size: min(var(--enc-font-size-phone-min), var(--av, var(--enc-size-avatar)) * 0.7);
		line-height: 1;
		font-style: normal;
		font-weight: var(--enc-font-weight-black);
	}
	.name {
		min-width: 0;
		white-space: nowrap;
	}
	.truncate .name {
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
	.sm i {
		--av: var(--enc-size-avatar-sm);
		width: var(--enc-size-avatar-sm);
		height: var(--enc-size-avatar-sm);
	}
	.lg {
		padding-right: var(--enc-space-xl);
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-title);
		font-weight: var(--enc-font-weight-bold);
		font-stretch: condensed;
		--enc-glow-color: var(--c);
		box-shadow: var(--enc-glow-md);
	}
	.lg i {
		width: var(--enc-size-avatar-lg);
		height: var(--enc-size-avatar-lg);
		font-size: min(var(--enc-font-size-phone-title), var(--enc-size-avatar-lg) * 0.7);
	}
	.away {
		border-style: dashed;
		border-color: var(--enc-color-border-strong);
		color: var(--enc-color-text-secondary);
	}
	.away i {
		background: transparent;
		border: var(--enc-border-tube) solid var(--c);
		color: var(--c);
	}
	/* Before a name is typed (R4A-24): your colour with an empty initial, ringed dashed, as the prototype's. */
	.blank {
		color: var(--enc-color-text-secondary);
	}
	.blank i {
		border: var(--enc-border-line) dashed var(--enc-color-text-on-neon);
	}
</style>
