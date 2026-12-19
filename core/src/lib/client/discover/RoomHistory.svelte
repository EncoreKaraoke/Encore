<!-- #2881: The room loves' head, all time: how many songs were sung here, the last 12 weeks as columns, and the top
  artists with a bar each. Drawn only from HISTORY_MIN plays; no helper copy. `fold` (a phone, #4918): one tappable
  line, the count, that opens to the rest, so See all's chips and first Add stay on the first screen (G-07-AT-01). -->
<script lang="ts">
	import { t } from '$lib/copy';
	import type { RoomHistory } from '$lib/party/phone-view';
	import Columns from '$lib/components/enc/columns/Columns.svelte';

	let { history, fold = false }: { history: RoomHistory; fold?: boolean } = $props();
	const h = t.browse.history;

	const n = $derived(history.weeks.length);
	const cols = $derived(history.weeks.map((w, i) => ({ key: String(i), solid: w })));
	const label = $derived(`${h.weeks}. ${history.weeks.map((w, i) => h.week(n - 1 - i, w)).join('; ')}`);
	const top = $derived(history.artists[0]?.sings || 1);
</script>

{#snippet rest()}
	<div class="weeks">
		<Columns cols={cols} label={label} />
		<div class="ends" aria-hidden="true"><span>{h.ago}</span><span>{h.now}</span></div>
	</div>
	{#if history.artists.length}
		<h2>{h.artists}</h2>
		<ol class="artists">
			{#each history.artists as a (a.name)}
				<li>
					<span class="name">{a.name}</span>
					<span class="track" aria-hidden="true"
						><span class="bar" style:inline-size="{((a.sings / top) * 100).toFixed(1)}%"></span></span
					>
					<span class="n">{a.sings}</span>
				</li>
			{/each}
		</ol>
	{/if}
{/snippet}

{#if fold}
	<details class="hist fold" data-region="room-history">
		<summary><span class="sung">{h.sung(history.sung)}</span><span class="chev" aria-hidden="true"></span></summary>
		{@render rest()}
	</details>
{:else}
	<section class="hist" data-region="room-history">
		<p class="sung">{h.sung(history.sung)}</p>
		{@render rest()}
	</section>
{/if}

<style>
	/* The prototype's `.empty` plate, as G-13's: sunken, a hairline round it. */
	.hist {
		display: grid;
		gap: var(--enc-space-sm);
		padding: var(--enc-space-md);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-sunken);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		min-width: 0;
	}
	.sung {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-stretch: condensed;
		font-size: var(--enc-font-size-phone-title);
		line-height: var(--enc-font-line-height-tight);
		font-variant-numeric: tabular-nums;
	}
	/* Folded, the count is one line the size of a row's text, a tap target that opens the rest under it. */
	.fold {
		padding-block: 0;
	}
	.fold summary {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--enc-space-sm);
		min-block-size: var(--enc-size-tap);
		cursor: pointer;
		list-style: none;
	}
	.fold summary::-webkit-details-marker {
		display: none;
	}
	.fold summary:focus-visible {
		outline: var(--enc-border-tube-pressed) solid var(--enc-color-accent-focus);
		outline-offset: var(--enc-border-focus-offset);
		border-radius: var(--enc-radius-xs);
	}
	.fold .sung {
		font-size: var(--enc-font-size-phone-body);
	}
	.fold[open] {
		padding-block-end: var(--enc-space-md);
	}
	.chev {
		inline-size: var(--enc-space-xs);
		block-size: var(--enc-space-xs);
		border-inline-end: var(--enc-border-line) solid currentColor;
		border-block-end: var(--enc-border-line) solid currentColor;
		transform: rotate(45deg);
		color: var(--enc-color-text-secondary);
	}
	.fold[open] .chev {
		transform: rotate(-135deg);
	}
	/* Shorter than A-23's, so The room loves' songs still start on the first screen. */
	.weeks {
		--cols-h: calc(var(--enc-size-tile) * 0.5);
		display: grid;
		gap: var(--enc-space-2xs);
	}
	.ends {
		display: flex;
		justify-content: space-between;
		gap: var(--enc-space-sm);
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-min);
	}
	h2 {
		margin: var(--enc-space-xs) 0 0;
		font-size: var(--enc-font-size-phone-small);
		font-weight: var(--enc-font-weight-semibold);
		color: var(--enc-color-text-secondary);
	}
	.artists {
		display: grid;
		gap: var(--enc-space-2xs);
		margin: 0;
		padding: 0;
		list-style: none;
		font-size: var(--enc-font-size-phone-small);
	}
	/* One line an artist: the name, its bar, the count; the names take one width so the bars start together. */
	.artists li {
		display: grid;
		grid-template-columns: minmax(0, 3fr) minmax(0, 2fr) minmax(2ch, auto);
		gap: var(--enc-space-sm);
		align-items: center;
	}
	.name {
		overflow-wrap: anywhere;
	}
	.n {
		color: var(--enc-color-text-secondary);
		font-variant-numeric: tabular-nums;
		text-align: end;
	}
	.bar {
		display: block;
		block-size: var(--enc-space-xs);
		border-radius: var(--enc-radius-xs);
		background: var(--enc-color-accent-add);
	}
</style>
