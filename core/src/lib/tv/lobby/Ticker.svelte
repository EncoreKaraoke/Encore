<!-- T-02's ticker (R4C-06 "never static", T-02 AT-7, #3855): the night's facts the server sends (`tvTickerOf`), one
  card at a time on the rotation clock's slot `b`, so it never changes in the same tick as the ideas. With no facts
  there is no card at all. -->
<script lang="ts">
	import type { TvSnapshot, TvTicker } from '$lib/contract';
	import { t } from '$lib/copy/en-tv';
	import Clap from '$lib/components/enc/icons/Clap.svelte';
	import Music from '$lib/components/enc/icons/Music.svelte';
	import People from '$lib/components/enc/icons/People.svelte';
	import TvChip from '../chips/TvChip.svelte';
	import { personOf } from '../person';
	import Rotator from './Rotator.svelte';

	let { facts, people, onturn }: { facts: readonly TvTicker[]; people: TvSnapshot['people']; onturn?: () => void } =
		$props();
</script>

<Rotator count={facts.length} slot="b" onturn={onturn}>
	{#snippet child(k)}
		{@const f = facts[k]!}
		<div class="card" data-ticker={f.key} class:hot={f.key === 'loudest'}>
			{#if f.key === 'loudest'}
				{@const [b, song, dash, count] = t.tv.t02.ticker.loudest(f.title, f.cheers)}
				<Clap class="big-icon" aria-hidden="true" />
				<p class="loud">
					<span class="lead"><strong>{b}</strong>{song}</span><span class="count">{dash}<strong>{count}</strong></span>
				</p>
			{:else if f.key === 'newest'}
				{@const who = personOf(people, f.by.singerId)}
				<People class="big-icon" aria-hidden="true" />
				<p class="dim">{t.tv.t02.ticker.newest}</p>
				{#if who}<TvChip person={who} size="sm" />{/if}
			{:else}
				{@const [b, rest] = t.tv.t02.ticker.last(f.title)}
				<Music class="big-icon" aria-hidden="true" />
				<p><span class="dim">{b}</span>{rest}</p>
			{/if}
		</div>
	{/snippet}
</Rotator>

<style>
	.card {
		display: flex;
		align-items: center;
		gap: var(--enc-space-md);
		min-width: 0;
		padding: var(--enc-space-sm) var(--enc-space-lg);
		border-radius: var(--enc-radius-tv-row);
		background: var(--enc-color-surface-base);
		box-shadow: inset 0 0 0 0.0625rem var(--enc-color-border-subtle);
		font-size: var(--enc-font-size-tv960-body);
	}
	.hot {
		box-shadow: inset 0 0 0 0.125rem var(--enc-color-accent-cheer);
	}
	/* Two lines, then "..." (the phase card's clamp), so a long title never runs out of the column. */
	p {
		display: -webkit-box;
		margin: 0;
		min-width: 0;
		overflow: hidden;
		overflow-wrap: anywhere;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
	}
	strong {
		font-weight: 700;
	}
	/* #4218: the count (the prototype's `.num`) is never cut or parted. "Loudest: {song}" is one line, the song cut
	   with "...", and "- 9 cheers" sits beside it or on the line under it. */
	.loud {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		column-gap: 0.25em;
	}
	.lead {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.count {
		flex: none;
		white-space: nowrap;
	}
	.dim {
		color: var(--enc-color-text-secondary);
	}
	.card :global(.big-icon) {
		flex: none;
		width: 2.125rem;
		height: 2.125rem;
	}
</style>
