<script lang="ts">
	import type { Snippet } from 'svelte';
	import JoinBadge from './JoinBadge.svelte';
	import Icon from './TvIcon.svelte';
	import { lobbyLine, LOBBY_HEADLINE, type RosterMember } from './screen';
	import { processStageLabelAscii } from '$lib/phrasing/process-phrasing';
	import { joinAddressLabel } from './join-address';
	import type { UpForGrabsSong } from '$lib/contract';

	interface Props {
		/** Up for grabs (proposal 42): ready songs the room can take, under the line. */
		grabs?: UpForGrabsSong[];
		/** The host's switch: while on, the row's height is held even when empty, so the songs come and go with CLS 0. */
		grabsOn?: boolean;
		qrDataUrl: string;
		joinUrl: string;
		/** Present singers, already capped + ordered by `lobbyRoster`. */
		roster: RosterMember[];
		/** How many present singers did not fit in `roster`. */
		overflow?: number;
		// Queued entries whose karaoke is being MADE. `tvScreen()` routes a queued-but-unplayable entry HERE, so a
		// headline that only describes "nobody has picked" contradicts the phone's "Making karaoke…" card.
		pendingCount?: number;
		/** What the room is waiting on when turns are queued and NONE is being made (`stuckTurnsLines`). Without it
		 * a dead turn read "Making karaoke… this takes a minute" for as long as it sat there. */
		stuck?: { headline: string; next: string } | null;
		/** Without it, the state a latecomer walks in on is the one state with no typed way in. */
		roomCode?: string | null;
		/** A song being made is past its estimate (`etaSec < 0`): the phone's card says so, and so must this. */
		overdue?: boolean;
		/** The soonest song being made, in rotation: its singer and the wait core worded for the singer's phone. */
		making?: { name: string; wait?: string };
		/** ONE TV PER ROOM: on a copy, what stands where the QR does ("Make this the TV"); guests join from the TV's. */
		join?: Snippet;
	}

	let {
		grabs = [],
		grabsOn = false,
		qrDataUrl,
		joinUrl,
		roster,
		overflow = 0,
		pendingCount = 0,
		stuck = null,
		roomCode = null,
		overdue = false,
		making,
		join
	}: Props = $props();

	// A COUNT IS NOT THE CONSTRAINT — TOTAL WIDTH IS: `displayName` admits 32 characters, so nine long names already
	// overflow the two rows `max-height: 26vh` allows while a count rule sits quiet until 13. CHAR_BUDGET is
	// CHIP_STEPDOWN times a typical name, and both are read off the DATA, never a measurement of the rendered strip.
	// See docs/FRONTEND.md#the-attract-and-lobby-idles.
	const CHIP_STEPDOWN = 12;
	const CHAR_BUDGET = 120;
	const rosterChars = $derived(roster.reduce((n, m) => n + m.displayName.length, 0));
	const dense = $derived(roster.length > CHIP_STEPDOWN || rosterChars > CHAR_BUDGET);
	/* Stripping the query is what keeps the address to ONE line, so it cannot collide with a full roster below. */
	const joinShort = $derived(joinAddressLabel(joinUrl));
	/** Somebody has picked, it just is not singable yet. Different situation, different words. */
	const processing = $derived(pendingCount > 0);

	// From process-phrasing — the ONE guest-facing vocabulary, shared with the phone. The TV holds only a coarse
	// "something is processing" state, so it passes the least-committal in-flight value.
	const headline = $derived(
		processing
			? pendingCount === 1
				? processStageLabelAscii('queued')
				: `${processStageLabelAscii('queued')} - ${pendingCount} in line`
			: (stuck?.headline ?? LOBBY_HEADLINE)
	);

	// The line under the headline, only when it says something the headline does not (`screen.ts`, unit-tested).
	const sub = $derived(lobbyLine(processing, overdue, stuck?.next, making));
	// The last songs shown stay in the row while it fades out, so it never empties before it is gone.
	let shown = $state<UpForGrabsSong[]>([]);
	$effect.pre(() => {
		if (grabs.length) shown = grabs;
	});
</script>

<!--
	The roster is PRESENCE-derived, never the full singer table: that table is append-only and file-backed, so it would
	accumulate everyone who ever joined across nights.
-->
<div class="lobby">
	<div class="brand">Encore</div>
	<div class="stack-region">
		<!-- ONE COLUMN, each fact once: what to do, the songs to take, then the way in (QR, address, code). -->
		<div class="stack">
			<!-- Nobody has picked: a mic and "Pick a song" (#1468). -->
			<h1 class={{ idle: headline === LOBBY_HEADLINE }}>
				{#if headline === LOBBY_HEADLINE}<Icon name="mic" />{/if}{headline}
			</h1>
			<!-- Keyed on its words: centred text of a new length moved in place, a layout shift; a new line of the same
				height is not one. -->
			{#if sub}{#key sub}<p class="sub">{sub}</p>{/key}{/if}
			{#if grabsOn}
				<div class={['grabs', { on: grabs.length }]} data-testid="up-for-grabs">
					<span class="dim">Up for grabs</span>
					{#each shown as s (s.mediaId)}<span class="grab"><b>{s.title}</b>{s.artist}</span>{/each}
				</div>
			{/if}
			{#if join}
				{@render join()}
			{:else}
				<JoinBadge qrDataUrl={qrDataUrl} joinUrl={joinUrl} placement="hero" size="var(--tv-attract-qr)" />
			{/if}
			<!-- The address in TEXT as well as in the QR, so the lobby can still be joined when a camera will not scan. -->
			<p class="url">{joinShort}</p>
			{#if roomCode}
				<!-- The code chip (#1468): a # mark, then the code; "Room code" is its name. -->
				<p class="code" aria-label="Room code {roomCode}"><Icon name="hash" /><b class="code-v">{roomCode}</b></p>
			{/if}
		</div>
	</div>

	<!-- Who is here, once: the names are the count. -->
	{#if roster.length > 0}
		<div class={['strip', { dense }]}>
			{#each roster as member (member.id)}
				<!--
					An away singer is GREYED, not removed: a locked phone must not erase its owner from the one place a guest
					confirms the room saw them join. "away" is spelled OUT, because dimming alone is not legible across a room.
				-->
				<span class={['person', { away: member.state === 'away' }]}>
					<span class="swatch" style="--singer: {member.color}"></span><span class="name">{member.displayName}</span>
					{#if member.state === 'away'}<span class="tag">away</span>{/if}
				</span>
			{/each}
			{#if overflow}<span class="person dim">+{overflow} more</span>{/if}
		</div>
	{/if}
</div>

<style>
	.lobby {
		position: absolute;
		inset: 0;
		z-index: var(--z-tv-screen);
		display: flex;
		/* COLUMN, not a single centred box: the stack takes a flex region that ENDS where the strip begins, so the
		   strip's real height reserves its own band at every resolution. Centred across the full `inset: 0` box the two
		   intersected on short panels and the strip's chips painted over the typed join address. */
		flex-direction: column;
		/* The Spotlight ground: no gradient. The QR's quiet zone is the one lit surface on the screen. */
		background: var(--bg);
	}
	/* The stack owns all the space the strip does not, so on a short panel it slides UP out of the way. */
	.stack-region {
		flex: 1;
		min-height: 0;
		display: flex;
		align-items: center;
		justify-content: center;
	}
	.stack {
		display: flex;
		flex-direction: column;
		align-items: center;
		text-align: center;
		/* No flex `gap`: the rhythm is deliberately UNEVEN, and one gap would force all three intervals equal.
		   Per-child margins in vh instead, so the proportions hold at 720p and 4K. */
	}
	/* Quiet ink in the corner, attract's too: the screen's one job is the headline, not the name of the app. */
	.brand {
		position: absolute;
		top: var(--tv-safe-y);
		left: var(--tv-safe-x);
		font-weight: 800;
		font-size: var(--tv-body);
		color: var(--ink-dim);
	}
	h1 {
		font-size: var(--tv-phrase);
		font-weight: 800;
		letter-spacing: -0.02em;
		line-height: 1.04;
		margin: 0;
		max-width: 22ch;
		/* Two even lines, never one word left alone: "Can't make new karaoke right / now" at 1920. */
		text-wrap: balance;
	}
	.sub {
		font-size: var(--tv-body);
		color: var(--ink-dim);
		margin: 1.2vh 0 0;
	}
	.dim {
		color: var(--ink-dim);
	}
	.stack :global(.hero) {
		margin-top: 3.6vh;
	}
	/* Up for grabs: a fixed height, so the songs fading in or out move nothing. The room gold is the chorus's
	   (`--reel-room` in LyricsOverlay; chorus.test.ts holds the two equal). */
	/* ONE line, title then artist: the 720p lobby has no second line to spare. */
	.grabs {
		display: flex;
		align-items: baseline;
		gap: calc(var(--tv-label) * 1.2);
		height: calc(var(--tv-label) * 1.4);
		margin-top: 2.4vh;
		color: #ffdf7a;
		white-space: nowrap;
		opacity: 0;
	}
	.grabs.on {
		opacity: 1;
	}
	.grab {
		font-size: calc(var(--tv-label) * 0.8);
		max-width: 24ch;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.grab b {
		font-size: 1.25em;
		font-weight: 800;
		margin-right: 0.3em;
	}
	@media (prefers-reduced-motion: no-preference) {
		.grabs {
			transition: opacity var(--motion-slow);
		}
	}
	/* Same rule as attract's `.jt-url`: an address is ONE unbreakable token, sized to fit rather than wrapped. */
	.url {
		font-size: var(--tv-name);
		font-weight: 800;
		color: var(--ink);
		margin: 1.6vh 0 0;
	}
	/* The mic before "Pick a song", and the # before the code: a mark and its words on one centred line. The code's
	   `padding-left` matches its `letter-spacing`: tracking adds space after the last glyph too, and a centred line box
	   includes it. */
	.idle,
	.code {
		display: flex;
		align-items: center;
		gap: 0.3em;
	}
	.code {
		margin: 1vh 0 0;
		font-size: var(--tv-name);
		color: var(--ink-dim);
	}
	.code-v {
		color: var(--ink);
		font-weight: 800;
		letter-spacing: 0.18em;
		padding-left: 0.18em;
	}

	.strip {
		/* In normal flow, NOT `position: absolute`, so its height is part of layout and reserves the band above it. */
		flex: none;
		/* The BACKDROP is full-bleed but the CONTENT must not be: this padding carries the safe-area inset, or an
		   overscanning set crops the roster. It ALSO reserves the corner controls, which are absolute in the
		   bottom-right and ABOVE this strip in paint order — a wrapped roster's last chip landed under the fullscreen
		   button. Applied to BOTH sides, so the centred roster stays centred. */
		padding: 22px var(--tv-strip-corner-clear) calc(var(--tv-safe-y) * 0.6);
		display: flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-2xl);
		/* WRAP, never clip: the `.dense` step-down shrinks the chips rather than truncating the roster. */
		flex-wrap: wrap;
		/* TWO ROWS' HEIGHT FROM THE FIRST GUEST: the stack centres in what the strip leaves, so a strip that grew from
		   one row to two moved the whole lobby up (#1647). Two rows measure 126px at 720p (17.5vh) and a smaller share
		   above it; the rows sit at the floor's foot. A stuck turn's two-line headline still fits above it at 720p
		   (tv-lobby-fits). The cap stops the strip growing UPWARD into the corner controls. Deliberately NO
		   `overflow: hidden` — a hard clip silently ate roster members. */
		min-height: 17.6vh;
		max-height: 26vh;
		align-content: flex-end;
	}
	/* Written as `.dense .name` / `.dense .swatch`, so chip type and dot step down together. The GAP has to step down
	   by something a room can see from the sofa: it was the retired `xl`, which made 16 -> 14, a 1.14 step, while the
	   chip type beside it dropped --tv-name -> --tv-body, 1.509 / 1.132 = 1.333. `lg` makes the gap 16 -> 12, also
	   1.333, so the two halves of the step-down now move by the same factor. */
	.strip.dense {
		gap: var(--space-lg);
	}
	.strip.dense .name {
		font-size: var(--tv-body);
	}
	.strip.dense .swatch {
		width: 0.5em;
		height: 0.5em;
	}
	/* A NAME AND A DOT, not a pill: filled bordered chips made the bottom of the screen read as a row of buttons on a
	   surface with no input at all. */
	.person {
		display: inline-flex;
		align-items: center;
		gap: 0.42em;
		font-size: var(--tv-body);
		font-weight: 700;
		/* Bounded by the strip, not a character count, so a long name uses the room the row has (#1646). The NAME
		   ellipsises; the dot is the singer's identity, so it is flex:none and always shows. */
		max-width: 100%;
		min-width: 0;
	}
	.person .name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		min-width: 0;
	}
	/* The name greys to --ink-dim; the DOT keeps its HUE and is only alpha-dimmed below. That distinction is the point:
	   RECOLOURING the swatch would read as a different singer, where dimming it reads as the same singer, away. Opacity
	   is legal on that leaf precisely because it carries no text. */
	.person.away {
		color: var(--ink-dim);
		font-weight: 500;
	}
	.person.away .swatch {
		opacity: 0.55;
	}
	.tag {
		font-size: var(--tv-label);
	}
	.swatch {
		width: 0.62em;
		height: 0.62em;
		border-radius: 50%;
		flex: none;
		background: var(--singer);
		/* A hairline ring so the dot never dissolves: the picker's pinned lightness already guarantees 3:1, but this dot
		   is the ONLY thing separating one singer from another across a room. In `em`, so it tracks the name. */
		box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ink) 25%, transparent);
	}
</style>
