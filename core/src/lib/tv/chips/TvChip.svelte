<!-- C7 on the TV (SHARED §3, TV-09): first name only, each name its own <bdi> capped at 7.5 em then "…", never
  clipped; a duet is two overlapped avatars and "&". `lit` is the Ring in the singer colour, dimmed by the phase
  (TV-19); `arriving` is the Ring at full strength. shortcut: the arriving flicker (`flicker-tv`) is the `glow-flicker`
  extra's (TVS-10b), so at base the chip is simply lit and still. -->
<script lang="ts">
	import type { PersonView } from '$lib/party/types';
	import { t } from '$lib/copy/en-tv';
	import { slotColour } from '$lib/components/enc/singer/singer';
	import Avatar from '$lib/components/enc/avatar/Avatar.svelte';
	import Chip from '$lib/components/enc/chip/Chip.svelte';

	interface TvChipProps {
		person: PersonView;
		size: 'sm' | 'md' | 'lg';
		partner?: PersonView;
		showHost?: boolean;
		lit?: boolean;
		arriving?: boolean;
	}

	let { person, partner, size, showHost = false, lit = false, arriving = false }: TvChipProps = $props();
	const DISC = { sm: '1.75rem', md: '2rem', lg: '2.5rem' };
</script>

<Chip
	surface="tv"
	size={size === 'lg' ? 'lg' : 'md'}
	ring={lit || arriving ? slotColour(person.slot) : undefined}
	full={arriving}
	class="tv-chip"
	data-lit={lit || arriving ? '' : undefined}
	data-arriving={arriving ? '' : undefined}
	data-duet={partner ? '' : undefined}
>
	<!-- The avatars sit directly in the chip, beside the names their colours belong to (DS-06). -->
	<Avatar aria-hidden="true" person={person} size={DISC[size]} text="var(--enc-font-size-tv960-secondary)" />
	{#if partner}
		<Avatar aria-hidden="true" person={partner} size={DISC[size]} text="var(--enc-font-size-tv960-secondary)" />
	{/if}
	<bdi class="name" data-tv-role="name">{person.firstName}</bdi>
	{#if partner}
		<span class="amp" aria-hidden="true">{t.tv.chip.and}</span>
		<bdi class="name" data-tv-role="name">{partner.firstName}</bdi>
	{/if}
	{#if showHost && person.isHost}<span class="host">{t.tv.chip.host}</span>{/if}
</Chip>

<style>
	:global(.chip.tv-chip) {
		flex: none;
		min-width: 0;
	}
	/* #4445: a duet capped by its row cuts both names evenly. Each name's track grows from 0 in step with the other's
	   until it holds its whole name, so a short name stays whole before a long one is cut ("Alex & An…"), and two
	   long ones keep the same width; flex shrinks by width, cutting the short one to "A..". */
	:global(.chip.tv-chip[data-duet]) {
		display: inline-grid;
		grid-auto-flow: column;
		grid-template-columns: auto auto minmax(0, max-content) auto minmax(0, max-content);
	}
	/* Overlapped by half the chip's gap again, as the duet avatars were in their own row. */
	:global(.chip.tv-chip .avatar + .avatar) {
		margin-inline-start: calc(-1 * var(--enc-space-xs) - 0.5rem);
	}
	/* TV-09: 7.5 em of the name's own size (180 px on a 24 px chip), then "…"; never clipped mid-glyph. */
	.name {
		min-width: 0;
		max-width: 7.5em;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.amp {
		color: var(--enc-color-text-secondary);
	}
	.host {
		flex: none;
		padding: 0 var(--enc-space-xs);
		border-radius: var(--enc-radius-tv-pill);
		background: var(--enc-color-accent-cheer);
		color: var(--enc-color-text-on-neon);
		font-size: var(--enc-font-size-tv960-secondary);
		font-weight: var(--enc-font-weight-black);
	}
</style>
