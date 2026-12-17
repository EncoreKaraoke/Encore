<!-- C1 NowPill (02 C1, C-NOW-01, C-NOW-04, C-NOW-05): the phone/tablet mini-player. A handle and one open button
  (who's singing, your status) open the drawer; Clap or Get ready sits on the right; a thin progress line runs along
  the bottom edge. What it says comes from pill() so the precedence is tested once. Wide (ENC-WIDE-001) the same
  element is the docked strip by CSS alone: no handle or hint, the progress line on top, and three zones, now · next
  and time left · Clap and Line and controls (WIDE.md). -->
<script lang="ts" module>
	import type { MyStatus, NowView } from '$lib/party/types';
	import type { PillInput } from './pill';
	import type { PullUp } from '$lib/components/enc/sheet/useSheetDrag.svelte';

	export interface NowPillProps {
		now: NowView | null;
		me: MyStatus;
		meId?: string;
		room: PillInput['room'];
		paused: boolean;
		connection: 'online' | 'reconnecting' | 'back';
		tv: PillInput['tv'];
		newDot: boolean;
		newReason?: string;
		hint: 'none' | 'line' | 'playing';
		/** Seconds into the song, for the progress line; the caller ticks it. */
		elapsedSec?: number;
		/** The room's reactions switch (`tvOnScreen.cheers`): off, no Clap at all (G-27 §11, 03 D-06). */
		reactions?: boolean;
		/** `from` is `row` for the row's open button: while you sing it opens the lyrics, where the handle opens the drawer. */
		onopen: (part: 'song' | 'line', from?: 'row') => void;
		/** The drawer or side panel it opens is up: the wide strip's Line and controls says so (G-18 §6). */
		expanded?: boolean;
		oncheer: () => void;
		/** Get ready, on "You're next": the caller opens On deck; the bar never goes there itself. None (on /turn): Clap. */
		onready?: () => void;
		/** #5495: the singer's mini-bar End; the caller asks first. */
		onend?: () => void;
		/** #5615: the singer's mini-bar Pause, or Resume while paused. Unset (offline, a locked partner): none. */
		onpause?: () => void;
		/** The Singing sheet is over the pill: it leaves the tab order (the tabs beside it stay). */
		covered?: boolean;
		/** D-26: one beat of the song on stage, ms, for the beat ring; absent keeps `motion.beat.default`. */
		beatMs?: number | null;
		/** The wide strip's middle zone (WIDE.md R2-06): the party's name (icon rail only), who's next, time left. */
		party?: string;
		nextName?: string;
		/** G-18 §6 (C-SHT-05): the drag up that reveals the drawer, on a phone or tablet (#4962). Unset, no drag. */
		pull?: PullUp;
	}
</script>

<script lang="ts">
	import { t } from '$lib/copy';
	import { formatClock, progressFraction } from '$lib/clock';
	import { Button } from '$lib/components/ui/button';
	import Mic from '$lib/components/enc/icons/Mic.svelte';
	import Host from '$lib/components/enc/icons/Host.svelte';
	import Wifi from '$lib/components/enc/icons/Wifi.svelte';
	import Sound from '$lib/components/enc/icons/Sound.svelte';
	import Up from '$lib/components/enc/icons/Up.svelte';
	import Queue from '$lib/components/enc/icons/Queue.svelte';
	import Skip from '$lib/components/enc/icons/Skip.svelte';
	import Pause from '$lib/components/enc/icons/Pause.svelte';
	import Play from '$lib/components/enc/icons/Play.svelte';
	import People from '$lib/components/enc/icons/People.svelte';
	import SingerBubble from '$lib/components/enc/singer/SingerBubble.svelte';
	import { slotColour } from '$lib/components/enc/singer/singer';
	import CheerButton from '$lib/client/cheer/CheerButton.svelte';
	import { useCheerCooldown } from '$lib/client/cheer/useCheerCooldown.svelte';
	import { pill } from './pill';

	let {
		now,
		me,
		meId,
		room,
		paused,
		connection,
		tv,
		newDot,
		newReason,
		hint,
		elapsedSec = 0,
		reactions = true,
		onopen,
		expanded = false,
		oncheer,
		onready,
		onend,
		onpause,
		covered = false,
		beatMs = null,
		party = '',
		nextName = '',
		pull
	}: NowPillProps = $props();

	const n = t.nowbar;
	const p = $derived(pill({ now, me, meId, room, paused, connection, tv, reactions, getReady: !!onready }));
	const frac = $derived(now && room.started ? progressFraction(elapsedSec, now.durationSec) : null);
	// The beat ring is for the room, not the singer's own phone (C-NOW-04).
	const beating = $derived(!!now && !paused && me.kind !== 'singing' && connection !== 'reconnecting');
	const dot = $derived(newDot && me.kind !== 'singing');
	// The strip's middle zone: who's next (not when it's you, the strip says so), and the song's time left.
	const leftSec = $derived(now && room.started ? Math.max(0, now.durationSec - elapsedSec) : null);
	const showNext = $derived(!!nextName && room.started && p.tone !== 'next');
	// G-18 §5, R4A-06: the first-time hint is line 2 for its 8 s, so it takes no room and covers nothing (#3215). Line 2
	// stays in the name. Not while offline, "You're next" or TV reconnecting, when line 2 is the news (the prototype's
	// `!next`).
	const hinted = $derived(hint !== 'none' && p.tone !== 'offline' && p.tone !== 'next' && tv === 'ok');
	// An empty line 2 adds no sentence, so line 1's join is the only one before what follows (#5149).
	const bare = $derived(!p.line2.strong && !p.line2.rest);

	const cooldown = useCheerCooldown();
	let said = $state('');
	function clap() {
		if (!cooldown.tap()) return;
		oncheer();
		said = cooldown.resting ? t.cheer.nice : t.cheer.sent(t.cheer.clap);
	}
</script>

<div class="nbpill" data-pill={p.tone ?? 'calm'} inert={covered}>
	<div
		class="pill"
		class:next={p.tone === 'next'}
		class:offline={p.tone === 'offline'}
		class:beat={beating}
		class:pulls={!!pull}
		class:mine={me.kind === 'singing'}
		style:--enc-motion-beat-default={beatMs ? `${beatMs}ms` : undefined}
		onpointerdown={pull?.down}
		onpointermove={pull?.move}
		onpointerup={pull?.up}
		onpointercancel={pull?.up}
		onclickcapture={pull?.click}
	>
		<button
			type="button"
			class="handle"
			aria-label={n.handleAria + (dot && newReason ? n.newReason(newReason) : '')}
			onclick={() => onopen(p.opens)}
			onkeydown={(e) => {
				// G-18 §6: ↑ on the handle pulls the drawer up, as the drag does.
				if (e.key !== 'ArrowUp') return;
				e.preventDefault();
				onopen(p.opens);
			}}
		>
			<span class="grab" aria-hidden="true"></span>
			{#if dot}<span class="dot" aria-hidden="true"></span>{/if}
		</button>
		<div class="row">
			<!-- Its name is its own text plus the hidden joins, so it reads as p.aria and keeps the visible words (C-NOW-05). -->
			<button type="button" class="open" onclick={() => onopen(p.opens, 'row')}>
				<span
					class="av"
					class:off={!now || connection === 'reconnecting' || p.soundOff}
					style:--c={now && !p.soundOff ? slotColour(now.singer.slot) : undefined}
					aria-hidden="true"
				>
					{#if connection === 'reconnecting'}<Wifi />{:else if p.soundOff}<Sound />{:else if now}<SingerBubble
							person={now.singer}
						/>{:else if !room.started}<Host />{:else}<Mic />{/if}
				</span>
				<span class="tx">
					<span class="l1" class:sign={p.signLine1}
						>{p.line1}{#if p.forRoom}<People aria-hidden="true" class="room" data-for-room /><span class="join"
								>{` (${t.line.menuForRoom})`}</span
							>{/if}<span class="join">{n.join}</span></span
					>
					<span class="l2" class:hinted={hinted} class:bare={bare}
						><span class="was"
							><!-- Keyed on the bold lead: a reused text node behind a lead that comes or goes starts somewhere
							else, which is a layout shift (CLAIM 11); new nodes are not. -->{#key p.line2.strong}{#if p.line2.strong}<b
										>{p.line2.strong}</b
									>{/if}{p.line2.rest}{/key}</span
						>{#if hinted}{#if !bare}<span class="join">{n.join}</span>{/if}<span class="hl"
								><Up aria-hidden="true" />{hint === 'line' ? n.hintLine : n.hintPlaying}</span
							>{/if}<span class="join"
							>{bare && !hinted ? '' : n.join} {me.kind === 'singing' ? n.openLyrics : n.openLine}</span
						></span
					>
				</span>
			</button>
			<span class="mid">
				{#if party}<span class="party">{party}</span>{/if}
				{#if showNext}<span>{n.next('')}<b>{nextName}</b></span>{/if}
				{#if leftSec !== null}<span class="num">{n.left(formatClock(leftSec))}</span>{/if}
			</span>
			{#if me.kind === 'singing' && (onpause || (p.action === 'end' && onend))}
				<span class="end"
					>{#if onpause}<Button
							variant="quiet"
							size="tap"
							aria-label={paused ? t.room.playback.resume : t.room.playback.pause}
							onclick={onpause}
							>{#if paused}<Play aria-hidden="true" />{:else}<Pause aria-hidden="true" />{/if}</Button
						>{/if}{#if p.action === 'end' && onend}<Button
							variant="quiet"
							size="tap"
							aria-label={t.room.playback.endSong}
							onclick={onend}><Skip aria-hidden="true" /></Button
						>{/if}</span
				>
			{:else if p.action === 'ready'}
				<span class="ready"><Button variant="primary" size="tap" onclick={onready}><Mic />{n.getReady}</Button></span>
			{:else if p.action === 'clap'}
				<span class="clap"><CheerButton name={p.singer} resting={cooldown.resting} onclick={clap} /></span>
				<p class="vh" role="status">{said}</p>
			{/if}
			<span class="side">
				<Button variant="quiet" size="tap" aria-expanded={expanded} onclick={() => onopen(p.opens)}>
					<Queue aria-hidden="true" /><span class="lbl">{n.lineAndControls}</span>
				</Button>
			</span>
		</div>
		{#if frac !== null}
			<span class="prog" aria-hidden="true"><i style:--p={frac.toFixed(3)}></i></span>
		{/if}
	</div>
</div>

<style>
	/* The prototype's insets (`.nbpill`, `.nowbar`: `md` on top). The handle keeps its 44 px target on the pill's top
	   edge and overlaps the inset above; the pill's top inset is the target's reach below the edge, so it never covers
	   the row's open button (a 30 px hit extent on the 48 px row otherwise, CLAIM 1). It is first in the DOM, so it
	   still reads and focuses before the row (QA-08). */
	.nbpill {
		position: relative;
		padding: var(--enc-space-md) var(--enc-space-sm) var(--enc-space-xs);
	}
	.pill {
		position: relative;
		display: grid;
		gap: var(--enc-space-3xs);
		/* 70 %: the handle's share below the edge (its translate's -30 %). */
		padding: calc(var(--enc-size-tap-min) * 0.7) var(--enc-space-xs) var(--enc-space-sm);
		border: var(--enc-border-hairline) solid var(--enc-color-border-strong);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-bar);
		box-shadow: var(--enc-depth-toast);
		backdrop-filter: blur(var(--enc-glow-blur-glass));
	}
	/* The drag up is the pill's own; the page doesn't scroll under it. */
	.pill.pulls {
		touch-action: none;
	}
	/* "You're next": the one time the pill gets loud (02 C1). */
	.pill.next {
		border: var(--enc-border-tube) solid var(--enc-color-accent-primary);
		--enc-glow-color: var(--enc-color-accent-primary);
		box-shadow: var(--enc-glow-sm), var(--enc-depth-toast);
	}
	.pill.offline {
		border-color: var(--enc-color-status-warn-fg);
	}

	/* The handle: a small bar in a 44 px target on the pill's top edge, 30 % of it above the edge as the prototype's
	   `.nbh`, so the bar sits inside the pill's top inset. */
	.handle {
		appearance: none;
		position: absolute;
		left: 50%;
		top: 0;
		transform: translate(-50%, -30%);
		width: calc(var(--enc-size-grab) * 2);
		height: var(--enc-size-tap-min);
		padding: 0;
		border: 0;
		background: transparent;
		display: grid;
		place-items: center;
		cursor: pointer;
		color: inherit;
		z-index: 1;
	}
	.grab {
		width: calc(var(--enc-size-grab) * 0.75);
		height: var(--enc-space-2xs);
		border-radius: var(--enc-radius-xs);
		background: var(--enc-color-border-strong);
		transition:
			background-color var(--enc-motion-duration-tap),
			width var(--enc-motion-duration-tap) var(--enc-motion-easing-out);
	}
	.handle:hover .grab,
	.handle:focus-visible .grab {
		background: var(--enc-color-accent-add);
		width: var(--enc-size-grab);
	}
	.dot {
		position: absolute;
		top: 50%;
		left: calc(50% + var(--enc-size-grab) * 0.375 + var(--enc-space-2xs));
		transform: translateY(-50%);
		width: var(--enc-space-sm);
		height: var(--enc-space-sm);
		border-radius: 50%;
		background: var(--enc-color-status-warn-fg);
		box-shadow: 0 0 0 var(--enc-border-tube) var(--enc-color-surface-bar);
	}

	/* The prototype's `.nbrow`: where the action doesn't fit beside the open button's basis (Get ready at 320), it
	   wraps to its own row, right-aligned, and the lines keep the pill's width. */
	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-2xs) var(--enc-space-xs);
		min-width: 0;
	}
	.row > .clap,
	.row > .ready,
	.row > .end {
		margin-left: auto;
	}
	.open {
		appearance: none;
		flex: 1 1 calc(var(--enc-size-tile-rail) * 1.35);
		min-width: 0;
		display: flex;
		align-items: center;
		gap: var(--enc-space-xs);
		min-height: var(--enc-size-tap);
		padding: 0;
		border: 0;
		border-radius: var(--enc-radius-sm);
		background: transparent;
		color: var(--enc-color-text-primary);
		text-align: left;
		cursor: pointer;
	}
	.av {
		position: relative;
		flex: none;
		display: grid;
		place-items: center;
		width: var(--enc-size-avatar);
		height: var(--enc-size-avatar);
		border-radius: 50%;
	}
	.av.off {
		border: var(--enc-border-line) dashed var(--enc-color-border-strong);
		color: var(--enc-color-text-secondary);
	}
	.av :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	/* The singer's bubble alone, so without the ring that parts stacked bubbles (the prototype's `.nowbar .av`). */
	.av :global(.bubble) {
		box-shadow: none;
	}
	/* C-NOW-04: the beat ring, only at peak while a song plays, in the singer's colour (the prototype's `--c`);
	   transform and opacity only. */
	:global(html[data-phase='peak']) .beat .av:not(.off)::after {
		content: '';
		position: absolute;
		inset: calc(var(--enc-border-tube) * -1);
		border-radius: 50%;
		border: var(--enc-border-tube) solid var(--c);
		animation: beat var(--enc-motion-beat-default) var(--enc-motion-easing-out) infinite;
	}
	@keyframes beat {
		from {
			opacity: 0.7;
			transform: scale(1);
		}
		to {
			opacity: 0;
			transform: scale(var(--enc-motion-beat-ring-scale));
		}
	}

	/* C-NOW-01: one line each, then "…" (two each at 130 % text); the full text is the button's name. One line is cut
	   where it runs out, not at its last space: a clamp's "…" left "Theo · Mr…" and a third of the line empty (#5806). */
	.tx {
		flex: 1;
		min-width: 0;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		/* The prototype's `.nowbar .tx`. */
		line-height: 1.3;
	}
	.l1,
	.l2 {
		overflow: hidden;
		overflow-wrap: anywhere;
		white-space: nowrap;
		text-overflow: ellipsis;
	}
	:global(html[data-text='130']) .l1,
	:global(html[data-text='130']) .l2 {
		display: -webkit-box;
		-webkit-box-orient: vertical;
		white-space: normal;
		-webkit-line-clamp: 2;
		line-clamp: 2;
	}
	/* #5063: line 1 as a sign ("You're next") takes one line, so line 2 has its third: beside Get ready, "After
	   Maximiliana's song." reads whole, and the pill is never taller than two lines each. */
	:global(html[data-text='130']) .l1.sign + .l2 {
		-webkit-line-clamp: 3;
		line-clamp: 3;
	}
	/* The name's joins: read, never seen, and inline so the browser adds no space before them. */
	.join {
		font-size: 0;
	}
	.l1 {
		font-weight: var(--enc-font-weight-semibold);
		font-size: var(--enc-font-size-phone-label);
	}
	.l2 {
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.l2 b {
		color: var(--enc-color-text-primary);
		font-weight: var(--enc-font-weight-bold);
	}
	/* A room song (D-12 `forRoom`, #2982): People after the title, as on its line row (LineRow `.room`). Inline,
	   since Preflight makes an svg a block. */
	.l1 :global(.room) {
		display: inline;
		width: 1em;
		height: 1em;
		margin-left: var(--enc-space-2xs);
		vertical-align: -0.125em;
		color: var(--enc-color-text-secondary);
	}
	.l1.sign {
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-stretch: condensed;
	}
	/* Above the handle (z-index 1): where its 44 px target reaches the action at 320, a tap is Get ready's or Clap's. */
	.clap,
	.ready,
	.end {
		position: relative;
		z-index: 2;
		display: flex;
		flex: none;
	}
	/* #5495, #5615: the singer's Pause and End, 48 px icon circles beside the song, each named for what it does. */
	.end {
		gap: var(--enc-space-2xs);
	}
	.end :global(button) {
		width: var(--enc-size-tap);
		padding: 0;
		border-radius: 50%;
	}
	.end :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	/* The pill's Clap is the prototype's small `.btn`: the bold sign face, `md` either side (over CheerButton's own). */
	.clap :global(.rx.clap) {
		padding-inline: var(--enc-space-md);
		background: var(--enc-color-surface-raised);
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-stretch: condensed;
		font-size: var(--enc-font-size-phone-small);
		/* `.btn`'s line box, so the label's baseline is the prototype's; the pill's alone (not the drawer's Clap). */
		line-height: 1.1;
	}
	/* The pill's Get ready is the prototype's small button, so line 1 keeps room at 320 px. */
	.ready :global(button) {
		padding-inline: var(--enc-space-md);
		font-size: var(--enc-font-size-phone-small);
		gap: var(--enc-space-2xs);
	}
	.ready :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	/* At 130 % text Clap is a 48 px circle so the pill keeps one row; its word stays in the button's name. */
	:global(html[data-text='130']) .clap :global(.rx) {
		width: var(--enc-size-tap);
		padding: 0;
		border-radius: 50%;
	}
	:global(html[data-text='130']) .clap :global(.rx span) {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
	/* #5805: at 200 % text (the row under 12em) the pill keeps one row, so with the tab bar it leaves the screen its
	   content: line 1 alone, cut with "…", and Clap or Get ready a 48 px circle beside it. Line 2 and the action's word
	   stay in the buttons' names; the drawer says them whole. */
	.row {
		container: nowrow / inline-size;
	}
	@container nowrow (width < 12em) {
		.open {
			flex-basis: 0;
		}
		.l1 {
			display: block;
			white-space: nowrap;
		}
		/* A sign ("You're next") reads whole on two lines rather than "You're…". */
		.l1.sign {
			display: -webkit-box;
			-webkit-box-orient: vertical;
			white-space: normal;
			-webkit-line-clamp: 2;
			line-clamp: 2;
		}
		.l2,
		.clap :global(.rx span) {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip-path: inset(50%);
			white-space: nowrap;
		}
		.clap :global(.rx),
		.ready :global(button) {
			width: var(--enc-size-tap);
			padding: 0;
			border-radius: 50%;
		}
		/* Get ready's word is a text node beside its icon, so it is drawn at no size, as the name's joins are. */
		.ready :global(button) {
			gap: 0;
			font-size: 0;
		}
	}

	.prog {
		position: absolute;
		left: var(--enc-space-md);
		right: var(--enc-space-md);
		bottom: 0;
		height: var(--enc-border-tube);
		border-radius: var(--enc-radius-xs);
		background: var(--enc-color-border-subtle);
		overflow: hidden;
		pointer-events: none;
	}
	.prog i {
		display: block;
		height: 100%;
		width: 100%;
		transform-origin: 0 50%;
		transform: scaleX(var(--p, 0));
		background: var(--enc-phase-accent, var(--enc-color-accent-add));
	}
	.next .prog i {
		background: var(--enc-color-accent-primary);
	}

	/* The hint in line 2 (the prototype's `.l2.hintl`); the line it stands in for is read, not seen. */
	.hinted .was {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
	/* Inline, so line 2's cut ("…", a clamp at 130 %) takes it at 320 rather than growing the pill. */
	.hl {
		color: var(--enc-color-accent-add);
		font-weight: var(--enc-font-weight-semibold);
		/* G-18 §8: the hint comes in on `ui`, out; reduce motion makes it instant (motion.css). */
		animation: hint-in var(--enc-motion-duration-ui) var(--enc-motion-easing-out) both;
	}
	@keyframes hint-in {
		from {
			opacity: 0;
		}
	}
	/* Inline too: Preflight makes every svg a block, which would put the hint's words on a line of their own. */
	.hl :global(svg) {
		display: inline;
		width: var(--enc-size-icon-xs);
		height: var(--enc-size-icon-xs);
		vertical-align: middle;
	}

	/* The strip's middle zone and its Line and controls are wide-only. */
	.mid,
	.side {
		display: none;
	}
	/* Tablet: the pill centred in the tab bar's column, 1.6 phones wide. */
	@media (width > 37.5em) {
		.nbpill {
			width: min(100%, calc(var(--enc-size-phone) * 1.6));
			margin-inline: auto;
		}
	}
	/* Wide: the docked strip along the bottom of the page column (WIDE.md decision 3). No handle, no pull-up, no hint;
	   the progress line on its top edge; its zones held to the content column. Only in the (client) layout's dock, so a
	   gallery's pills stay pills at any window width. */
	@media (width >= 64em) {
		:global([data-region='nowbar']) .nbpill {
			width: auto;
			margin: 0;
			padding: 0;
		}
		/* The strip keeps one row (the prototype's wide `.nbrow`). */
		:global([data-region='nowbar']) .row {
			flex-wrap: nowrap;
		}
		:global([data-region='nowbar']) .open {
			flex: 1;
		}
		:global([data-region='nowbar']) .pill {
			padding: var(--enc-space-sm) max(var(--enc-space-xl), (100% - var(--enc-size-content)) / 2);
			border: 0;
			border-top: var(--enc-border-hairline) solid var(--enc-color-border-strong);
			border-radius: 0;
			box-shadow: none;
		}
		/* You're next: a pink tube along the top edge, with Get ready. */
		:global([data-region='nowbar']) .pill.next {
			border: 0;
			border-top: var(--enc-border-tube) solid var(--enc-color-accent-primary);
			box-shadow: var(--enc-glow-sm);
		}
		:global([data-region='nowbar']) .pill.offline {
			border-top-color: var(--enc-color-status-warn-fg);
		}
		:global([data-region='nowbar']) .handle,
		:global([data-region='nowbar']) .hl {
			display: none;
		}
		/* No pull-up, so no hint: line 2 stays. */
		:global([data-region='nowbar']) .hinted .was {
			position: static;
			width: auto;
			height: auto;
			overflow: visible;
			clip-path: none;
			white-space: inherit;
		}
		/* An empty line 2 (Waiting, On deck: the page says your place) takes no line, so the strip stays one row and the
		   song sits level with the bubble, as the prototype's; its joins are still read. */
		:global([data-region='nowbar']) .l2.bare {
			font-size: 0;
		}
		:global([data-region='nowbar']) .prog {
			left: 0;
			right: 0;
			top: 0;
			bottom: auto;
			border-radius: 0;
		}
		:global([data-region='nowbar']) .mid {
			display: flex;
			flex: 0 1 auto;
			flex-wrap: wrap;
			justify-content: center;
			align-items: center;
			gap: 0 var(--enc-space-md);
			min-width: 0;
			font-size: var(--enc-font-size-phone-small);
			color: var(--enc-color-text-secondary);
		}
		.mid > span {
			white-space: nowrap;
		}
		.mid b {
			color: var(--enc-color-text-primary);
		}
		.num {
			font-variant-numeric: tabular-nums;
		}
		.party {
			display: none;
		}
		:global([data-region='nowbar']) .side {
			display: flex;
			flex: none;
		}
		/* The prototype's small `.btn` in the row, as Clap. */
		.side :global(button) {
			gap: var(--enc-space-2xs);
			padding-inline: var(--enc-space-md);
			font-size: var(--enc-font-size-phone-small);
		}
		.side :global(svg) {
			width: var(--enc-size-icon-sm);
			height: var(--enc-size-icon-sm);
		}
		/* The side panel open (ENC-WIDE-002, "say it once"): the strip keeps the singer and the song; your place, next,
		   time left, Clap and Line and controls are the panel's. */
		:global([data-region='nowbar'][data-sided]) .l2,
		:global([data-region='nowbar'][data-sided]) .mid,
		:global([data-region='nowbar'][data-sided]) .clap,
		:global([data-region='nowbar'][data-sided]) .side {
			display: none;
		}
	}
	/* 64–80em: the icon rail has no brand, so the strip names the party. */
	@media (width >= 64em) and (width < 80em) {
		:global([data-region='nowbar']) .party {
			display: inline;
			font-weight: var(--enc-font-weight-semibold);
			color: var(--enc-color-text-primary);
		}
		/* 130 % text: the progress line carries the time, and Line and controls is a 48 px icon (its name stays). */
		:global(html[data-text='130']) .mid .num {
			display: none;
		}
		:global(html[data-text='130']) .side :global(button) {
			width: var(--enc-size-tap);
			padding: 0;
			border-radius: 50%;
		}
		/* The label alone: Button's own spans hold the icon too. */
		:global(html[data-text='130']) .side .lbl {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip-path: inset(50%);
			white-space: nowrap;
		}
	}
</style>
