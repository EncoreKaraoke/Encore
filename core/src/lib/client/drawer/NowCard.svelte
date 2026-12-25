<!-- C1c NowCard (02 C1c, C-DRW-05): the drawer's song card. Who and what, the reactions accordion (C10a), progress
  and the playback row (C1d). While you sing, the room's cheers arrive as a ripple instead of reactions, and Skip is
  End song (the caller confirms). Nothing playing says so once, with one way forward. Client-only (AR-06). -->
<script lang="ts">
	import type { ComponentProps, Snippet } from 'svelte';
	import DotLine from '$lib/components/enc/DotLine.svelte';
	import type { NowView } from '$lib/party/types';
	import { t } from '$lib/copy';
	import { formatClock, formatRemaining, progressFraction } from '$lib/clock';
	import { Button } from '$lib/components/ui/button';
	import Clap from '$lib/components/enc/icons/Clap.svelte';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import Pause from '$lib/components/enc/icons/Pause.svelte';
	import Play from '$lib/components/enc/icons/Play.svelte';
	import Search from '$lib/components/enc/icons/Search.svelte';
	import Settings from '$lib/components/enc/icons/Settings.svelte';
	import People from '$lib/components/enc/icons/People.svelte';
	import SingerBubble from '$lib/components/enc/singer/SingerBubble.svelte';
	import SongArt from '$lib/components/enc/song-card/SongArt.svelte';
	import CheerButton from '$lib/client/cheer/CheerButton.svelte';
	import CheersRow from '$lib/client/cheer/CheersRow.svelte';
	import type { SentCheer } from '$lib/party/types';
	import ReactionsAccordion, { type Reaction } from '$lib/client/cheer/ReactionsAccordion.svelte';
	import { useCheerCooldown } from '$lib/client/cheer/useCheerCooldown.svelte';
	import PlaybackRow from './PlaybackRow.svelte';

	type Playback = Omit<ComponentProps<typeof PlaybackRow>, 'paused' | 'mySong'>;
	interface Props {
		/** The song on stage; null when nothing plays. */
		now: NowView | null;
		/** "Theo" or "Theo + Priya", as the line names them ("You" on your own song). */
		names: string;
		/** Seconds into the song, ticked by the caller from `positionAt`. */
		elapsedSec: number;
		/** You are singing it (or its duet partner): the ripple, not reactions; Skip is End song. */
		mine: boolean;
		/** You are its singer: End song and your own transport. A duet's joined partner is `mine` but not this (#5337). */
		sings?: boolean;
		/** The party hasn't started: the setup button, and the row says why it waits. */
		pre?: boolean;
		/** Setup checks still to fix, for the pre-party button. */
		toFix?: number;
		/** Nothing plays but someone is next: their names; null when the line is empty too. */
		upNext?: { names: string; many: boolean } | null;
		/** C-DRW-05: one row (avatar, title, Clap, ▾), for The line on a short or large-text screen. */
		compact?: boolean;
		/** While you sing: who cheered, people not taps. */
		cheers?: { count: number; names: string };
		/** The accordion's +4, bindable so the caller can keep it for the session. */
		rxOpen?: boolean;
		/** G-27: `off` when the room turned reactions off (no reaction control at all); `offline` keeps them, disabled. */
		reactions?: 'on' | 'off' | 'offline';
		roomReaction?: Reaction | null;
		playback: Playback;
		onreact: (r: Reaction) => void;
		onfind: () => void;
		onsetup?: () => void;
		/** #2980: nothing plays but a ready turn waits (behind a between-songs card); Play starts it. */
		onplay?: () => void;
		/** ▾ on the compact card: show the whole card. */
		onexpand?: () => void;
		/** #5676 H-05 §3: the Instrumental strip in a long break; not on the compact card. */
		strip?: Snippet;
		/** ENC-NGNOW-001: Now's unboxed block (layout B): the song's art, the time left, icon-only transport, then
		 *  `sound` and the cheers. The page's own `h1` leads, so the title is an `h2`. */
		page?: boolean;
		/** ENC-NGNOW-002: Now's Key and Guide row, under the transport. */
		sound?: Snippet;
		/** ENC-NGNOW-004 (#5906): with `page`, the one row over your turn's card: the art's thumb, the title and singer,
		 *  then the transport, small (now.md's now-b-upafter). */
		slim?: boolean;
		/** ENC-NGNOW-006, NEW-01: on Now, the cheers row in place of the accordion; `me.recentCheers` seeds it. */
		recentCheers?: readonly SentCheer[];
		oncheer?: (c: SentCheer) => void;
		/** The row's ⋯: the Cheers picker. */
		onmorecheers?: () => void;
		/** ENC-NGW-003: Now in place's line under the byline, your status as the band words it ("You're 3rd · in 2 songs"). */
		status?: string;
	}
	let {
		now,
		names,
		elapsedSec,
		mine,
		sings,
		pre = false,
		toFix = 0,
		upNext = null,
		compact = false,
		cheers,
		rxOpen = $bindable(false),
		reactions = 'on',
		roomReaction = null,
		playback,
		onreact,
		onfind,
		onsetup,
		onplay,
		onexpand,
		strip,
		page = false,
		sound,
		slim = false,
		recentCheers,
		oncheer,
		onmorecheers,
		status
	}: Props = $props();

	const d = t.drawer;
	const h = $derived(page ? 'h2' : 'h3');
	const paused = $derived(now?.state === 'paused');
	const frac = $derived(now ? progressFraction(elapsedSec, now.durationSec) : null);
	const singer = $derived(now?.singer.firstName ?? '');
	// A song with no artist (an untagged file) is just the names, never "Zed ·".
	const byline = $derived(now?.song.artist ? d.byline(names, now.song.artist) : names);

	// The compact card's Clap keeps the accordion's cooldown rule.
	const cooldown = useCheerCooldown();
	let said = $state('');
	function clap() {
		if (!cooldown.tap()) return;
		onreact('clap');
		said = cooldown.resting ? t.cheer.nice : t.cheer.sent(t.cheer.clap);
	}
</script>

{#snippet progress(n: NowView)}
	{#if frac !== null}
		<div
			class="prog"
			role="progressbar"
			aria-label={d.progressAria}
			aria-valuemin={0}
			aria-valuemax={100}
			aria-valuenow={Math.round(frac * 100)}
		>
			<i style:--p={frac.toFixed(3)}></i>
		</div>
		<!-- Now (layout B) shows the time left alone, and where it paused once it has. -->
		<div class="time">
			{#if paused || !page}
				<span>
					{#if paused}<Pause aria-hidden="true" />{d.pausedAt(formatClock(elapsedSec))}{:else}{formatClock(
							elapsedSec
						)}{/if}
				</span>
			{/if}
			<span class="left">{formatRemaining(elapsedSec, n.durationSec)}</span>
		</div>
	{/if}
{/snippet}

{#snippet cheering()}
	{#if mine}
		<!-- Nothing until the first cheer (less text); the live region is always there, so that one is announced. -->
		<div class="live" aria-live="polite">
			{#if cheers?.count}
				{@const [count, rest] = t.cheer.rippleParts(cheers.count, cheers.names)}
				<p class="rip">
					{#key cheers.count}<span class="ring" aria-hidden="true"></span>{/key}
					<Clap aria-hidden="true" />
					<!-- G-27 §3 (#5139): the count bold in text.primary, as the prototype's. -->
					<span><b class="count">{count}</b>{rest}</span>
				</p>
			{/if}
		</div>
	{:else if page && oncheer && onmorecheers}
		{#if reactions !== 'off'}
			<CheersRow
				recent={recentCheers}
				roomReaction={roomReaction}
				name={singer}
				offline={reactions === 'offline'}
				onsend={oncheer}
				onmore={onmorecheers}
			/>
		{/if}
	{:else}
		<ReactionsAccordion
			bind:open={rxOpen}
			roomReaction={roomReaction}
			disabled={reactions === 'off'}
			off={reactions === 'offline'}
			name={singer}
			onreact={onreact}
		/>
	{/if}
{/snippet}

<section
	class="nowcard"
	class:compact={compact}
	class:page={page}
	class:slim={page && slim}
	data-now-card={now ? (mine ? 'mine' : 'playing') : pre ? 'pre' : 'nothing'}
>
	{#if pre}
		<svelte:element this={h} class="h">{t.nowbar.preParty}</svelte:element>
		<span class="start">
			<Button variant="secondary" size="tap" onclick={onsetup}
				><Settings />{toFix ? d.setupFix(toFix) : t.room.next.start}</Button
			>
		</span>
		<PlaybackRow {...playback} paused={false} mySong={false} />
	{:else if !now}
		<!-- #4079: the bar's own words; Find a song says "be first" on its own. -->
		<svelte:element this={h} class="h">{t.nowbar.nobody}</svelte:element>
		{#if upNext}<p class="sub">{d.upNext(upNext.names, upNext.many)}</p>{/if}
		{#if !upNext}
			<span class="start"><Button size="tap" onclick={onfind}><Search />{t.line.findSong}</Button></span>
		{:else if onplay}
			<span class="start"><Button size="tap" onclick={onplay}><Play />{t.room.playback.play}</Button></span>
		{/if}
	{:else if page && slim}
		<div class="head">
			<span class="thumb"><SongArt song={now.song} size="row" /></span>
			<div class="tx">
				<!-- Not a heading: your turn's line under it is the page's. -->
				<b class="h" data-song-meta>{now.song.title}</b>
				<p>{names}</p>
			</div>
			<span class="ctl"><PlaybackRow {...playback} paused={paused} mySong={sings ?? mine} bare /></span>
		</div>
		<!-- #5676: the slim row keeps the Instrumental strip, so Skip solo/outro stays for everyone. -->
		{@render strip?.()}
	{:else}
		<div class="head">
			{#if page}
				<!-- Now's block leads with the song's art, as the mini-player's (NG-035). -->
				<span class="art"><SongArt song={now.song} size="tile" /></span>
			{:else}
				<span class="av" class:duet={now.partner} aria-hidden="true">
					<SingerBubble person={now.singer} />
					{#if now.partner}<SingerBubble person={now.partner} />{/if}
				</span>
			{/if}
			<div class="tx">
				<svelte:element this={h} class="h" data-song-meta>
					{now.song.title}{#if now.forRoom}<People
							role="img"
							aria-label={t.line.menuForRoom}
							class="room"
							data-for-room
						/>{/if}
				</svelte:element>
				<!-- Compact, the byline is one line cut with "…", which never wraps: plain text, since DotLine's clipped,
				  unbreakable items would cut it with no ellipsis. -->
				<p>
					{#if compact}{byline}{:else}<DotLine text={byline} />{/if}
				</p>
				{#if status}<p data-now-status>{status}</p>{/if}
			</div>
			{#if compact}
				{#if !mine && reactions !== 'off'}
					<span class="cmp-clap"
						><CheerButton
							name={singer}
							resting={cooldown.resting}
							disabled={reactions === 'offline'}
							onclick={clap}
						/></span
					>
					<p class="vh" role="status">{said}</p>
				{/if}
				<button type="button" class="more" aria-label={d.cardMoreAria} onclick={onexpand}>
					<Back aria-hidden="true" />
				</button>
			{/if}
		</div>
		{#if page}
			<!-- Now (layout B): progress and time left, the transport, Key and Guide, then the cheers. -->
			{@render progress(now)}
			<PlaybackRow {...playback} paused={paused} mySong={sings ?? mine} bare />
			{@render strip?.()}
			{@render sound?.()}
			{@render cheering()}
		{:else if !compact}
			{@render cheering()}
			{@render progress(now)}
			<PlaybackRow {...playback} paused={paused} mySong={sings ?? mine} />
			<!-- #5676: the Instrumental strip, under the row, so no fixed row moves. -->
			{@render strip?.()}
		{/if}
	{/if}
</section>

<style>
	/* Not `.card`: the app's global .card would box it. */
	.nowcard {
		display: grid;
		gap: var(--enc-space-sm);
		min-width: 0;
	}
	.h {
		margin: 0;
		font-size: var(--enc-font-size-phone-title);
		line-height: var(--enc-font-line-height-snug);
		letter-spacing: var(--enc-font-tracking-display);
		overflow-wrap: anywhere;
	}
	/* A room song (D-12 `forRoom`, #2982): People after the title, as on its line row (LineRow `.room`). Inline,
	   since Preflight makes an svg a block. */
	.h :global(.room) {
		display: inline;
		width: 1em;
		height: 1em;
		margin-left: var(--enc-space-2xs);
		vertical-align: -0.125em;
		color: var(--enc-color-text-secondary);
	}
	.sub,
	.tx p {
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.start {
		justify-self: start;
	}
	.start :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	.head {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		min-width: 0;
	}
	/* The head's own gap between the two (app.js puts both `.dav` straight in `.dhead`), less the overlap below. */
	.av {
		display: flex;
		flex: none;
		gap: var(--enc-space-sm);
	}
	/* A duet's second avatar overlaps the first, ringed in the card's colour. */
	.duet :global(.bubble + .bubble) {
		margin-left: calc(var(--enc-space-md) * -1);
		box-shadow: 0 0 0 var(--enc-border-tube) var(--enc-color-surface-base);
	}
	.tx {
		flex: 1;
		min-width: 0;
	}
	.compact .h,
	.compact .tx p {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		overflow-wrap: normal;
	}
	.compact .h {
		font-size: var(--enc-font-size-phone-label);
	}
	/* Now (layout B): the prototype's `[data-meta="song"]`, its art 5.5rem beside the title, `md` apart, and the
	   time left at the progress bar's end. */
	.page {
		gap: var(--enc-space-md);
	}
	.page .head {
		gap: var(--enc-space-md);
	}
	.art {
		flex: none;
		width: 5.5rem;
	}
	.page .tx p {
		font-size: var(--enc-font-size-phone-body);
	}
	.page .time {
		gap: var(--enc-space-sm);
		font-size: var(--enc-font-size-phone-small);
	}
	.page .left {
		margin-inline-start: auto;
	}
	/* now-b-upafter's playing row: one line, a hairline under it, the transport's 44 px circles at its end. */
	.slim {
		padding-bottom: var(--enc-space-md);
		border-bottom: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	.slim .h {
		display: block;
		font-size: var(--enc-font-size-phone-body);
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}
	.slim .tx p {
		font-size: var(--enc-font-size-phone-small);
	}
	.thumb,
	.ctl {
		flex: none;
	}
	.thumb {
		width: var(--enc-size-tap);
	}
	.ctl > :global(div) {
		container-type: normal;
	}
	.ctl :global([role='group']) {
		flex-wrap: nowrap;
		gap: var(--enc-space-2xs);
	}
	.ctl :global(button > span:first-child) {
		width: var(--enc-size-tap);
		height: var(--enc-size-tap);
	}
	.page .prog i {
		background: var(--enc-color-accent-primary);
		--enc-glow-color: var(--enc-color-accent-primary);
	}
	/* The compact Clap is a 48 px circle; its word stays for screen readers in the button's name. */
	.cmp-clap {
		display: flex;
		flex: none;
	}
	.cmp-clap :global(.rx) {
		flex: none;
		width: var(--enc-size-tap);
		padding: 0;
		border-radius: 50%;
	}
	.cmp-clap :global(.rx span) {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
	.more {
		appearance: none;
		flex: none;
		display: grid;
		place-items: center;
		width: var(--enc-size-tap);
		height: var(--enc-size-tap);
		padding: 0;
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: 50%;
		background: var(--enc-color-surface-raised);
		color: var(--enc-color-text-primary);
		cursor: pointer;
	}
	/* ▾: the prototype's chevron turned down; the rest of the card opens below. */
	.more :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		transform: rotate(-90deg);
	}

	/* The live wrapper takes no box, so the empty ripple leaves no gap in the card's grid. */
	.live {
		display: contents;
	}
	.rip {
		position: relative;
		justify-self: start;
		display: flex;
		align-items: center;
		gap: var(--enc-space-xs);
		margin: 0;
		padding: var(--enc-space-xs) var(--enc-space-md);
		border-radius: var(--enc-radius-pill);
		background: var(--enc-color-surface-sunken);
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.count {
		font-weight: var(--enc-font-weight-bold);
		color: var(--enc-color-text-primary);
	}
	.rip :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		flex: none;
		color: var(--enc-color-accent-cheer);
	}
	/* A new cheer rings the ripple once; only the ring's opacity moves (DS-24). */
	.ring {
		position: absolute;
		inset: 0;
		border-radius: inherit;
		pointer-events: none;
		opacity: 0;
		box-shadow: 0 0 0 var(--enc-border-tube) var(--enc-color-accent-cheer);
		animation: ring var(--enc-motion-duration-ui) var(--enc-motion-easing-out);
	}
	@keyframes ring {
		30% {
			opacity: 1;
		}
	}

	.prog {
		height: var(--enc-space-xs);
		border-radius: var(--enc-radius-pill);
		background: var(--enc-color-border-subtle);
		overflow: hidden;
	}
	.prog i {
		display: block;
		height: 100%;
		width: 100%;
		transform-origin: 0 50%;
		transform: scaleX(var(--p, 0));
		background: var(--enc-color-accent-add);
		--enc-glow-color: var(--enc-color-accent-add);
		box-shadow: var(--enc-glow-sm);
		transition: transform var(--enc-motion-duration-ui) linear;
	}
	.time {
		display: flex;
		justify-content: space-between;
		font-size: var(--enc-font-size-phone-min);
		color: var(--enc-color-text-secondary);
		font-variant-numeric: tabular-nums;
	}
	.time span {
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-3xs);
	}
	.time :global(svg) {
		width: var(--enc-size-icon-xs);
		height: var(--enc-size-icon-xs);
	}
</style>
