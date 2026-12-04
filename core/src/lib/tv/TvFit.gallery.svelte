<!-- The measured fit (ENC-TVF-005, SHARED §5, 04 §3): a Who's here row of 20 names with the host chip kept last, fit
  once per change by `watchFit`, TV frame only (DL-BLD-08). -->
<script module lang="ts">
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'TV-fit', title: 'TV measured fit', surfaces: ['tv'] };
</script>

<script lang="ts">
	import { onMount } from 'svelte';
	import type { Slot } from '$lib/contract';
	import { t } from '$lib/copy/en-tv';
	import { slotColour } from '$lib/components/enc/singer/singer';
	import { fitRow, watchFit } from './fit';

	// crowd20's first names, newest first (party.js), the oldest hidden first.
	const NAMES = [
		'Valerie',
		'Theo',
		'Jo',
		'Priya',
		'Sam',
		'Ruth',
		'Mia',
		'Zoe',
		'Ana',
		'Lee',
		'Kim',
		'Raj',
		'Noor',
		'Eli',
		'Ivy',
		'Omar',
		'Bea',
		'Finn',
		'Gus',
		'Hana'
	];
	let row: HTMLElement;
	let more: HTMLElement;
	let host: HTMLElement;
	let items: HTMLElement[] = $state([]);

	onMount(() => {
		const w = watchFit(row, () => fitRow(row, { items, more, total: NAMES.length, keep: host }));
		return w.stop;
	});
</script>

<div class="frame">
	<p class="label">{`Who's here - ${NAMES.length}`}</p>
	<div class="row" data-fit-row bind:this={row}>
		{#each NAMES as n, i (n)}
			<span class="chip" data-fit-item bind:this={items[i]} style:--c={slotColour(((i % 10) + 1) as Slot)}
				><i aria-hidden="true">{n[0]}</i>{n}</span
			>
		{/each}
		<span class="more" data-fit-more bind:this={more}></span>
		<span class="host" data-fit-keep bind:this={host}>{t.tv.host.is('Alex').join('')}</span>
	</div>
</div>

<style>
	.frame {
		display: grid;
		gap: var(--enc-space-xs);
		padding: var(--enc-size-tv-safe-y) var(--enc-size-tv-safe-x);
	}
	.label {
		margin: 0;
		font-size: var(--enc-font-size-tv960-secondary);
		color: var(--enc-color-text-secondary);
	}
	/* One line: the fit hides whole chips, never wraps or shrinks them (TV-10). */
	.row {
		display: flex;
		flex-wrap: nowrap;
		align-items: center;
		gap: var(--enc-space-xs);
		overflow: hidden;
		min-width: 0;
	}
	.chip {
		display: inline-flex;
		flex: none;
		align-items: center;
		gap: var(--enc-space-xs);
		padding: var(--enc-space-3xs) var(--enc-space-md) var(--enc-space-3xs) var(--enc-space-3xs);
		border-radius: var(--enc-radius-tv-pill);
		background: var(--enc-color-surface-base);
		font-size: var(--enc-font-size-tv960-name);
		white-space: nowrap;
	}
	/* The fit sets `hidden`, which a styled `display` would override; :global because no markup carries it. */
	.row > :global([hidden]) {
		display: none;
	}
	i {
		display: inline-grid;
		place-items: center;
		inline-size: 2rem;
		block-size: 2rem;
		border-radius: var(--enc-radius-tv-pill);
		background: var(--c);
		color: var(--enc-color-text-on-neon);
		font-style: normal;
		font-size: var(--enc-font-size-tv960-secondary);
	}
	.more,
	.host {
		flex: none;
		font-size: var(--enc-font-size-tv960-secondary);
		white-space: nowrap;
		color: var(--enc-color-text-secondary);
	}
	.host {
		margin-inline-start: auto;
	}
</style>
