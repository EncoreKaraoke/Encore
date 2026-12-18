<!-- SHARED LineCard + LineRow (C6 on the TV, read-only): the title (T-02's `noTitle`: the accessible name only), then up to `maxRows` rows keyed by turn (a reorder
  moves rows, AR-14), each one line, its number, the chip (a duet shows both), "·" and the song, cut first with "…"
  (DL-BLD-74) and left out when only a letter or two would show; "Picking another song" for a picking turn and the quiet On hold tag for a held one. The column
  fit (T-02's right column) folds rows from the bottom into "+ n more". `empty` is the card's own line with no turns
  (T-13's "Nobody yet.", #3861), inside the card, never under it. `skip` leaves out the turn the screen already names
  (T-02's hero, DL-BLD-168); every row keeps its real place in line as its number. -->
<script lang="ts">
	import type { TvSnapshot, TvTurn } from '$lib/contract';
	import { roundMarkersOf, type Ordering } from '$lib/contract/queue/queue-order';
	import { t } from '$lib/copy/en-tv';
	import TvChip from '../chips/TvChip.svelte';
	import HeldTag from './HeldTag.svelte';
	import { personOf } from '../person';

	let {
		turns,
		more,
		title,
		maxRows,
		people,
		empty,
		skip,
		chip = 'sm',
		titles = true,
		noTitle = false,
		ordering = {}
	}: {
		turns: readonly TvTurn[];
		more: number;
		title: string;
		maxRows: number;
		people: TvSnapshot['people'];
		empty?: string;
		/** The turn not to list (T-02's hero): the rows after it keep their place numbers (2, 3, 4). */
		skip?: string;
		/** The rows' chip: T-02's `sm` (G-26), T-13's `md` (T-13 §3). */
		chip?: 'sm' | 'md';
		/** The rows' song titles. T-02's rows are names only (DL-BLD-175): only "Picking another song" takes its place. */
		titles?: boolean;
		/** T-02 (DL-OWN-28): the title isn't drawn and is the card's accessible name only; the rows' numbers from 2 say it. */
		noTitle?: boolean;
		/** The room's order, the stage's people and the held On deck turn, where the round markers go (`roundMarkersOf`). */
		ordering?: Ordering;
	} = $props();

	// G-20's round markers (#5675, DL-BLD-195), by the insert's own rule over the whole line sent, the hero's turn too: a
	// marker rides in its row's item, so the fit folds it with that row and one never ends the card.
	const markers = $derived(
		roundMarkersOf(
			turns.map((x) => ({ id: x.id, singerId: x.singer.singerId, partnerId: x.partner?.singerId ?? null })),
			ordering
		)
	);
	const listed = $derived(
		turns.map((turn, i) => ({ turn, n: i + 1, round: markers.get(i) })).filter((x) => x.turn.id !== skip)
	);
	const rows = $derived(listed.slice(0, maxRows));
	const rest = $derived(listed.length - rows.length + more);
</script>

<section class="card" data-line-card aria-label={noTitle ? title : undefined}>
	{#if !noTitle}<h2 class="title">{title}</h2>{/if}
	<ol class="rows">
		{#each rows as { turn, n, round } (turn.id)}
			{@const singer = personOf(people, turn.singer.singerId)}
			{@const partner = (turn.partner && personOf(people, turn.partner.singerId)) || undefined}
			<li class="item" data-line-row data-status={turn.status}>
				{#if round}
					<div class="rmk" role="separator" aria-label={t.tv.line.round(round)} data-round={round}>
						<span aria-hidden="true">{t.tv.line.round(round)}</span>
					</div>
				{/if}
				<div class="row">
					<span class="n" aria-hidden="true">{n}</span>
					<span class="who">
						{#if singer}<TvChip person={singer} partner={partner} size={chip} />{/if}
						{#if titles || turn.status === 'picking'}
							<span class="song">
								<span class="st">
									{#if turn.status === 'picking'}
										<em>{t.tv.line.picking}</em>
									{:else}
										<bdi data-song-meta>{turn.song?.title ?? ''}</bdi>
									{/if}
								</span>
							</span>
						{/if}
					</span>
					<!-- Beside the song, not in it: the song is cut first and the tag stays whole. -->
					{#if turn.status === 'held'}<HeldTag />{/if}
				</div>
			</li>
		{/each}
	</ol>
	{#if empty && turns.length === 0}<p class="empty" data-line-empty>{empty}</p>{/if}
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
	.item {
		display: flex;
		flex-direction: column;
		gap: var(--enc-space-2xs);
		min-width: 0;
	}
	/* #5675 (DL-BLD-195): G-20's round marker, "Round 2" from the chip's left edge, then a flex rule; no fill, no tag. */
	.rmk {
		display: flex;
		align-items: center;
		gap: var(--enc-space-xs);
		padding-inline-start: calc(1.625rem + var(--enc-space-md));
		font-size: var(--enc-font-size-tv960-secondary);
		font-weight: var(--enc-font-weight-semibold);
		line-height: var(--enc-font-line-height-snug);
		color: var(--enc-color-text-secondary);
		white-space: nowrap;
	}
	.rmk::after {
		content: '';
		flex: 1;
		border-top: var(--enc-border-tube) solid var(--enc-color-border-subtle);
	}
	/* DL-BLD-74 (#3736): every row is one line, "{n} {name} · {song}", so every row is one height and nothing sits
	   under the number. The song is cut first, with "…". */
	.row {
		container: row / inline-size;
		display: flex;
		align-items: center;
		gap: var(--enc-space-md);
		min-width: 0;
		overflow: hidden;
	}
	/* The chip and the song share what the number and the On hold tag leave (#4533: a guessed tag width clipped it at
	   1.3). The md between them is the song's own (`.st`), so it goes with the song. */
	.who {
		display: flex;
		align-items: center;
		flex: 1 1 0;
		min-width: 0;
	}
	/* #3853: the chip never shrinks (`flex: none`, TvChip's own), as even a sub-pixel share of the squeeze cuts a short
	   name ("J.."); the song gives way instead. Only a chip too long for the row is capped, its names cut inside it,
	   and it may take the whole of `.who`: a gap kept for a song cut to nothing cut "Priya" to "Pri…" (#4690). */
	.who > :global(.chip) {
		max-width: 100%;
	}
	.n {
		flex: none;
		width: 1.625rem;
		text-align: end;
		font-size: var(--enc-font-size-tv960-heading);
		font-variant-numeric: tabular-nums;
		color: var(--enc-color-text-secondary);
	}
	/* The rest of the row (the prototype's `.st`, `flex: 1`): the chip does not shrink, so the song is cut first. */
	.song {
		container: song / inline-size;
		flex: 1 1 0;
		min-width: 0;
		overflow: hidden;
		font-size: var(--enc-font-size-tv960-body);
		color: var(--enc-color-text-secondary);
	}
	.st {
		display: flex;
		align-items: center;
		gap: var(--enc-space-xs);
		min-width: 0;
		margin-inline-start: var(--enc-space-md);
	}
	/* #4218: a song left room for a letter or two ("· I...") says nothing, so it goes (#4113's rule on the phone); the
	   0.8rem is `.st`'s md margin. */
	@container song (width < calc(3em + 0.8rem)) {
		.st {
			display: none;
		}
	}
	/* The "·" between name and song is a CSS dot (TV-25: the TV draws nothing outside ASCII), not read. */
	.st::before {
		content: '';
		flex: none;
		inline-size: 0.25em;
		block-size: 0.25em;
		border-radius: 50%;
		background: currentColor;
	}
	.st bdi,
	.st em {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	/* The tag's xs from the song, inside the row's md gap. */
	.row > :global([data-held]) {
		margin-inline-start: calc(var(--enc-space-xs) - var(--enc-space-md));
	}
	/* #4690: a row in a frame box narrower than 21rem (the 1.3 text, 351 wide) keeps the clock alone, so the word
	   doesn't cut the name beside it to a letter ("B… On hold"); the word stays for a screen reader. */
	@container row (width < 21rem) {
		.row :global([data-held] .word) {
			position: absolute;
			inline-size: 1px;
			block-size: 1px;
			overflow: hidden;
			clip-path: inset(50%);
			white-space: nowrap;
		}
	}
	.empty {
		margin: 0;
		font-size: var(--enc-font-size-tv960-body);
		color: var(--enc-color-text-secondary);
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
