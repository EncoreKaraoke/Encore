<!-- G-24 §3.3 Singing (#5495): your song as a full-screen sheet over the app. A grab and ✕ close it (a swipe down on the
  head too), and the Now bar's mini-bar opens it again. The lyrics fill the height: the line being sung, its reading in
  Latin letters when there is one, and the next line dimmed. Under them the progress, who's cheering once someone does,
  and one row of icon controls: End song, Pause or Resume (#5615), Key and guide (G-26's sheet), Restart (which asks in
  place first). Report
  lyrics waits in the head's ⋯ menu (DL-BLD-97). Nothing here is optimistic: the screen moves on the server's
  `playback` delta. Beat data is never read on the singer's own phone (AR-41). -->
<script lang="ts">
	import { onMount, tick } from 'svelte';
	import DotLine from '$lib/components/enc/DotLine.svelte';
	import { t } from '$lib/copy';
	import { mmss } from '$lib/copy/format';
	import type { LyricLine, Now, PhoneCheers } from '$lib/party/phone-view';
	import type { PersonView, SongView } from '$lib/party/types';
	import { Button } from '$lib/components/ui/button';
	import SingerChip from '$lib/components/enc/singer/SingerChip.svelte';
	import Tag from '$lib/components/enc/tag/Tag.svelte';
	import Mic from '$lib/components/enc/icons/Mic.svelte';
	import Skip from '$lib/components/enc/icons/Skip.svelte';
	import Restart from '$lib/components/enc/icons/Restart.svelte';
	import Pause from '$lib/components/enc/icons/Pause.svelte';
	import Play from '$lib/components/enc/icons/Play.svelte';
	import Lock from '$lib/components/enc/icons/Lock.svelte';
	import Guide from '$lib/components/enc/icons/Guide.svelte';
	import More from '$lib/components/enc/icons/More.svelte';
	import Close from '$lib/components/enc/icons/Close.svelte';
	import { device } from '$lib/client/device.svelte';
	import Clap from '$lib/components/enc/icons/Clap.svelte';
	import AlertIcon from '$lib/components/enc/icons/Alert.svelte';
	import RowMenu from '$lib/components/enc/line-row/RowMenu.svelte';
	import { SheetDrag } from '$lib/components/enc/sheet/useSheetDrag.svelte';
	import { useSheetMove } from '$lib/client/shell/sheet-move';
	import TurnSong from './TurnSong.svelte';
	import TurnLyric from './TurnLyric.svelte';
	import { lyricAt, nextReadMs, turnLyrics } from './singing';
	import { gapAt, spansOfLines, type GapView } from './breaks';
	import Music from '$lib/components/enc/icons/Music.svelte';
	import { playheadRuns, playheadSec } from '$lib/playhead';
	import { motion } from '$lib/design/motion';
	import { party } from '$lib/party/store.svelte';
	import ScreenBanner from '$lib/client/shell/ScreenBanner.svelte';

	interface Props {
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
		/** #5495: ✕, the grab, or a swipe down: back to the app, the song still playing. */
		onclose: () => void;
		/** Opened from the Now bar: the sheet rises into place. Your turn's own arrival is in place, no rise. */
		rise?: boolean;
		/** The duet's joined partner's phone: End song and the key are the singer's (DL-OWN-11, #5337). */
		asPartner?: boolean;
		/** Why the partner's Restart and Pause are off: the room's `playback` lock (`cap('playback')`, as the drawer's). A
		 *  tap toasts it. */
		playLock?: string | null;
		/** #5615: Pause, or Resume while paused (`togglePause`). */
		onpause: () => void;
		/** #5676: Skip intro, solo or outro, offered in a long break. */
		onskipgap: (gap: GapView) => void;
	}
	let {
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
		onclose,
		rise = false,
		asPartner = false,
		playLock = null,
		onpause,
		onskipgap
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
		// Keyed on the URL itself, not on whether there is one: a lyrics fix is a new URL (#6258).
		const url = now.lyricsUrl;
		lines = url ? null : [];
		if (!url) return;
		const ctl = new AbortController();
		void turnLyrics(url, ctl.signal).then((got) => {
			if (!ctl.signal.aborted) lines = got;
		});
		return () => ctl.abort();
	});
	const lyric = $derived(lyricAt(lines ?? [], sec));
	// #5676: a long break, derived from the doc (DL-BLD-196). A joined partner has no Skip outro: it ends the song,
	// which is the singer's (DL-OWN-11).
	const spans = $derived(spansOfLines(lines ?? []));
	const brk = $derived(gapAt(spans, now.durationSec, sec));
	const skippable = $derived(!!brk?.skippable && !(asPartner && brk.part === 'outro'));
	let lyricsBox = $state<HTMLElement | null>(null);
	// §6: when the Skip goes from under focus, focus moves to the lyric card, never to the body.
	$effect.pre(() => {
		if (!skippable && lyricsBox?.contains(document.activeElement)) lyricsBox.focus({ preventScroll: true });
	});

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

	// The ⋯ menu (C6 RowMenu, as G-10's head): Report lyrics, with the line on the card when it was opened.
	let menuOpen = $state(false);
	let moreBtn = $state<HTMLButtonElement | null>(null);
	function closeMenu(away = false): void {
		menuOpen = false;
		if (!away) moreBtn?.focus();
	}

	// C9's one close rule (past half the height, or a fling down), from the head; the lyrics never drag it.
	// A swipe's close starts where the finger let go: the sheet stays there for the fall (`useSheetMove`).
	let pulled = 0;
	let held = $state(0);
	const drag = new SheetDrag(() => {
		held = pulled;
		onclose();
	});
	const dragMove = (e: PointerEvent): void => {
		drag.move(e);
		pulled = drag.offset;
	};
	useSheetMove();

	let heading = $state<HTMLElement | null>(null);
	onMount(() => heading?.focus({ preventScroll: true }));
</script>

<main
	data-region="turn"
	data-turn-screen="singing"
	data-screen="G-24"
	data-sheet="singing"
	data-dragging={drag.dragging ? '' : undefined}
	class:rise={rise}
	aria-label={t.turn.singing.label}
	style:transform={drag.offset || held ? `translateY(${drag.offset || held}px)` : undefined}
>
	<div class="bd">
		<!-- §3.3 row 1: S-01's banner above the head, so Try again comes first in focus order. -->
		<ScreenBanner />
		<div
			class="top"
			data-region="turn-top"
			role="presentation"
			onpointerdown={drag.down}
			onpointermove={dragMove}
			onpointerup={drag.up}
			onpointercancel={drag.up}
		>
			<button type="button" class="grab" aria-label={t.state.dragClose} onclick={() => !drag.consumeDrag() && onclose()}
				><span aria-hidden="true"></span></button
			>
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
			<button
				type="button"
				class="x"
				bind:this={moreBtn}
				aria-label={t.song.more(song.title)}
				aria-haspopup="menu"
				aria-expanded={menuOpen}
				onclick={() => (menuOpen ? closeMenu() : (menuOpen = true))}><More aria-hidden="true" /></button
			>
			<button type="button" class="x" data-region="turn-close" aria-label={t.state.close} onclick={onclose}
				><Close aria-hidden="true" /></button
			>
		</div>
		{#if menuOpen}
			<div class="menu" data-region="turn-report">
				<RowMenu
					label={song.title}
					opener={moreBtn ?? undefined}
					items={[
						{
							label: t.song.report.open,
							icon: AlertIcon,
							act: 'report',
							onselect: () => {
								menuOpen = false;
								onreport(now.state === 'instrumental' ? null : (lyric.current?.text ?? null));
							}
						}
					]}
					onclose={closeMenu}
				/>
			</div>
		{/if}

		<TurnSong song={song} mate={partner} />

		<!-- Mounted for the whole screen, only its text changes, so the drop is announced (a region mounted with its
		  words isn't reliably read, #4704); the caption below is the visible half. -->
		<p class="vh" role="status">{party.tv === 'reconnecting' ? t.nowbar.tvReconnecting : ''}</p>
		<div
			class="lyrics"
			class:big={device.bigLyrics}
			data-region="turn-lyrics"
			aria-live="off"
			tabindex="-1"
			bind:this={lyricsBox}
		>
			<!-- No caption while the TV is fine (#5195: the card is the lyrics); the Now bar's words while it is gone
			  (#4648). -->
			{#if party.tv === 'reconnecting'}
				<p class="cap"><AlertIcon aria-hidden="true" />{t.nowbar.tvReconnecting}</p>
			{/if}
			{#if brk}
				<!-- #5676 (§3.3 row 4, In a break): the line's slot is the Instrumental line, counting to the next line, or to
				  the song's end in the outro under the last sung line; Skip under it, inside the card. -->
				{#if brk.part === 'outro' && lyric.current}<p class="last" data-mask="lyric">{lyric.current.text}</p>{/if}
				<p class="brk" data-region="turn-break">
					<Music aria-hidden="true" /><span class="w">{t.turn.gap.instrumental}</span>
					<span class="n" data-mask="time">{mmss(brk.left)}</span>
				</p>
				{#if skippable}
					<span class="skip"
						><Button variant="secondary" size="tap" offline={offline} onclick={() => onskipgap(brk)}
							><Skip aria-hidden="true" />{t.turn.gap.skip[brk.part]}</Button
						></span
					>
				{/if}
				{#if brk.part !== 'outro' && lyric.next}<p class="next" data-mask="lyric">{lyric.next.text}</p>{/if}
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
		<!-- #5195: the words come with the first cheer; no "No cheers yet". The row keeps its height until then, so the
		  controls under it don't move under the singer's thumb mid-song (#5234). -->
		<p class="cheers" data-region="turn-cheers">
			{#if cheers.people}<Clap aria-hidden="true" /><span><DotLine text={cheered} first={countFirst} /></span>{/if}
		</p>

		{#if asking}
			<!-- §6: Escape on either button is Keep going. -->
			<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
			<div
				class="ask"
				data-region="turn-controls"
				role="group"
				aria-label={t.room.playback.restart}
				onkeydown={(e) => {
					if (e.key !== 'Escape') return;
					e.preventDefault();
					e.stopPropagation();
					void ask(false);
				}}
			>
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
			<!-- #5495: one row of icon controls, each named for what it does. -->
			<div class="icons" data-region="turn-controls">
				{#if !asPartner}<Button variant="quiet" size="tap" aria-label={t.room.playback.endSong} onclick={onend}
						><Skip aria-hidden="true" /></Button
					>{/if}
				<Button
					variant="quiet"
					size="tap"
					aria-label={now.state === 'paused' ? t.room.playback.resume : t.room.playback.pause}
					offline={offline}
					disabled={!!playLock}
					disabledReason={playLock ?? undefined}
					reasonToast
					onclick={onpause}
					>{#if playLock}<Lock aria-hidden="true" />{:else if now.state === 'paused'}<Play
							aria-hidden="true"
						/>{:else}<Pause aria-hidden="true" />{/if}</Button
				>
				<Button
					variant="quiet"
					size="tap"
					aria-label={asPartner ? t.turn.sound.guide : t.turn.sound.title}
					onclick={onsound}
					data-opener="sound"><Guide aria-hidden="true" /></Button
				>
				<span bind:this={restartBtn}
					><Button
						variant="quiet"
						size="tap"
						aria-label={t.room.playback.restart}
						offline={offline}
						disabled={!!playLock}
						disabledReason={playLock ?? undefined}
						reasonToast
						onclick={() => void ask(true)}
						>{#if playLock}<Lock aria-hidden="true" />{:else}<Restart aria-hidden="true" />{/if}</Button
					></span
				>
			</div>
		{/if}
	</div>
</main>

<style>
	/* The sheet: the whole screen, over the app (the tabs and the Now bar are under it). */
	main {
		box-sizing: border-box;
		display: flex;
		width: 100%;
		/* The screen on `/turn`; over a page, the overlay's box, which stops above the tabs (#5615). */
		height: var(--singing-h, 100dvh);
		/* On a short screen the column can be taller than it: it scrolls, nothing overlaps. */
		overflow-y: auto;
		background: var(--enc-phase-bg);
		transition: transform var(--enc-motion-duration-ui) var(--enc-motion-easing-out);
	}
	main[data-dragging] {
		transition: none;
	}
	/* #5495, #5515: opened from the Now bar it rises over the page you were on (an overlay, SingingOverlay, which also
	   takes it back down into the bar), as a sheet does (C9, `ui`). On `/turn`, closing to home falls in a view
	   transition (`useSheetMove`), the page it goes to already there. Reduce motion is a cut (the tokens' 0 ms). */
	main.rise {
		animation: singing-rise var(--enc-motion-duration-ui) var(--enc-motion-easing-out);
	}
	main {
		view-transition-name: singing-sheet;
	}
	:global(html[data-sheet-move]::view-transition-group(root)),
	:global(html[data-sheet-move]::view-transition-new(root)),
	:global(html[data-sheet-move]::view-transition-group(singing-sheet)) {
		animation: none;
	}
	:global(html[data-sheet-move]::view-transition-old(root)) {
		animation: none;
		opacity: 0;
	}
	:global(html[data-sheet-move]::view-transition-old(singing-sheet)) {
		animation: singing-fall var(--enc-motion-duration-ui) var(--enc-motion-easing-out) forwards;
	}
	@keyframes -global-singing-rise {
		from {
			transform: translateY(100%);
		}
	}
	@keyframes -global-singing-fall {
		to {
			transform: translateY(100%);
		}
	}
	.bd {
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		gap: var(--enc-space-md);
		width: 100%;
		/* At least the screen, and as tall as its parts when they are taller, its bottom padding included. */
		align-self: flex-start;
		min-height: 100%;
		padding: 0 var(--enc-space-base) var(--enc-space-lg);
		padding-bottom: calc(var(--enc-space-lg) + env(safe-area-inset-bottom, 0px));
	}
	/* Only the lyrics give up height; everything else keeps its own. */
	.bd > :global(*:not(.lyrics)) {
		flex-shrink: 0;
	}
	@media (min-width: 37.5em) {
		.bd {
			/* The prototype's moment column is 1.3 phones of content, with the inset outside it. */
			max-width: calc(var(--enc-size-phone) * 1.3 + var(--enc-space-base) * 2);
			margin-inline: auto;
		}
	}
	@media (min-width: 64em) {
		.bd {
			max-width: calc(var(--enc-size-phone) * 1.6 + var(--enc-space-base) * 2);
		}
	}
	/* The head: the grab on its top edge, your chip, and ⋯ and ✕ at its end. A touch drags the sheet down from here. */
	.top {
		position: relative;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-xs);
		min-height: var(--enc-size-tap);
		padding-top: var(--enc-space-lg);
		touch-action: none;
	}
	/* Its 44 px target hangs over the row's top, between the chip and ⋯ (neither is under it at 320). */
	.grab {
		appearance: none;
		position: absolute;
		z-index: 1;
		top: 0;
		left: 50%;
		transform: translateX(-50%);
		display: grid;
		place-items: center;
		width: calc(var(--enc-size-grab) * 2);
		height: var(--enc-size-tap-min);
		padding: 0;
		border: 0;
		background: transparent;
		cursor: pointer;
	}
	.grab span {
		width: var(--enc-size-grab);
		height: var(--enc-space-2xs);
		border-radius: var(--enc-radius-pill);
		background: var(--enc-color-border-strong);
	}
	.x {
		appearance: none;
		display: grid;
		place-items: center;
		flex: none;
		width: var(--enc-size-tap);
		height: var(--enc-size-tap);
		padding: 0;
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-pill);
		background: transparent;
		color: var(--enc-color-text-secondary);
		cursor: pointer;
	}
	.x :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	/* The tag at the row's end, ⋯ and ✕ after it; with no tag drawn, ⋯ takes the end itself. */
	.tag-h {
		margin: 0 0 0 auto;
		font-size: inherit;
		outline: none;
	}
	.tag-h.vh + .x {
		margin-inline-start: auto;
	}
	.menu {
		display: flex;
		justify-content: flex-end;
	}
	/* The lyrics take the height that's left; a short screen shows the sung line alone (its container's height). */
	.lyrics {
		flex: 1 1 0;
		/* Room for the sung line at least; under that the column scrolls. */
		min-height: calc(var(--enc-size-tap) * 3);
		container-type: size;
		display: flex;
		flex-direction: column;
		/* `safe`: lines taller than the card start at its top and scroll, never cut above it. */
		justify-content: safe center;
		gap: var(--enc-space-sm);
		overflow-y: auto;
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
	/* The card's lines, here and in TurnLyric (the sung line's pink fill, §3.3 row 5): large, the next one smaller and
	   dimmed. */
	.lyrics {
		--line: var(--enc-font-size-phone-display);
		--next: var(--enc-font-size-phone-heading);
	}
	/* 320 wide: a step down, as the You're up sign's (DL-BLD-105). */
	@media (width < 22.5em) {
		.lyrics {
			--line: var(--enc-font-size-phone-heading);
			--next: var(--enc-font-size-phone-title);
		}
	}
	.lyrics :global(:is(.line, .next)) {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-size: var(--line);
		line-height: var(--enc-font-line-height-snug);
		font-stretch: condensed;
		overflow-wrap: anywhere;
		/* A line's height even empty: the loading box, and the gap before a song's first line. */
		min-height: 1lh;
	}
	.lyrics :global(.next) {
		font-size: var(--next);
		color: var(--enc-color-text-dim);
	}
	/* #5676: the break line (icon, word, count; the count wraps under the word), the last sung line above it in the
	   outro, and Skip under it, start-aligned. */
	.lyrics:focus {
		outline: none;
	}
	.brk {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		column-gap: var(--enc-space-xs);
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-size: var(--enc-font-size-phone-heading);
		line-height: var(--enc-font-line-height-snug);
	}
	.brk :global(svg) {
		width: var(--enc-size-icon);
		height: var(--enc-size-icon);
		color: var(--enc-color-accent-late);
	}
	.brk .n {
		flex-basis: 100%;
		color: var(--enc-color-text-secondary);
		font-variant-numeric: tabular-nums;
	}
	.last {
		margin: 0;
		font-size: var(--enc-font-size-phone-title);
		font-weight: var(--enc-font-weight-bold);
		color: var(--enc-color-text-dim);
		overflow-wrap: anywhere;
	}
	.skip {
		align-self: flex-start;
	}
	.lyrics :global(.roman) {
		margin: 0;
		font-size: var(--enc-font-size-phone-body);
		color: var(--enc-color-text-secondary);
		overflow-wrap: anywhere;
	}
	/* G-35's Bigger lyrics on my phone: the line you're singing at × 1.35. */
	.big :global(.line) {
		font-size: calc(var(--line) * 1.35);
	}
	/* Too short for both lines (a landscape phone): the sung line alone (R4A-05). */
	@container (height < 12rem) {
		.lyrics :global(.next) {
			display: none;
		}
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
	/* The controls: icon circles, spread across the thumb's reach. */
	.icons {
		display: flex;
		justify-content: space-around;
		gap: var(--enc-space-xs);
	}
	.icons :global(button) {
		width: var(--enc-size-tap);
		padding: 0;
		border-radius: 50%;
	}
	.icons :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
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
	@media (prefers-reduced-motion: reduce) {
		.progress i {
			transition: none;
		}
	}
	:global(html[data-motion='reduce']) .progress i {
		transition: none;
	}
</style>
