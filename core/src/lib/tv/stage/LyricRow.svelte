<!-- C11 LyricRow: the TV-20 DOM, built once per line. The sung colour is a pre-coloured duplicate revealed by a
     translateX clip (TV-21); without an engine `sung` sets it statically, with one the engine animates it. -->
<script lang="ts">
	import type { Attachment } from 'svelte/attachments';
	import { t } from '$lib/copy/en-tv';
	import Duet from '$lib/components/enc/icons/Duet.svelte';
	import type { PersonView } from '$lib/party/types';
	import TvChip from '../chips/TvChip.svelte';
	import { breaksOf, READING, type LyricsEngine } from './lyricsEngine';
	import type { BuiltLine, LineRole } from './types';

	let {
		line,
		role,
		singer,
		partner = null,
		sung = 0,
		engine = null,
		sub = undefined,
		fillSub = false
	}: {
		line: BuiltLine;
		role: LineRole;
		/** Absent for a line nobody sings (T-08's sample). */
		singer?: PersonView;
		partner?: PersonView | null;
		/** 0..1 of the line sung, for a still frame of the current line. */
		sung?: number;
		/** ENC-TVF-010: the live engine; each row hands it its wipe once, as it mounts. */
		engine?: LyricsEngine | null;
		/** The small line under the words: the reading (proposal 46), or the English in its place (proposal 49). */
		sub?: string;
		/** `sub` is the reading and may fill with the words (#5492): only with the engine and the line's slices. */
		fillSub?: boolean;
	} = $props();

	// Mounted once with the line (one line ahead); its pair goes with it. Read as deriveds, so a new stage entry for the
	// same line and engine (each line change, a lyrics fix that left this line alone) doesn't hand the row over again.
	const own = $derived(line);
	const live = $derived(engine);
	// #5641: a row the stage's fit wraps (TV-08's last step) is cut where the browser broke it, one row per visual line,
	// each with its own wipe: one clip over a wrapped row lit all its lines at once. Per row, the break offsets.
	let cuts = $state.raw<(readonly number[] | undefined)[]>([]);
	const piecesOf = (i: number, row: string) => {
		const at = cuts[i];
		if (!at) return [row];
		const ends = [0, ...at, row.length];
		return at.length ? ends.slice(0, -1).map((from, k) => row.slice(from, ends[k + 1])) : [row];
	};
	const drive =
		(i: number, k = 0): Attachment<HTMLElement> =>
		(row) => {
			const text = row.querySelector('.ly-base')?.firstChild;
			const wipe = row.querySelector<HTMLElement>('.ly-wipe');
			const fill = row.querySelector<HTMLElement>('.ly-fill');
			const at = cuts[i];
			if (!live || !(text instanceof Text) || !wipe || !fill) return;
			return live.row(own, i, { text, wipe, fill }, at?.length ? { cuts: at, k } : undefined);
		};
	/** Watches a live row (or piece `k`) for a wrap, which it reads after the frame's layout (an observer's report). A cut
	 *  only grows: a piece that wraps (the panel narrowed) is cut again where it broke, so the rows never flip back. */
	const watch =
		(i: number, k: number): Attachment<HTMLElement> =>
		(row) => {
			if (!live || typeof ResizeObserver !== 'function') return;
			const ro = new ResizeObserver(() => {
				const text = row.querySelector('.ly-base')?.firstChild;
				const at = text instanceof Text ? breaksOf(text) : [];
				if (!at.length) return;
				const was = cuts[i] ?? [];
				const from = k ? was[k - 1]! : 0;
				const next = [...cuts];
				next[i] = [...new Set([...was, ...at.map((c) => c + from)])].sort((a, b) => a - b);
				cuts = next;
			});
			ro.observe(row);
			return () => ro.disconnect();
		};
	const subWipe = $derived(!!engine && fillSub && !!line.readingTiming && sub === line.reading);

	const by = $derived(line.part === 'a' ? singer : line.part === 'b' ? partner : null);
	// TV-77 (DL-BLD-174, DL-BLD-180): the sung fill clears 4.5 : 1 on the stage. Pink and slot 1 take the lighter
	// `text.sung`, slot 7's tomato its own step; the other singer colours already clear it.
	const SUNG: Record<number, string> = { 1: 'var(--enc-color-text-sung)', 7: 'var(--enc-color-text-sung-7)' };
	const colour = $derived(by ? (SUNG[by.slot] ?? `var(--enc-color-singer-${by.slot})`) : 'var(--enc-color-text-sung)');
	// Each row's share of the line, so a two-row line wipes its first row, then its second.
	const rowSung = (i: number) => Math.min(1, Math.max(0, sung * line.rows.length - i));
</script>

<p
	class="ly"
	data-role={role}
	data-part={line.part ?? undefined}
	data-label={line.part === 'both' || by ? '' : undefined}
	style:--sung={colour}
>
	{#if line.part === 'both'}
		<span class="label both"><Duet /><span>{t.tv.t04.both}</span></span>
	{:else if by}
		<span class="label"><TvChip person={by} size="sm" /></span>
	{/if}
	<span class="text">
		{#each line.rows as row, i (i)}
			{#each piecesOf(i, row) as piece, k (`${cuts[i]?.join() ?? ''}|${k}`)}
				<span
					class="row"
					data-live={engine ? '' : undefined}
					data-rest={cuts[i] ? 'unsung' : undefined}
					{@attach drive(i, k)}
					{@attach watch(i, k)}
				>
					<span class="ly-base">{piece}</span>
					<span
						class="ly-wipe"
						aria-hidden="true"
						data-clip-ok
						style:transform={engine ? undefined : `translateX(${(rowSung(i) - 1) * 100}%)`}
					>
						<span class="ly-fill" style:transform={engine ? undefined : `translateX(${(1 - rowSung(i)) * 100}%)`}
							>{piece}</span
						>
					</span>
				</span>
			{/each}
		{/each}
	</span>
	{#if sub && subWipe}
		<span class="sub"
			><span class="sub-row" {@attach drive(READING)}
				><span class="ly-base">{sub}</span><span class="ly-wipe" aria-hidden="true" data-clip-ok
					><span class="ly-fill">{sub}</span></span
				></span
			></span
		>
	{:else if sub}<span class="sub">{sub}</span>{/if}
</p>

<style>
	/* TV-70: no text-shadow or filter on any lyric row; contrast is solid colour on the dark scene. The room's lyric
	   look (D-44 `tvLyrics`) comes in as LyricStage's `--ly-scale`, `--ly-face` and `--ly-case`. */
	.ly {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		column-gap: var(--enc-space-md);
		align-items: start;
		margin: 0;
		font-family: var(--ly-face, var(--enc-font-family-sign));
		font-weight: var(--enc-font-weight-bold);
		font-size: calc(var(--enc-font-size-tv960-lyric-dim) * var(--ly-scale, 1));
		line-height: 1.15;
		text-transform: var(--ly-case, none);
		color: var(--enc-color-text-dim);
	}
	/* TV-77 (DL-BLD-171): text.dim measured 4.43 : 1 on a duet's upcoming lines, under the 4.5 floor. */
	.ly[data-part]:is([data-role='next'], [data-role='far']) {
		color: var(--enc-color-text-secondary);
	}
	.ly[data-role='cur'] {
		font-size: calc(var(--enc-font-size-tv960-lyric) * var(--ly-scale, 1));
		color: var(--enc-color-text-primary);
		/* Painted after its siblings, so its running wipe promotes no row for overlap (T-04 §8). */
		position: relative;
		z-index: 1;
	}
	.text {
		grid-column: 2;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		/* A hairline between a line's two rows: a wiping row's bounds never touch the other, so neither is promoted
		   for overlap (T-04 §8). */
		row-gap: var(--enc-space-3xs);
		min-width: 0;
	}
	/* An attribute, not `:has(.label)`: a `:has()` is checked again on every DOM change under the TV, and restyled the
	   stack between swaps (#3560). */
	.ly:not([data-label]) .text,
	.ly:not([data-label]) .sub {
		grid-column: 1 / -1;
	}
	/* The reading or the English, grown with the room's lyric size but never under the TV's type floor, and never in the
	   lyric case (a reading keeps its own letters). A reading with slices fills with the words (#5492, T-04 §8's
	   DL-BLD-200: the lit line's second wipe pair); the English stays still. Either is a line of words, so it is a
	   sentence's 24 on every row (TV-06, DL-BLD-169). */
	.sub {
		grid-column: 2;
		font-family: var(--enc-font-family-body);
		font-size: calc(var(--enc-font-size-tv960-body) * max(1, var(--ly-scale, 1)));
		font-weight: var(--enc-font-weight-semibold);
		line-height: 1.25;
		text-transform: none;
		color: var(--enc-color-text-secondary);
		overflow-wrap: anywhere;
		text-wrap: balance;
	}
	.ly[data-role='cur'] .sub {
		color: var(--enc-color-text-primary);
	}
	/* As a row: as wide as its text, on one line, clipping its own wipe, and resting unsung. One the column can't hold
	   on one line wraps, and its fill hides (LyricStage's fit sets `data-wrap`): a wrapped fill would run out of step. */
	.sub-row {
		position: relative;
		display: inline-block;
		max-inline-size: 100%;
		white-space: nowrap;
		contain: paint;
	}
	.sub-row .ly-wipe {
		transform: translateX(-100%);
	}
	.sub-row .ly-fill {
		transform: translateX(100%);
	}
	.sub-row:global([data-wrap]) {
		white-space: normal;
	}
	.sub-row:global([data-wrap]) .ly-wipe {
		visibility: hidden;
	}
	/* As wide as its words, not the column (#3678): the wipe and its keyframes are in % of the row, so the row's box is
	   the text's. A row the column can't hold stays the column's width, so the fit still sees it overflow (TV-08). */
	.row {
		position: relative;
		justify-self: var(--ly-row-align, start);
		max-inline-size: 100%;
		white-space: nowrap;
	}
	/* ENC-TVF-010: the row clips its own moving wipe, so the compositor reads the animation's bounds as the row's
	   and promotes no row after it for overlap (04 §4: one wipe layer per line). */
	.row[data-live] {
		contain: paint;
	}
	/* A live row rests by its own style while no pair runs on it: the first row of a line sung (it has had its
	   turn by the time it rests), a later row unsung (it rests only before its turn). */
	.row[data-live] + .row[data-live] .ly-wipe {
		transform: translateX(-100%);
	}
	.row[data-live] + .row[data-live] .ly-fill {
		transform: translateX(100%);
	}
	/* #5641: a piece of a cut row rests by the engine's `data-rest`: unsung before its turn, sung once it is done. */
	.text > .row[data-rest='unsung'] .ly-wipe {
		transform: translateX(-100%);
	}
	.text > .row[data-rest='unsung'] .ly-fill {
		transform: translateX(100%);
	}
	.text > .row[data-live][data-rest='sung'] :is(.ly-wipe, .ly-fill) {
		transform: none;
	}
	/* Set by the stage's fit (TV-08): a too-wide row steps down to the dim size, and only then wraps. */
	.ly:global([data-step]) {
		font-size: calc(var(--enc-font-size-tv960-lyric-dim) * var(--ly-scale, 1));
	}
	/* Balanced, so a wrap never leaves one word on a line of its own (Chrome before 114 wraps as before). */
	.ly:global([data-step='wrap']) .row {
		white-space: normal;
		overflow-wrap: anywhere;
		text-wrap: balance;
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
