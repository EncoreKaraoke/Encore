<!-- C11 LyricStage (02 C11, T-04, T-14): TopBand / lyrics / BottomBand, or centred words only. Static shell: the
     engine (ENC-TVF-010) feeds it built lines and the clock; the gallery feeds it fixtures. -->
<script lang="ts">
	import { t } from '$lib/copy/en-tv';
	import { mmss } from '$lib/copy/format';
	import Music from '$lib/components/enc/icons/Music.svelte';
	import type { Phase, ReactionBurst } from '$lib/contract';
	import type { NowView, TvNoticeView, TvTurnView } from '$lib/party/types';
	import BottomBand from './BottomBand.svelte';
	import LyricRow from './LyricRow.svelte';
	import TvChip from '../chips/TvChip.svelte';
	import TopBand from './TopBand.svelte';
	import type { BuiltLine, LineRole, StageRoom } from './types';
	import type { LyricsEngine, SongClock } from './lyricsEngine';
	import CheerLayer from './CheerLayer.svelte';
	import type { TvOnScreenSettings } from '$lib/contract';
	import { ON_SCREEN_DEFAULT } from '../on-screen';

	let {
		now,
		lines,
		current = 0,
		sung = 0,
		instrumentalSec = 0,
		variant = 'stage',
		notices = [],
		nextUp = null,
		lastCall = false,
		phase,
		slow = false,
		reconnecting = false,
		room,
		engine = null,
		clock = null,
		segment = '',
		onScreen = ON_SCREEN_DEFAULT,
		cheers
	}: {
		now: NowView;
		/** null: the song has no lyrics. */
		lines: BuiltLine[] | null;
		/** The line being sung; while instrumental, the next one to sing. */
		current?: number;
		sung?: number;
		instrumentalSec?: number;
		variant?: 'stage' | 'words';
		notices?: TvNoticeView[];
		nextUp?: TvTurnView | null;
		lastCall?: boolean;
		phase: Phase;
		slow?: boolean;
		reconnecting?: boolean;
		room: StageRoom;
		/** ENC-TVF-010: the live engine; it wipes the rows and moves `current`. Without it `sung` is a still frame. */
		engine?: LyricsEngine | null;
		/** T-04 live: the song clock and its segment, for the bottom band's progress and time (TV-69). */
		clock?: SongClock | null;
		segment?: string;
		/** D-44's `tvOnScreen` (the room's `settings`), applied at once. */
		onScreen?: TvOnScreenSettings;
		/** T-04's cheer lane: the song's newest bursts and the first names they point at (D-06). */
		cheers?: { recent: readonly ReactionBurst[]; names: Readonly<Record<string, { firstName: string }>> };
	} = $props();

	const words = $derived(variant === 'words');
	const instrumental = $derived(now.state === 'instrumental');
	const paused = $derived(now.state === 'paused');
	// 1 behind and 2 ahead on the stage; T-14 has no far-ahead line.
	const shown = $derived.by(() => {
		if (!lines) return [];
		const at = (i: number, role: LineRole) => (lines[i] ? [{ line: lines[i], role }] : []);
		if (instrumental)
			return [...at(current - 1, 'prev'), ...at(current, 'next'), ...(words ? [] : at(current + 1, 'far'))];
		return [
			...at(current - 1, 'prev'),
			...at(current, 'cur'),
			...at(current + 1, 'next'),
			...(words ? [] : at(current + 2, 'far'))
		];
	});
	const time = $derived(mmss(instrumentalSec));
	const instrumentalText = $derived(t.tv.t04.instrumental(instrumentalSec));
	const pausedParts = $derived(t.tv.band.paused(true));

	// fitLys (T-04 §3): when the stack does not fit, hide the far-ahead line, then the previous one. Runs on resize
	// (font scale), never per frame; current and next always stay.
	let region: HTMLElement | undefined = $state();
	$effect(() => {
		void shown;
		const el = region;
		if (!el) return;
		// The stack is centred, so overflow spills both ways; scrollHeight misses the top half. Measure the rows.
		const overflows = () => {
			const shown = [...el.children].filter((c) => c.getAttribute('data-fit') !== 'hidden');
			const first = shown.at(0);
			const last = shown.at(-1);
			if (!first || !last) return false;
			return last.getBoundingClientRect().bottom - first.getBoundingClientRect().top > el.clientHeight + 0.5;
		};
		const fit = () => {
			// TV-08: a row that still overflows after the split steps down to the dim size, then may wrap; never clips.
			for (const ly of el.querySelectorAll<HTMLElement>('.ly')) {
				ly.removeAttribute('data-step');
				const wide = () =>
					[...ly.querySelectorAll<HTMLElement>('.row')].some((r) => r.scrollWidth > r.clientWidth + 0.5);
				if (wide()) ly.setAttribute('data-step', 'dim');
				if (wide()) ly.setAttribute('data-step', 'wrap');
			}
			const rows = (role: string) => el.querySelectorAll<HTMLElement>(`.ly[data-role='${role}']`);
			for (const role of ['far', 'prev']) rows(role).forEach((r) => r.removeAttribute('data-fit'));
			for (const role of ['far', 'prev']) {
				if (!overflows()) break;
				rows(role).forEach((r) => r.setAttribute('data-fit', 'hidden'));
			}
		};
		fit();
		const ro = new ResizeObserver(fit);
		ro.observe(el);
		return () => ro.disconnect();
	});
</script>

<div class="stage" data-variant={variant} data-state={now.state}>
	{#if !words}
		<TopBand singer={now.singer} partner={now.partner} song={now.song} notices={notices} />
		{#if paused && now.pausedBy}
			<p class="notice-band">
				{#each pausedParts as part, i (i)}
					{#if part === true}<TvChip person={now.pausedBy} size="sm" />{:else}{part}{/if}
				{/each}
			</p>
		{/if}
	{/if}
	<div class="middle">
		<div class="lyrics" bind:this={region}>
			{#if !lines}
				<div class="none">
					<p class="none-title">{now.song.title}</p>
					{#if !words}<p class="none-sing">{t.tv.t04.singOut}</p>{/if}
					<p class="none-line">{t.tv.t04.noLyrics}</p>
				</div>
			{:else}
				{#each shown as s (s.line.id)}
					{#if instrumental && s.role === 'next'}
						<p class="ly instrumental" data-role="cur">
							<Music />
							<span>{instrumentalText.slice(0, -time.length)}</span><span
								class="count"
								data-damage-exempt="instrumental-time">{time}</span
							>
						</p>
					{/if}
					<LyricRow
						line={s.line}
						role={s.role}
						singer={now.singer}
						partner={now.partner}
						sung={s.role === 'cur' ? sung : 0}
						engine={engine}
					/>
				{/each}
			{/if}
		</div>
		{#if !words}
			<CheerLayer on={onScreen.cheers} recent={cheers?.recent} names={cheers?.names} phase={phase} />
		{/if}
	</div>
	{#if !words}
		<BottomBand
			position={now.positionSec}
			durationSec={now.durationSec}
			nextUp={nextUp}
			lastCall={lastCall}
			phase={phase}
			slow={slow}
			reconnecting={reconnecting}
			paused={paused}
			room={room}
			clock={clock}
			segment={segment}
			onScreen={onScreen}
		/>
	{/if}
</div>

<style>
	.stage {
		display: grid;
		grid-template-rows: auto auto minmax(0, 1fr) auto;
		grid-template-columns: minmax(0, 1fr);
		row-gap: var(--enc-space-base);
		block-size: 100%;
		min-width: 0;
		color: var(--enc-color-text-primary);
	}
	.stage > :global(header) {
		grid-row: 1;
	}
	.stage > :global(footer) {
		grid-row: 4;
	}
	.stage[data-variant='words'] {
		grid-template-rows: minmax(0, 1fr);
	}
	/* The lyrics and the cheer lane (DL-BLD-51): 864 less the 150 lane and its 16 gap leaves the lyrics 698. */
	.middle {
		grid-row: 3;
		display: grid;
		grid-template-columns: minmax(0, 1fr) 9.375rem;
		column-gap: var(--enc-space-base);
		min-block-size: 0;
	}
	[data-variant='words'] .middle {
		grid-row: 1;
		grid-template-columns: minmax(0, 1fr);
	}
	/* Painted last, above the lane and the bands: nothing is painted after the running wipe, so the compositor
	   promotes nothing else for overlap (T-04 §8, ≤ 4 layers). */
	.middle,
	.lyrics {
		position: relative;
		z-index: 1;
	}
	/* The cheer lane paints last of all: its one chip in flight (TVS-28b's flourish) then promotes nothing after it. */
	.middle > :global(.lane) {
		z-index: 2;
	}
	.lyrics {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		align-content: center;
		gap: var(--enc-space-md);
		min-block-size: 0;
		overflow: hidden;
		contain: layout paint;
	}
	[data-variant='words'] .lyrics {
		gap: var(--enc-space-xl);
		justify-items: center;
		text-align: center;
	}
	.lyrics :global(.ly[data-fit='hidden']) {
		display: none;
	}
	.instrumental {
		display: flex;
		align-items: center;
		gap: var(--enc-space-md);
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-tv960-lyric);
		font-weight: var(--enc-font-weight-bold);
		line-height: 1.15;
	}
	.instrumental :global(svg) {
		flex: none;
		inline-size: 1em;
		block-size: 1em;
		color: var(--enc-color-accent-late);
	}
	.count {
		color: var(--enc-color-text-secondary);
		font-variant-numeric: tabular-nums;
	}
	.notice-band {
		grid-row: 2;
		display: flex;
		align-items: center;
		gap: var(--enc-space-xs);
		margin: 0;
		padding: var(--enc-space-xs) var(--enc-space-base);
		border-block-end: var(--enc-border-tv-tube-pressed) solid var(--enc-color-accent-cheer);
		border-radius: var(--enc-radius-tv-row);
		background: var(--enc-color-surface-base);
		font-family: var(--enc-font-family-body);
		font-size: var(--enc-font-size-tv960-body);
		white-space: nowrap;
	}
	.none {
		display: grid;
		gap: var(--enc-space-sm);
	}
	.none p {
		margin: 0;
	}
	.none-title {
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-tv960-lyric);
		font-weight: var(--enc-font-weight-bold);
		line-height: 1.15;
	}
	.none-sing {
		font-family: var(--enc-font-family-body);
		font-size: var(--enc-font-size-tv960-name);
		font-weight: var(--enc-font-weight-semibold);
	}
	.none-line {
		font-family: var(--enc-font-family-body);
		font-size: var(--enc-font-size-tv960-body);
		color: var(--enc-color-text-secondary);
	}
</style>
