<!-- G-24 §3.3 Singing: the phone is a simple remote while your song plays. Your chip (and who paused it), the song,
  End song, Key and guide (G-26's sheet) and Restart (Restart asks in place first), the lyric card following the TV, the
  progress and time, who's cheering once someone does, and Report lyrics (DL-BLD-97). Nothing here is optimistic: the screen moves on the
  server's `playback` delta. Beat data is never read on the singer's own phone (AR-41). -->
<script lang="ts">
	import { onMount, tick } from 'svelte';
	import DotLine from '$lib/components/enc/DotLine.svelte';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import { mmss } from '$lib/copy/format';
	import type { LyricLine, Now, PhoneCheers } from '$lib/contract/state';
	import type { PersonView, SongView } from '$lib/party/types';
	import { Button } from '$lib/components/ui/button';
	import SingerChip from '$lib/components/enc/singer/SingerChip.svelte';
	import Tag from '$lib/components/enc/tag/Tag.svelte';
	import Mic from '$lib/components/enc/icons/Mic.svelte';
	import Skip from '$lib/components/enc/icons/Skip.svelte';
	import Restart from '$lib/components/enc/icons/Restart.svelte';
	import Lock from '$lib/components/enc/icons/Lock.svelte';
	import Guide from '$lib/components/enc/icons/Guide.svelte';
	import { device } from '$lib/client/device.svelte';
	import Clap from '$lib/components/enc/icons/Clap.svelte';
	import AlertIcon from '$lib/components/enc/icons/Alert.svelte';
	import SearchIcon from '$lib/components/enc/icons/Search.svelte';
	import TurnSong from './TurnSong.svelte';
	import TurnLyric from './TurnLyric.svelte';
	import { lyricAt, nextReadMs, turnLyrics } from './singing';
	import { playheadRuns, playheadSec } from '$lib/playhead';
	import { motion } from '$lib/design/motion';
	import { party } from '$lib/party/store.svelte';
	import ScreenBanner from '$lib/client/shell/ScreenBanner.svelte';

	interface Props {
		turnId: string;
		now: Pick<Now, 'state' | 'positionSec' | 'positionAt' | 'durationSec' | 'lyricsUrl'>;
		singer: PersonView;
		partner: PersonView | null;
		song: SongView;
		pausedBy: PersonView | null;
		cheers: PhoneCheers;
		onend: () => void;
		onrestart: () => void;
		/** S-01 §6 (#5130): Restart doesn't queue, so offline it is aria-disabled and a tap toasts. */
		offline: boolean;
		/** With the line on the card, if any: the report says where it went wrong (#3632). */
		onreport: (line: string | null) => void;
		/** G-26: opens the Sound sheet (key and guide). */
		onsound: () => void;
		/** The duet's joined partner's phone: End song and the key are the singer's (DL-OWN-11, #5337). */
		asPartner?: boolean;
		/** Why the partner's Restart is off: the room's `playback` lock (`cap('playback')`, as the drawer's). A tap toasts it. */
		restartLock?: string | null;
	}
	let {
		turnId,
		now,
		singer,
		partner,
		song,
		pausedBy,
		cheers,
		onend,
		onrestart,
		offline,
		onreport,
		onsound,
		asPartner = false,
		restartLock = null
	}: Props = $props();

	/** Under reduced motion the fill steps at each read of the clock: four a second, the coalesced store's rate (AR-16). */
	const REDUCED_READ_MS = 250;

	// The turn's lyrics, the lines the TV shows (D-47's `LyricDoc`), fetched only when the song has any (`lyricsUrl`).
	// Null while they load: the box holds their two lines empty, so neither "No lyrics" nor a shift comes first (CLAIM 11).
	let lines = $state<LyricLine[] | null>([]);

	// The playhead on core's clock: `positionAt` is stamped on it, and this phone's own can be seconds out (#3586). It is
	// read when something on the screen can change, the next line's start or the time's next second, not on a fixed tick:
	// a 250 ms one flushed the whole screen four times a second and changed the line up to 250 ms late. The word fill
	// runs on its own (TurnLyric's animations), except under reduced motion, where it steps at each read, so there the
	// clock is still read four times a second (G-24-AT-11). A new anchor (a pause, a seek, a resume) reads it at once;
	// held, it waits.
	let clock = $state(party.serverNow());
	$effect(() => {
		const anchor = {
			state: now.state,
			positionSec: now.positionSec,
			positionAt: now.positionAt,
			durationSec: now.durationSec
		};
		const ls = lines ?? [];
		const most = motion.reduced ? REDUCED_READ_MS : Infinity;
		let id: ReturnType<typeof setTimeout> | undefined;
		const read = () => {
			const ms = party.serverNow();
			clock = ms;
			if (!playheadRuns(anchor.state)) return;
			id = setTimeout(read, Math.ceil(Math.min(most, nextReadMs(ls, playheadSec(anchor, ms)))));
		};
		read();
		return () => clearTimeout(id);
	});
	const sec = $derived(playheadSec(now, clock));
	$effect(() => {
		const has = !!now.lyricsUrl;
		const id = turnId;
		lines = has ? null : [];
		if (!has) return;
		const ctl = new AbortController();
		void turnLyrics(id, ctl.signal).then((got) => {
			if (!ctl.signal.aborted) lines = got;
		});
		return () => ctl.abort();
	});
	const lyric = $derived(lyricAt(lines ?? [], sec));

	// §7.5: the count in people, and the two most recent names, once someone cheers.
	const names = $derived(cheers.cheering.length ? t.cheer.names(cheers.cheering[0]!, cheers.cheering[1]) : '');
	const cheered = $derived(t.cheer.ripple(cheers.people, names));
	// G-27 §3 (#5139): the line's first item, "4 people cheered", with its count bold.
	const lead = $derived(t.cheer.rippleParts(cheers.people, ''));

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
			<!-- #5195: "You're singing" is the heading, read but not drawn: the screen says it. Paused shows, as the news. -->
			<h1 class="tag-h" class:vh={!pausedBy} tabindex="-1" bind:this={heading}>
				{#if pausedBy}
					<Tag variant="warn" icon={Mic} label={t.turn.singing.paused(pausedBy.firstName)} />
				{:else}
					{t.turn.singing.tag}
				{/if}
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
							offline={offline}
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
				{#if !asPartner}<Button variant="quiet" size="mini" onclick={onend}
						><Skip aria-hidden="true" />{t.room.playback.endSong}</Button
					>{/if}
				<Button variant="quiet" size="mini" onclick={onsound} data-opener="sound"
					><Guide aria-hidden="true" />{asPartner ? t.turn.sound.guide : t.turn.singing.keyGuide}</Button
				>
				<span bind:this={restartBtn}
					><Button
						variant="quiet"
						size="mini"
						offline={offline}
						disabled={!!restartLock}
						disabledReason={restartLock ?? undefined}
						reasonToast
						onclick={() => void ask(true)}
						>{#if restartLock}<Lock aria-hidden="true" />{:else}<Restart aria-hidden="true" />{/if}{t.room.playback
							.restart}</Button
					></span
				>
			</div>
		{/if}

		<!-- Mounted for the whole screen, only its text changes, so the drop is announced (a region mounted with its
		  words isn't reliably read, #4704); the caption below is the visible half. -->
		<p class="vh" role="status">{party.tv === 'reconnecting' ? t.nowbar.tvReconnecting : ''}</p>
		<div class="lyrics" class:big={device.bigLyrics} data-region="turn-lyrics" aria-live="off">
			<!-- No caption while the TV is fine (#5195: the card is the lyrics); the Now bar's words while it is gone
			  (#4648). -->
			{#if party.tv === 'reconnecting'}
				<p class="cap"><AlertIcon aria-hidden="true" />{t.nowbar.tvReconnecting}</p>
			{/if}
			{#if now.state === 'instrumental'}
				<p class="line">{t.turn.singing.instrumental(mmss(Math.max(0, now.durationSec - sec)))}</p>
			{:else if !lines}
				<p class="line" aria-hidden="true"></p>
				<p class="next" aria-hidden="true"></p>
			{:else if !lines.length}
				<p class="line">{t.turn.singing.noLyrics}</p>
			{:else}
				<TurnLyric
					current={lyric.current}
					next={lyric.next}
					songMs={() => playheadSec(now, party.serverNow()) * 1000}
					playing={now.state === 'playing'}
					tick={clock}
				/>
			{/if}
		</div>

		<div class="progress" data-region="turn-progress">
			<div class="bar" data-mask="progress"><i style:--p={now.durationSec ? sec / now.durationSec : 0}></i></div>
			<p class="time"><span data-mask="time">{mmss(sec)}</span><span>{mmss(now.durationSec)}</span></p>
		</div>

		{#snippet countFirst()}<b class="count">{lead[0]}</b>{lead[1]}{/snippet}
		<!-- #5195: the words come with the first cheer; no "No cheers yet". The row keeps its height until then, so Report
		  lyrics doesn't move under the singer's thumb mid-song (#5234). -->
		<p class="cheers" data-region="turn-cheers">
			{#if cheers.people}<Clap aria-hidden="true" /><span><DotLine text={cheered} first={countFirst} /></span>{/if}
		</p>

		<div data-region="turn-report">
			<Button
				variant="quiet"
				size="mini"
				block
				onclick={() => onreport(now.state === 'instrumental' ? null : (lyric.current?.text ?? null))}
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
	/* With no tag drawn, the search icon takes the row's end itself. */
	.tag-h.vh + .find {
		margin-inline-start: auto;
	}
	.twin {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-xs);
	}
	/* A label never breaks; a pair too wide for the row wraps whole buttons (#4138). */
	.twin > :global(*) {
		flex: 1 1 calc(var(--enc-size-tile-rail) * 1.05);
		white-space: nowrap;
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
	/* The card's lines, here and in TurnLyric (the sung line's pink fill, §3.3 row 5). */
	.lyrics :global(:is(.line, .next)) {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-size: var(--enc-font-size-phone-title);
		line-height: var(--enc-font-line-height-snug);
		font-stretch: condensed;
		overflow-wrap: anywhere;
		/* A line's height even empty: the loading box, and the gap before a song's first line. */
		min-height: 1lh;
	}
	/* G-35's Bigger lyrics on my phone: the line you're singing at × 1.35. */
	.big :global(.line) {
		font-size: calc(var(--enc-font-size-phone-title) * 1.35);
	}
	.lyrics :global(.next) {
		color: var(--enc-color-text-dim);
	}
	/* 320 wide or 130 % text: one line shows (R4A-05). Below 360, so a 360 phone keeps both (#4733). */
	@media (width < 22.5em) {
		.lyrics :global(.next) {
			display: none;
		}
	}
	:global(html[data-text='130']) .lyrics :global(.next) {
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
		/* The icon's height or the line's, so the empty row is as tall as the filled one. */
		min-block-size: max(var(--enc-size-icon-sm), 1lh);
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.count {
		font-weight: var(--enc-font-weight-bold);
		color: var(--enc-color-text-primary);
	}
	.cheers :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		color: var(--enc-color-accent-cheer);
	}
	@media (prefers-reduced-motion: reduce) {
		.progress i {
			transition: none;
		}
	}
	:global(html[data-motion='reduce']) .progress i {
		transition: none;
	}
</style>
