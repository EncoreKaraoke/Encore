<!-- T-13 Up next board (screens/tv/T-13): a second screen for the kitchen, whatever the room's scene. The copy chip,
  then two columns: the now card (or the mic-free card) over the join row, and the Up next card. Muted, and it shows
  no notice, band or host chip (TVS-17). The progress fill is one WAAPI scaleX per song segment, made again only when
  `now` changes (pause, resume, seek, a new song) or the copy clock jumps or holds (#2863: one fps-1 check),
  never a per-frame write (TVS-25b). The Up next card is T-02's LineCard at 5 rows, with T-02's box line under it. -->
<script lang="ts">
	import type { TvSnapshot } from '$lib/contract';
	import { onFrame } from '../frame';
	import { serverClock } from '../server-clock.svelte';
	import { createFollowClock, type Relayed } from '../stage/followClock';
	import { playheadClock } from './t04';
	import { playheadRuns } from '$lib/playhead';
	import { t } from '$lib/copy/en-tv-screens';
	import Screen from '$lib/components/enc/icons/Screen.svelte';
	import TvChip from '../chips/TvChip.svelte';
	import { slotColour } from '$lib/components/enc/singer/singer';
	import TvQr from '../qr/TvQr.svelte';
	import JoinAt from '../qr/JoinAt.svelte';
	import Clock from '$lib/components/enc/icons/Clock.svelte';
	import Info from '$lib/components/enc/icons/Info.svelte';
	import LineCard from '../lobby/LineCard.svelte';
	import { boxLineOf, lineOrderingOf } from '../lobby/lobby';
	import { afterReads, foldRows, overflowOf, shortening, showRows, watchFit } from '../fit';
	import { untrack } from 'svelte';
	import { boardChip, boardNow, fillKeyOf, progressAt } from './board';

	let { tv, relayed = () => null }: { tv: TvSnapshot; relayed?: () => Relayed | null } = $props();

	const now = $derived(boardNow(tv));
	/** Up next's rows: at most 5 in the DOM, whatever the line's length (§7). */
	const ROWS = 5;

	// TVS-14 at font scale 1.3: the left column drops the artist, then the "Join at" line, until it fits; the title,
	// the QR and the code always stay. Once per change (`watchFit`), never in a frame.
	let left = $state<HTMLElement>();
	let artist = $state<HTMLElement>();
	let addr = $state<HTMLElement>();
	let fit: ReturnType<typeof watchFit> | undefined;
	$effect(() => {
		if (!left) return;
		const col = left;
		fit = watchFit(col, () => {
			const drop = [artist, addr].filter((el): el is HTMLElement => !!el);
			for (const el of drop) el.hidden = false;
			for (const el of drop) if (col.scrollHeight > col.clientHeight + 0.5) el.hidden = true;
		});
		return () => fit?.stop();
	});
	$effect(() => {
		void [now?.title, now?.artist, tv.room.address, tv.room.code];
		fit?.refit();
	});

	// The right column folds line rows from the bottom into "+ n more", one row kept (T-02's rule). The board draws
	// the first 5 turns and says "+ n more" only for rows it folds (§3, #4954 ruling 3), never for the line past them.
	const box = $derived(boxLineOf(tv.boxWarnings));
	const turns = $derived(tv.line.turns.slice(0, ROWS));
	// What the rows draw, as a string: a snapshot with the same line makes a new `turns` array, and the fit runs once
	// per change, not per snapshot (#5024, TVS-25).
	const lineKey = $derived(
		turns.map((r) => `${r.id}:${r.songId}:${r.partner?.singerId ?? ''}:${r.status ?? ''}:${r.round}`).join()
	);
	let right = $state<HTMLElement>();
	$effect(() => {
		if (!right) return;
		const col = right;
		void lineKey;
		const w = watchFit(col, () => {
			const rows = [...col.querySelectorAll<HTMLElement>('[data-line-row]')];
			const more = col.querySelector<HTMLElement>('[data-line-more]');
			if (!rows.length || !more) return;
			const n = rows.length;
			// Shown, read once, then folded (#3798).
			showRows(rows, more, n, rows.length);
			const over = overflowOf(col);
			const cuts = rows.map((r) => shortening(r, true));
			afterReads(() => foldRows(col, { rows, more, total: n, keep: 1, over, cuts }));
		});
		return w.stop;
	});

	// The fill follows the main TV's relayed clock over the room's playhead (T-14's copy clock); one fps-1 check
	// (§12.1a's one rAF user) re-reads it and bumps `jump` when the position moved past 100 ms, or when the copy clock
	// starts or ends its hold (the relayed clock went stale, #5271 nit 40), so the fill stops where the words stop.
	const follow = createFollowClock({
		base: playheadClock(
			() => tv.now,
			() => serverClock.now()
		),
		relayed: () => relayed(),
		turnId: () => tv.now?.turnId ?? null,
		core: () => serverClock.core(),
		page: () => Date.now()
	});
	let jump = $state(0);
	const singing = $derived(!!tv.now);
	$effect(() => {
		if (!singing) return;
		return untrack(() =>
			onFrame(
				() => {
					const ran = follow.playing;
					if (follow.take() || follow.playing !== ran) jump++;
				},
				{ fps: 1 }
			)
		);
	});

	// The fill depends on the stage's turn, its playhead and a clock jump only, never on the derived card, so a line
	// update leaves it.
	let fill = $state<HTMLElement>();
	// The last key, so a re-anchor in step keeps it (#4375).
	let fillWas: string | null = null;
	const fillKey = $derived.by(() => {
		fillWas = fillKeyOf(tv, fillWas);
		return fillWas;
	});
	$effect(() => {
		void jump;
		if (!fill || !fillKey) return;
		// The clock reads `tv.now` too, so it is read untracked: tracked, every room update made the fill again (#4375).
		const [n, at, playing] = untrack(() => [tv.now!, follow.songSec(), follow.playing] as const);
		const { from, leftMs } = progressAt(at, n.durationSec);
		const run = fill.animate([{ transform: `scaleX(${from})` }, { transform: 'scaleX(1)' }], {
			duration: leftMs,
			easing: 'linear',
			fill: 'forwards'
		});
		// An instrumental runs as playing does (#5271 nit 41, the playhead's own rule).
		if (!playheadRuns(n.state) || !playing) run.pause();
		return () => run.cancel();
	});
</script>

<div class="board">
	<p class="copychip"><Screen aria-hidden="true" /><span>{boardChip(tv)}</span></p>
	<div class="cols">
		<div class="left" bind:this={left}>
			{#if now}
				<section class="card now" data-card="now" style:--c={slotColour(now.singer.slot)}>
					<h2 class="label">{t.tv.t13.nowSinging}</h2>
					<TvChip person={now.singer} partner={now.partner} size="md" lit />
					<p class="title" data-song-meta>{now.title}</p>
					<p class="artist" data-song-meta bind:this={artist}>{now.artist}</p>
					<div class="bar" aria-hidden="true"><span class="fill" bind:this={fill}></span></div>
				</section>
			{:else}
				<section class="card now" data-card="mic-free">
					<h2 class="label">{t.tv.t02.micFree}</h2>
					<p class="artist">{t.tv.t13.pickOnPhone}</p>
				</section>
			{/if}
			<div class="join">
				<TvQr svg={tv.room.qrSvg} code={tv.room.code} size="tv-mid" />
				<div class="where">
					<p class="addr" bind:this={addr}><JoinAt address={tv.room.address} /></p>
					<p class="code" data-tv-code={tv.room.code}>{t.tv.code(tv.room.code)}</p>
				</div>
			</div>
		</div>
		<div class="right" data-card="up-next" bind:this={right}>
			<LineCard
				turns={turns}
				more={0}
				title={t.tv.t13.upNext}
				maxRows={ROWS}
				chip="md"
				people={tv.people}
				empty={t.tv.t13.nobodyYet}
				ordering={lineOrderingOf(tv)}
			/>
			{#if box}
				<p class="box" data-box-line={box.key}>
					{#if box.key === 'maker'}<Clock class="icon" aria-hidden="true" />{:else}<Info
							class="icon"
							aria-hidden="true"
						/>{/if}{box.text}
				</p>
			{/if}
		</div>
	</div>
</div>

<style>
	/* T-13 §3: the chip at the safe frame's top, then the columns from y 70 to 513 (443 tall), 1fr 1fr, 22.4 apart. */
	.board {
		display: grid;
		grid-template-rows: auto minmax(0, 1fr);
		row-gap: var(--enc-space-sm);
		block-size: 100%;
	}
	.copychip {
		display: inline-flex;
		align-items: center;
		justify-self: start;
		gap: var(--enc-space-xs);
		margin: 0;
		padding: 0.15rem 0.8rem;
		border-radius: var(--enc-radius-tv-pill);
		background: var(--enc-color-surface-raised);
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-tv960-secondary);
	}
	.copychip :global(svg) {
		inline-size: 1.25rem;
		block-size: 1.25rem;
	}
	.cols {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		column-gap: 1.4rem;
		min-block-size: 0;
	}
	.left {
		display: flex;
		flex-direction: column;
		gap: var(--enc-space-base);
		min-inline-size: 0;
		min-block-size: 0;
	}
	.left :global([hidden]),
	.right :global([hidden]) {
		display: none;
	}
	/* The LineCard keeps its own height, so the column overflows when it can't fit (its `contain: paint` would hide that
	   overflow from the column); the box line sits under it (T-13 §3). */
	.right {
		display: flex;
		flex-direction: column;
		gap: var(--enc-space-sm);
		min-inline-size: 0;
		min-block-size: 0;
	}
	.right > :global([data-line-card]) {
		flex: none;
	}
	/* T-13 §8 (TVS-25c): a row's change repaints that row. The row already clips (`overflow: hidden`). */
	.right :global([data-line-row]) {
		contain: layout paint;
	}
	.box {
		display: flex;
		align-items: center;
		gap: var(--enc-space-xs);
		margin: 0;
		font-size: var(--enc-font-size-tv960-body);
		color: var(--enc-color-text-secondary);
	}
	.box :global(.icon) {
		flex: none;
		inline-size: 1.5rem;
		block-size: 1.5rem;
		color: var(--enc-color-status-info-fg);
	}
	/* TVS-25c: a change inside a card repaints that card, not the board. */
	.card {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.8rem;
		padding: 1rem 1.1875rem;
		border-radius: var(--enc-radius-tv-row);
		background: var(--enc-color-surface-base);
		contain: layout paint;
		min-inline-size: 0;
	}
	/* §3: the Ring in the singer's colour, a duet's lead's as TvChip's (04 §4.1): static, the phase dims the outline. */
	[data-card='now'] {
		border: var(--enc-border-tv-tube) solid var(--c);
		outline: var(--enc-border-tv-hairline) solid
			color-mix(in srgb, var(--c) calc(40% * var(--enc-phase-glow-strength, 1)), transparent);
		outline-offset: var(--enc-border-tv-tube);
	}
	.label {
		margin: 0;
		font-size: var(--enc-font-size-tv960-name);
		font-weight: var(--enc-font-weight-bold);
	}
	/* Two lines, then "...": the 86-character title never pushes the join row off (T-13 §3). */
	.title {
		display: -webkit-box;
		margin: 0;
		overflow: hidden;
		font-size: var(--enc-font-size-tv960-heading);
		font-weight: var(--enc-font-weight-bold);
		line-clamp: 2;
		-webkit-line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow-wrap: anywhere;
	}
	.artist {
		margin: 0;
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-tv960-body);
		overflow-wrap: anywhere;
	}
	.bar {
		inline-size: 100%;
		block-size: 0.35rem;
		border-radius: var(--enc-radius-tv-pill);
		background: var(--enc-color-surface-sunken);
		overflow: hidden;
	}
	.fill {
		display: block;
		block-size: 100%;
		background: var(--enc-phase-accent);
		transform-origin: left;
		transform: scaleX(0);
	}
	.join {
		display: flex;
		align-items: center;
		gap: var(--enc-space-base);
		margin-block-start: auto;
	}
	/* The join plate is 120, as T-02's warm-up card (02 C14: tv-mid is 120 to 160 by screen); 1.3 doesn't grow it. */
	.join :global([data-size='tv-mid']) {
		flex: none;
		inline-size: min(7.5rem, 12.5vw);
	}
	.where {
		display: grid;
		gap: var(--enc-space-2xs);
		min-inline-size: 0;
	}
	.addr {
		margin: 0;
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-tv960-name);
		overflow-wrap: anywhere;
	}
	.code {
		margin: 0;
		font-size: var(--enc-font-size-tv960-heading);
		font-weight: var(--enc-font-weight-black);
		font-variant-numeric: tabular-nums;
		letter-spacing: var(--enc-font-tracking-caps);
	}
</style>
