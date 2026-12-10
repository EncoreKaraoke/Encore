<!-- SHARED LineCard + LineRow (C6 on the TV, read-only): the title, then up to `maxRows` rows keyed by turn (a reorder
  moves rows, AR-14), each one line, its number, the chip (a duet shows both), "·" and the song, cut first with "…"
  (DL-BLD-74) and left out when only a letter or two would show; "Picking another song" for a picking turn (none for the one T-02 already names under Next up) and the quiet On hold tag for a held one. The column
  fit (T-02's right column) folds rows from the bottom into "+ n more". `empty` is the card's own line with no turns
  (T-13's "Nobody yet.", #3861), inside the card, never under it. -->
<script lang="ts">
	import type { TvSnapshot, TvTurn } from '$lib/contract';
	import { t } from '$lib/copy/en-tv';
	import Clock from '$lib/components/enc/icons/Clock.svelte';
	import TvChip from '../chips/TvChip.svelte';
	import { personOf } from '../person';

	let {
		turns,
		more,
		title,
		maxRows,
		people,
		empty,
		nextId,
		chip = 'sm'
	}: {
		turns: readonly TvTurn[];
		more: number;
		title: string;
		maxRows: number;
		people: TvSnapshot['people'];
		empty?: string;
		/** The turn the column beside already names as Next up: picking, its row says nothing more (#4657). */
		nextId?: string;
		/** The rows' chip: T-02's `sm` (G-26), T-13's `md` (T-13 §3). */
		chip?: 'sm' | 'md';
	} = $props();

	const rows = $derived(turns.slice(0, maxRows));
	const rest = $derived(turns.length - rows.length + more);
</script>

<section class="card" data-line-card>
	<h2 class="title">{title}</h2>
	<ol class="rows">
		{#each rows as turn, i (turn.id)}
			{@const singer = personOf(people, turn.singer.singerId)}
			{@const partner = (turn.partner && personOf(people, turn.partner.singerId)) || undefined}
			<li class="row" data-line-row data-status={turn.status}>
				<span class="n" aria-hidden="true">{i + 1}</span>
				<span class="who">
					{#if singer}<TvChip person={singer} partner={partner} size={chip} />{/if}
					<!-- The picking turn already under Next up is its name alone: no dot, no second "Picking another song". -->
					{#if !(turn.status === 'picking' && turn.id === nextId)}
						<span class="song">
							<span class="st">
								{#if turn.status === 'picking'}
									<em>{t.tv.line.picking}</em>
								{:else}
									<bdi>{turn.song?.title ?? ''}</bdi>
								{/if}
							</span>
						</span>
					{/if}
				</span>
				<!-- Beside the song, not in it: the song is cut first and the tag stays whole. -->
				{#if turn.status === 'held'}<span class="held" data-held
						><Clock aria-hidden="true" /><span class="word">{t.tv.line.onHold}</span></span
					>{/if}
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
	/* The song's own xs from its title, inside the row's md gap. */
	/* T-02 §3: the quiet On hold tag, a clock before its word. */
	.held {
		flex: none;
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-2xs);
		color: var(--enc-color-text-secondary);
		margin-inline-start: calc(var(--enc-space-xs) - var(--enc-space-md));
		padding: 0 var(--enc-space-xs);
		border-radius: var(--enc-radius-tv-xs);
		background: var(--enc-color-surface-raised);
		font-size: var(--enc-font-size-tv960-secondary);
	}
	.held :global(svg) {
		flex: none;
		width: 1em;
		height: 1em;
	}
	/* #4690: a row in a frame box narrower than 21rem (the 1.3 text, 351 wide) keeps the clock alone, so the word
	   doesn't cut the name beside it to a letter ("B… On hold"); the word stays for a screen reader. */
	@container row (width < 21rem) {
		.held .word {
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
