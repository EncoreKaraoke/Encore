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
	import CheerButton from '$lib/client/cheer/CheerButton.svelte';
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
		strip
	}: Props = $props();

	const d = t.drawer;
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

<section
	class="nowcard"
	class:compact={compact}
	data-now-card={now ? (mine ? 'mine' : 'playing') : pre ? 'pre' : 'nothing'}
>
	{#if pre}
		<h3>{t.nowbar.preParty}</h3>
		<span class="start">
			<Button variant="secondary" size="tap" onclick={onsetup}
				><Settings />{toFix ? d.setupFix(toFix) : t.room.next.start}</Button
			>
		</span>
		<PlaybackRow {...playback} paused={false} mySong={false} />
	{:else if !now}
		<!-- #4079: the bar's own words; Find a song says "be first" on its own. -->
		<h3>{t.nowbar.nobody}</h3>
		{#if upNext}<p class="sub">{d.upNext(upNext.names, upNext.many)}</p>{/if}
		{#if !upNext}
			<span class="start"><Button size="tap" onclick={onfind}><Search />{t.line.findSong}</Button></span>
		{:else if onplay}
			<span class="start"><Button size="tap" onclick={onplay}><Play />{t.room.playback.play}</Button></span>
		{/if}
	{:else}
		<div class="head">
			<span class="av" class:duet={now.partner} aria-hidden="true">
				<SingerBubble person={now.singer} />
				{#if now.partner}<SingerBubble person={now.partner} />{/if}
			</span>
			<div class="tx">
				<h3>
					{now.song.title}{#if now.forRoom}<People
							role="img"
							aria-label={t.line.menuForRoom}
							class="room"
							data-for-room
						/>{/if}
				</h3>
				<!-- Compact, the byline is one line cut with "…", which never wraps: plain text, since DotLine's clipped,
				  unbreakable items would cut it with no ellipsis. -->
				<p>
					{#if compact}{byline}{:else}<DotLine text={byline} />{/if}
				</p>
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
		{#if !compact}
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
				<div class="time">
					<span>
						{#if paused}<Pause aria-hidden="true" />{d.pausedAt(formatClock(elapsedSec))}{:else}{formatClock(
								elapsedSec
							)}{/if}
					</span>
					<span>{formatRemaining(elapsedSec, now.durationSec)}</span>
				</div>
			{/if}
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
	h3 {
		margin: 0;
		font-size: var(--enc-font-size-phone-title);
		line-height: var(--enc-font-line-height-snug);
		letter-spacing: var(--enc-font-tracking-display);
		overflow-wrap: anywhere;
	}
	/* A room song (D-12 `forRoom`, #2982): People after the title, as on its line row (LineRow `.room`). Inline,
	   since Preflight makes an svg a block. */
	h3 :global(.room) {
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
	.compact h3,
	.compact .tx p {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		overflow-wrap: normal;
	}
	.compact h3 {
		font-size: var(--enc-font-size-phone-label);
	}
	/* #5063: at 130 % text a line held about 20 characters beside Clap and ▾, so the byline lost the artist mid-word
	   ("Bartholomew · Th…"). Each takes two lines there, wrapping between words, before any "…". */
	:global(html[data-text='130']) .compact h3,
	:global(html[data-text='130']) .compact .tx p {
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		white-space: normal;
	}
	/* Under 360 px that column was still narrower than one ordinary name ("Bartholom…"): Clap and ▾ stack beside it, so
	   it gets the Clap's width back. */
	@media (width < 22.5em) {
		:global(html[data-text='130']) .compact .head:has(> .cmp-clap) {
			display: grid;
			grid-template-columns: auto minmax(0, 1fr) auto;
			align-items: center;
			row-gap: var(--enc-space-2xs);
		}
		:global(html[data-text='130']) .compact .head:has(> .cmp-clap) > :is(.av, .tx) {
			grid-row: 1 / span 2;
		}
		:global(html[data-text='130']) .compact .head:has(> .cmp-clap) > :is(.cmp-clap, .more) {
			grid-column: 3;
		}
	}
	/* #5769: the phone's own bigger text (200 %) sets no data-text, and one line held "Mr B…" / "Th…". A card under
	   12em of its own text gets the same two lines and stack. */
	.compact {
		container-type: inline-size;
	}
	@container (width < 12em) {
		.compact h3,
		.compact .tx p {
			display: -webkit-box;
			-webkit-box-orient: vertical;
			-webkit-line-clamp: 2;
			line-clamp: 2;
			white-space: normal;
		}
		.compact .head:has(> .cmp-clap) {
			display: grid;
			grid-template-columns: auto minmax(0, 1fr) auto;
			align-items: center;
			row-gap: var(--enc-space-2xs);
		}
		.compact .head:has(> .cmp-clap) > :is(.av, .tx) {
			grid-row: 1 / span 2;
		}
		.compact .head:has(> .cmp-clap) > :is(.cmp-clap, .more) {
			grid-column: 3;
		}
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
