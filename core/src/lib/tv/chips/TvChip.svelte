<!-- C7 on the TV (SHARED §3, TV-09): first name only, each name its own <bdi> capped at 7.5 em then "…", never
  clipped; a duet is two overlapped avatars and "&". `lit` is the Ring in the singer colour, dimmed by the phase
  (TV-19); `arriving` is the Ring at full strength. shortcut: the arriving flicker (`flicker-tv`) is the `glow-flicker`
  extra's (TVS-10b), so at base the chip is simply lit and still. -->
<script lang="ts">
	import type { PersonView } from '$lib/party/types';
	import { t } from '$lib/copy/en-tv';
	import { personInitial, slotColour } from '$lib/components/enc/singer/singer';

	interface TvChipProps {
		person: PersonView;
		size: 'sm' | 'md' | 'lg';
		partner?: PersonView;
		showHost?: boolean;
		lit?: boolean;
		arriving?: boolean;
	}

	let { person, partner, size, showHost = false, lit = false, arriving = false }: TvChipProps = $props();
</script>

<span
	class="chip"
	data-size={size}
	data-lit={lit || arriving ? '' : undefined}
	data-arriving={arriving ? '' : undefined}
	data-duet={partner ? '' : undefined}
	style:--chip={slotColour(person.slot)}
>
	<!-- The avatars sit directly in the chip, beside the names their colours belong to (DS-06). -->
	<span class="avatar" aria-hidden="true" style:--a={slotColour(person.slot)}>{personInitial(person)}</span>
	{#if partner}
		<span class="avatar" aria-hidden="true" style:--a={slotColour(partner.slot)}>{personInitial(partner)}</span>
	{/if}
	<bdi class="name" data-tv-role="name">{person.firstName}</bdi>
	{#if partner}
		<span class="amp" aria-hidden="true">{t.tv.chip.and}</span>
		<bdi class="name" data-tv-role="name">{partner.firstName}</bdi>
	{/if}
	{#if showHost && person.isHost}<span class="host">{t.tv.chip.host}</span>{/if}
</span>

<style>
	.chip {
		--strength: var(--enc-phase-glow-strength, 1);
		display: inline-flex;
		flex: none;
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
	[data-size='lg'] {
		font-size: var(--enc-font-size-tv960-heading);
	}
	/* #4445: a duet capped by its row cuts both names evenly. Each name's track grows from 0 in step with the other's
	   until it holds its whole name, so a short name stays whole before a long one is cut ("Alex & An…"), and two
	   long ones keep the same width; flex shrinks by width, cutting the short one to "A..". */
	.chip[data-duet] {
		display: inline-grid;
		grid-auto-flow: column;
		grid-template-columns: auto auto minmax(0, max-content) auto minmax(0, max-content);
	}
	/* The Ring (04 §4.1): no blur; the phase dims the outline only, so the name stays at full contrast (TV-19). */
	.chip[data-lit] {
		border: var(--enc-border-tv-tube) solid var(--chip);
		outline: var(--enc-border-tv-hairline) solid
			color-mix(in srgb, var(--chip) calc(40% * var(--strength)), transparent);
		outline-offset: var(--enc-border-tv-tube);
	}
	.chip[data-arriving] {
		--strength: 1;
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
	[data-size='lg'] .avatar {
		inline-size: 2.5rem;
		block-size: 2.5rem;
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
