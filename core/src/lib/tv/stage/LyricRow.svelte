<!-- C11 LyricRow: the TV-20 DOM, built once per line. The sung colour is a pre-coloured duplicate revealed by a
     translateX clip (TV-21); here `sung` sets it statically, the engine (ENC-TVF-010) animates it. -->
<script lang="ts">
	import { t } from '$lib/copy/en-tv';
	import Duet from '$lib/components/enc/icons/Duet.svelte';
	import type { PersonView } from '$lib/party/types';
	import StageChip from './StageChip.svelte';
	import type { BuiltLine, LineRole } from './types';

	let {
		line,
		role,
		singer,
		partner = null,
		sung = 0
	}: {
		line: BuiltLine;
		role: LineRole;
		singer: PersonView;
		partner?: PersonView | null;
		/** 0..1 of the line sung, for a still frame of the current line. */
		sung?: number;
	} = $props();

	const by = $derived(line.part === 'a' ? singer : line.part === 'b' ? partner : null);
	const colour = $derived(by ? `var(--enc-color-singer-${by.slot})` : 'var(--enc-color-accent-primary)');
	// Each row's share of the line, so a two-row line wipes its first row, then its second.
	const rowSung = (i: number) => Math.min(1, Math.max(0, sung * line.rows.length - i));
</script>

<p class="ly" data-role={role} data-part={line.part ?? undefined} style:--sung={colour}>
	{#if line.part === 'both'}
		<span class="label both"><Duet /><span>{t.tv.t04.both}</span></span>
	{:else if by}
		<span class="label"><StageChip person={by} size="sm" /></span>
	{/if}
	<span class="text">
		{#each line.rows as row, i (i)}
			<span class="row">
				<span class="ly-base">{row}</span>
				<span
					class="ly-wipe"
					aria-hidden="true"
					data-clip-ok
					style:transform={`translateX(${(rowSung(i) - 1) * 100}%)`}
				>
					<span class="ly-fill" style:transform={`translateX(${(1 - rowSung(i)) * 100}%)`}>{row}</span>
				</span>
			</span>
		{/each}
	</span>
</p>

<style>
	/* TV-70: no text-shadow or filter on any lyric row; contrast is solid colour on the dark scene. */
	.ly {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		column-gap: var(--enc-space-md);
		align-items: start;
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-size: var(--enc-font-size-tv960-lyric-dim);
		line-height: 1.15;
		color: var(--enc-color-text-dim);
	}
	.ly[data-role='cur'] {
		font-size: var(--enc-font-size-tv960-lyric);
		color: var(--enc-color-text-primary);
	}
	.text {
		grid-column: 2;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		min-width: 0;
	}
	.ly:not(:has(.label)) .text {
		grid-column: 1 / -1;
	}
	.row {
		position: relative;
		white-space: nowrap;
	}
	/* Set by the stage's fit (TV-08): a too-wide row steps down to the dim size, and only then wraps. */
	.ly:global([data-step]) {
		font-size: var(--enc-font-size-tv960-lyric-dim);
	}
	.ly:global([data-step='wrap']) .row {
		white-space: normal;
		overflow-wrap: anywhere;
	}
	.ly-wipe {
		position: absolute;
		inset: 0;
		overflow: hidden;
	}
	.ly-fill {
		display: block;
		color: var(--sung);
	}
	.ly:not([data-role='cur']) .ly-wipe {
		visibility: hidden;
	}
	.label {
		grid-column: 1;
		display: inline-flex;
		align-items: center;
		align-self: center;
	}
	.both {
		gap: var(--enc-space-2xs);
		padding: var(--enc-space-3xs) var(--enc-space-md);
		border-radius: var(--enc-radius-tv-pill);
		background: var(--enc-color-accent-add);
		color: var(--enc-color-text-on-neon);
		font-family: var(--enc-font-family-body);
		font-size: var(--enc-font-size-tv960-name);
		font-weight: var(--enc-font-weight-semibold);
	}
</style>
