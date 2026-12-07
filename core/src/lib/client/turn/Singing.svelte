<!-- G-24 §3.3 Singing: the phone is a simple remote while your song plays. Your chip and "You're singing" (or who
  paused it), the song, End song, Key and guide (G-26's sheet) and Restart (Restart asks in place first), the lyric card following the TV, the
  progress and time, who's cheering, and Report a lyrics problem. Nothing here is optimistic: the screen moves on the
  server's `playback` delta. Beat data is never read on the singer's own phone (AR-41). -->
<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import { mmss } from '$lib/copy/format';
	import type { Cheers, LyricDoc, LyricLine, Now } from '$lib/contract/state';
	import type { PersonView, SongView } from '$lib/party/types';
	import { Button } from '$lib/components/ui/button';
	import SingerChip from '$lib/components/enc/singer/SingerChip.svelte';
	import Tag from '$lib/components/enc/tag/Tag.svelte';
	import Mic from '$lib/components/enc/icons/Mic.svelte';
	import Skip from '$lib/components/enc/icons/Skip.svelte';
	import Restart from '$lib/components/enc/icons/Restart.svelte';
	import Music from '$lib/components/enc/icons/Music.svelte';
	import Guide from '$lib/components/enc/icons/Guide.svelte';
	import { device } from '$lib/client/device.svelte';
	import Clap from '$lib/components/enc/icons/Clap.svelte';
	import AlertIcon from '$lib/components/enc/icons/Alert.svelte';
	import SearchIcon from '$lib/components/enc/icons/Search.svelte';
	import TurnSong from './TurnSong.svelte';
	import { lyricAt, positionAt, turnLyricsUrl } from './singing';
	import { party } from '$lib/party/store.svelte';
	import ScreenBanner from '$lib/client/shell/ScreenBanner.svelte';

	interface Props {
		turnId: string;
		now: Pick<Now, 'state' | 'positionSec' | 'positionAt' | 'durationSec' | 'lyricsUrl'>;
		singer: PersonView;
		partner: PersonView | null;
		song: SongView;
		pausedBy: PersonView | null;
		cheers: Cheers;
		onend: () => void;
		onrestart: () => void;
		onreport: () => void;
		/** G-26: opens the Sound sheet (key and guide). */
		onsound: () => void;
	}
	let { turnId, now, singer, partner, song, pausedBy, cheers, onend, onrestart, onreport, onsound }: Props = $props();

	// The playhead, read four times a second (the coalesced store's own rate, AR-16), on core's clock: `positionAt` is
	// stamped on it, and this phone's own can be seconds out (#3586).
	let clock = $state(party.serverNow());
	$effect(() => {
		const id = setInterval(() => (clock = party.serverNow()), 250);
		return () => clearInterval(id);
	});
	const sec = $derived(positionAt(now, clock));

	// The turn's lyrics, the lines the TV shows (D-47's `LyricDoc`), fetched only when the song has any (`lyricsUrl`).
	// Null while they load: the box holds their two lines empty, so neither "No lyrics" nor a shift comes first (CLAIM 11).
	let lines = $state<LyricLine[] | null>([]);
	$effect(() => {
		const has = !!now.lyricsUrl;
		const id = turnId;
		lines = has ? null : [];
		if (!has) return;
		const ctl = new AbortController();
		void fetch(turnLyricsUrl(id), { signal: ctl.signal })
			.then((r) => (r.ok ? (r.json() as Promise<LyricDoc>) : null))
			.then((doc) => (lines = doc?.lines ?? []))
			.catch(() => {
				if (!ctl.signal.aborted) lines = [];
			});
		return () => ctl.abort();
	});
	const lyric = $derived(lyricAt(lines ?? [], sec));

	// §7.5: the count in people, and the two most recent names; nothing until someone cheers (less text).
	const names = $derived(cheers.cheering.length ? t.cheer.names(cheers.cheering[0]!, cheers.cheering[1]) : '');
	const cheered = $derived(cheers.people ? t.cheer.ripple(cheers.people, names) : null);

	// §6: Restart asks in place; focus goes to its Restart, and Keep going brings it back to the row's.
	let asking = $state(false);
	let restartBtn = $state<HTMLElement | null>(null);
	let confirmBtn = $state<HTMLElement | null>(null);
	async function ask(open: boolean): Promise<void> {
		asking = open;
		await tick();
		(open ? confirmBtn : restartBtn)?.querySelector<HTMLElement>('button')?.focus();
	}

	let heading = $state<HTMLElement | null>(null);
	onMount(() => heading?.focus({ preventScroll: true }));
</script>

<main data-region="turn" data-turn-screen="singing" data-screen="G-24" aria-label={t.turn.singing.label}>
	<div class="bd">
		<ScreenBanner />
		<div class="top" data-region="turn-top">
			<SingerChip person={singer} size="md" />
			{#if partner}<SingerChip person={partner} size="md" />{/if}
			<h1 class="tag-h" tabindex="-1" bind:this={heading}>
				<Tag
					variant={pausedBy ? 'warn' : 'ok'}
					icon={Mic}
					label={pausedBy ? t.turn.singing.paused(pausedBy.firstName) : t.turn.singing.tag}
				/>
			</h1>
			<!-- #2966: the next song is found mid-song, as on the old Sing tab; /turn opens again only when a moment starts. -->
			<a class="find" href={resolve('/search')} aria-label={t.turn.singing.search} data-region="turn-search"
				><SearchIcon aria-hidden="true" /></a
			>
		</div>

		<TurnSong song={song} mate={partner} />

		{#if asking}
			<div class="ask" data-region="turn-controls" role="group" aria-label={t.room.playback.restart}>
				<p>{t.turn.singing.restartAsk(song.title)}</p>
				<div class="twin">
					<span bind:this={confirmBtn}
						><Button
							variant="secondary"
							size="mini"
							onclick={() => {
								void ask(false);
								onrestart();
							}}>{t.room.playback.restart}</Button
						></span
					>
					<Button variant="quiet" size="mini" onclick={() => void ask(false)}>{t.turn.singing.keepGoing}</Button>
				</div>
			</div>
		{:else}
			<div class="twin" data-region="turn-controls">
				<Button variant="quiet" size="mini" onclick={onend} aria-label={t.room.playback.endSongAria}
					><Skip aria-hidden="true" />{t.room.playback.endSong}</Button
				>
				<Button variant="quiet" size="mini" onclick={onsound} data-opener="sound"
					><Guide aria-hidden="true" />{t.turn.singing.keyGuide}</Button
				>
				<span bind:this={restartBtn}
					><Button variant="quiet" size="mini" onclick={() => void ask(true)}
						><Restart aria-hidden="true" />{t.room.playback.restart}</Button
					></span
				>
			</div>
		{/if}

		<div class="lyrics" class:big={device.bigLyrics} data-region="turn-lyrics" aria-live="off">
			<p class="cap"><Music aria-hidden="true" />{t.turn.singing.onTv}</p>
			{#if now.state === 'instrumental'}
				<p class="line">{t.turn.singing.instrumental(mmss(Math.max(0, now.durationSec - sec)))}</p>
			{:else if !lines}
				<p class="line" aria-hidden="true"></p>
				<p class="next" aria-hidden="true"></p>
			{:else if !lines.length}
				<p class="line">{t.turn.singing.noLyrics}</p>
			{:else}
				<p class="line" style:--f={lyric.fill} data-mask="lyric">
					<span class="base">{lyric.current?.text ?? ''}</span><span class="fill" aria-hidden="true"
						>{lyric.current?.text ?? ''}</span
					>
				</p>
				{#if lyric.next}<p class="next" data-mask="lyric">{lyric.next.text}</p>{/if}
			{/if}
		</div>

		<div class="progress" data-region="turn-progress">
			<div class="bar" data-mask="progress"><i style:--p={now.durationSec ? sec / now.durationSec : 0}></i></div>
			<p class="time"><span data-mask="time">{mmss(sec)}</span><span>{mmss(now.durationSec)}</span></p>
		</div>

		{#if cheered}<p class="cheers" data-region="turn-cheers"><Clap aria-hidden="true" />{cheered}</p>{/if}

		<div data-region="turn-report">
			<Button variant="quiet" size="mini" block onclick={onreport}
				><AlertIcon aria-hidden="true" />{t.song.report.open}</Button
			>
		</div>
	</div>
</main>

<style>
	main {
		box-sizing: border-box;
		min-height: 100dvh;
		display: flex;
		width: 100%;
	}
	.bd {
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		gap: var(--enc-space-lg);
		width: 100%;
		padding: var(--enc-space-xs) var(--enc-space-base) calc(var(--enc-space-xl) + var(--dock-h, 0rem));
	}
	@media (min-width: 37.5em) {
		.bd {
			/* The prototype's moment column is 1.3 phones of content, with the inset outside it. */
			max-width: calc(var(--enc-size-phone) * 1.3 + var(--enc-space-base) * 2);
			margin-inline: auto;
		}
	}
	/* Wide, as the prototype's full-screen moments: centred on the page, and the controls at their own widths (R2-08). */
	@media (min-width: 64em) {
		.bd {
			max-width: calc(var(--enc-size-phone) * 1.6 + var(--enc-space-base) * 2);
			margin-block: auto;
		}
	}
	.top {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-tap);
	}
	.find {
		display: grid;
		place-items: center;
		width: var(--enc-size-tap);
		height: var(--enc-size-tap);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-pill);
		color: var(--enc-color-text-secondary);
	}
	.find :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	/* The tag at the row's end, as the prototype's; the search icon after it (#2966). */
	.tag-h {
		margin: 0 0 0 auto;
		font-size: inherit;
		outline: none;
	}
	.twin {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-xs);
	}
	.twin > :global(*) {
		flex: 1 1 calc(var(--enc-size-tile-rail) * 1.05);
	}
	.twin > span > :global(button) {
		width: 100%;
	}
	@media (min-width: 64em) {
		.twin {
			justify-content: flex-start;
		}
		.twin > :global(*) {
			flex: 0 0 auto;
		}
	}
	/* The inline Restart confirm (§3.3 row 4): the warn plate, dashed. */
	.ask {
		display: grid;
		gap: var(--enc-space-sm);
		padding: var(--enc-space-md);
		border: var(--enc-border-line) dashed var(--enc-color-status-warn-fg);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-status-warn-plate);
	}
	.ask p {
		margin: 0;
	}
	.lyrics {
		display: grid;
		gap: var(--enc-space-xs);
		padding: var(--enc-space-lg);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-lg);
		background: var(--enc-color-surface-sunken);
	}
	.cap {
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-2xs);
		margin: 0;
		font-size: var(--enc-font-size-phone-min);
		color: var(--enc-color-text-secondary);
	}
	.cap :global(svg) {
		width: var(--enc-size-icon-xs);
		height: var(--enc-size-icon-xs);
	}
	.line,
	.next {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-size: var(--enc-font-size-phone-title);
		line-height: var(--enc-font-line-height-snug);
		font-stretch: condensed;
		overflow-wrap: anywhere;
	}
	/* G-35's Bigger lyrics on my phone: the line you're singing at × 1.35. */
	.big .line {
		font-size: calc(var(--enc-font-size-phone-title) * 1.35);
	}
	/* The current line's pink fill, clipped to how far through it the song is (§3.3 row 5). */
	.line {
		position: relative;
		display: grid;
	}
	/* A line's height even empty: the loading box, and the gap before a song's first line. */
	.line,
	.next {
		min-height: 1lh;
	}
	.base,
	.fill {
		grid-area: 1 / 1;
	}
	.fill {
		color: var(--enc-color-accent-primary);
		clip-path: inset(0 calc((1 - var(--f, 0)) * 100%) 0 0);
		transition: clip-path var(--enc-motion-duration-ui) linear;
	}
	.next {
		color: var(--enc-color-text-dim);
	}
	/* 320 wide or 130 % text: one line shows (R4A-05). */
	@media (max-width: 22.5em) {
		.next {
			display: none;
		}
	}
	:global(html[data-text='130']) .next {
		display: none;
	}
	.progress .bar {
		height: var(--enc-space-xs);
		border-radius: var(--enc-radius-pill);
		background: var(--enc-color-border-subtle);
		overflow: hidden;
	}
	.progress i {
		display: block;
		height: 100%;
		background: var(--enc-color-accent-add);
		--enc-glow-color: var(--enc-color-accent-add);
		box-shadow: var(--enc-glow-sm);
		transform-origin: left;
		transform: scaleX(var(--p, 0));
		transition: transform var(--enc-motion-duration-ui) linear;
	}
	.time {
		display: flex;
		justify-content: space-between;
		/* `xs` under the bar, as the prototype's time line. */
		margin: var(--enc-space-xs) 0 0;
		font-size: var(--enc-font-size-phone-min);
		font-variant-numeric: tabular-nums;
		color: var(--enc-color-text-secondary);
	}
	.cheers {
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-xs);
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.cheers :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		color: var(--enc-color-accent-cheer);
	}
	@media (prefers-reduced-motion: reduce) {
		.fill,
		.progress i {
			transition: none;
		}
	}
	:global(html[data-motion='reduce']) .fill,
	:global(html[data-motion='reduce']) .progress i {
		transition: none;
	}
</style>
