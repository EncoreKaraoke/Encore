<!-- SHARED LineCard + LineRow (C6 on the TV, read-only): the title, then up to `maxRows` rows keyed by turn (a reorder
  moves rows, AR-14), each one line, its number, the chip (a duet shows both), "·" and the song, cut first with "…"
  (DL-BLD-74); "Picking another song" for a picking turn and the quiet On hold tag for a held one. The column
  fit (T-02's right column) folds rows from the bottom into "+ n more". -->
<script lang="ts">
	import type { TvSnapshot, TvTurn } from '$lib/contract';
	import { t } from '$lib/copy/en-tv';
	import TvChip from '../chips/TvChip.svelte';
	import { personOf } from '../notices/queue';

	let {
		turns,
		more,
		title,
		maxRows,
		people
	}: { turns: readonly TvTurn[]; more: number; title: string; maxRows: number; people: TvSnapshot['people'] } =
		$props();

	const rows = $derived(turns.slice(0, maxRows));
	const rest = $derived(turns.length - rows.length + more);
</script>

<section class="card" data-line-card>
	<h2 class="title">{title}</h2>
	<ol class="rows">
		{#each rows as turn, i (turn.id)}
			{@const singer = personOf(turn.singer.singerId, people)}
			{@const partner = turn.partner ? personOf(turn.partner.singerId, people) : undefined}
			<li class="row" data-line-row data-status={turn.status}>
				<span class="n" aria-hidden="true">{i + 1}</span>
				{#if singer}<TvChip person={singer} partner={partner} size="sm" />{/if}
				<span class="song">
					{#if turn.status === 'picking'}
						<em>{t.tv.line.picking}</em>
					{:else}
						<bdi>{turn.song?.title ?? ''}</bdi>
					{/if}
				</span>
				<!-- Beside the song, not in it: the song is cut first and the tag stays whole. -->
				{#if turn.status === 'held'}<span class="held" data-held>{t.tv.line.onHold}</span>{/if}
			</li>
		{/each}
	</ol>
	<p class="more" data-line-more hidden={rest <= 0}>{rest > 0 ? t.tv.t02.more(rest) : ''}</p>
</section>

<style>
	.card {
		display: flex;
		flex-direction: column;
		gap: var(--enc-space-2xs);
		padding: var(--enc-space-sm) var(--enc-space-lg);
		border-radius: var(--enc-radius-tv-row);
		background: var(--enc-color-surface-base);
		box-shadow: inset 0 0 0 0.0625rem var(--enc-color-border-subtle);
		contain: layout paint;
	}
	.title {
		margin: 0;
		font-size: var(--enc-font-size-tv960-name);
		font-weight: 700;
	}
	.rows {
		display: flex;
		flex-direction: column;
		gap: var(--enc-space-2xs);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	/* DL-BLD-74 (#3736): every row is one line, "{n} {name} · {song}", so every row is one height and nothing sits
	   under the number. The song is cut first, with "…". */
	.row {
		display: flex;
		align-items: center;
		gap: var(--enc-space-md);
		min-width: 0;
		overflow: hidden;
	}
	/* Only once the song is gone does the chip give way, its names cut with "…" (TvChip's `.name`): a floor here
	   would push a short name's On hold out of the row at 1.3. */
	.rows .row > :global(.chip) {
		flex: 0 1 auto;
	}
	.n {
		flex: none;
		width: 1.625rem;
		text-align: end;
		font-size: var(--enc-font-size-tv960-heading);
		font-variant-numeric: tabular-nums;
		color: var(--enc-color-text-secondary);
	}
	.song {
		display: flex;
		/* Its own width, then it shrinks long before the chip (1000 to 1), so the song is cut first. */
		flex: 0 1000 auto;
		align-items: center;
		gap: var(--enc-space-xs);
		min-width: 0;
		overflow: hidden;
		font-size: var(--enc-font-size-tv960-body);
		color: var(--enc-color-text-secondary);
	}
	/* The "·" between name and song is a CSS dot (TV-25: the TV draws nothing outside ASCII), not read. */
	.song::before {
		content: '';
		flex: none;
		inline-size: 0.25em;
		block-size: 0.25em;
		border-radius: 50%;
		background: currentColor;
	}
	.song bdi,
	.song em {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	/* The song's own xs from its title, inside the row's md gap. */
	.held {
		flex: none;
		margin-inline-start: calc(var(--enc-space-xs) - var(--enc-space-md));
		padding: 0 var(--enc-space-xs);
		border-radius: var(--enc-radius-tv-xs);
		background: var(--enc-color-surface-raised);
		font-size: var(--enc-font-size-tv960-secondary);
	}
	.more {
		margin: 0;
		font-size: var(--enc-font-size-tv960-secondary);
		color: var(--enc-color-text-secondary);
	}
	.more[hidden] {
		display: none;
	}
</style>
