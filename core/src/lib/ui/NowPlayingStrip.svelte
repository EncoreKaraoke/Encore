<script lang="ts">
	/* The dock's mini-player card: one tap-high row in every state, so the dock never changes height. Why it is not a
	   sheet, and what each state says: docs/FRONTEND.md, "The now-playing strip, and the sheet it replaced". */
	import Icon from '$lib/ui/Icon.svelte';
	import ReactionGlyph from '$lib/ui/ReactionGlyph.svelte';
	import ReactionRow, { CHEER_TRAY_MS } from '$lib/ui/ReactionRow.svelte';
	import { progressFraction } from '$lib/clock';
	import { swipe } from '$lib/ui/swipe';
	import type { ReactionKind } from '$lib/contract';
	import { processStageLabel } from '$lib/phrasing/process-phrasing';
	import { tick } from 'svelte';

	let {
		title,
		singerName,
		singerColor,
		elapsedSec,
		durationSec,
		hasSong,
		canStart,
		queueCount,
		waitingLine = processStageLabel('queued'),
		entryId = null,
		connected = true,
		onDeck = false,
		onreact,
		reactResting = false,
		onplay,
		saved = false,
		saveResting = true,
		onsave,
		sheetOpen = false,
		onsheet
	}: {
		title: string | null;
		singerName: string | null;
		singerColor: string | null;
		elapsedSec: number;
		durationSec: number;
		hasSong: boolean;
		canStart: boolean;
		queueCount: number;
		/** What a queue with nothing playable is waiting on: "Making karaoke…", or why no karaoke is coming. Worded by
		 * the layout from the fold the TV lobby reads, so the strip cannot say "Making karaoke…" under dead rows. */
		waitingLine?: string;
		/** The current entry: a song change closes the cheer tray, since its label named the singer before. */
		entryId?: string | null;
		/** False while the link is down: "Reconnecting…" takes the title slot. */
		connected?: boolean;
		/** You are On deck: "You're next" leads the line, before who sings what; the line links to your card. */
		onDeck?: boolean;
		onreact?: (kind: ReactionKind) => void;
		/** Your song, or the room switched reactions off: the Cheer key keeps its slot but is hidden and inert. */
		reactResting?: boolean;
		/** Starts the next playable song: the strip's one transport key, shown only with nothing playing. */
		onplay?: () => void;
		/** The song on stage is in your songs (proposal 36). */
		saved?: boolean;
		/** Your own song, or the link down: the heart keeps its slot, hidden and inert, like the Cheer key. */
		saveResting?: boolean;
		/** Save or unsave the song on stage. The layout flips `saved` at once and undoes it if the server refuses. */
		onsave?: () => void;
		/** The Queue sheet is open. */
		sheetOpen?: boolean;
		/** Open or close the Queue sheet. */
		onsheet?: () => void;
	} = $props();

	const fraction = $derived(progressFraction(elapsedSec, durationSec));
	const live = $derived(hasSong || queueCount > 0);
	// Offline the strip must show "Reconnecting…", so the Cheer key rests and an open tray closes.
	const canCheer = $derived(hasSong && !!onreact && !reactResting && connected);

	// The cheer tray swaps the strip's contents in place; it closes on a timeout, ✕, or the song stopping being cheerable.
	let cheering = $state(false);
	let cheerTimer: ReturnType<typeof setTimeout> | undefined;
	let strip = $state<HTMLElement | undefined>();
	let cheerKey = $state<HTMLButtonElement | undefined>();
	let metaLink = $state<HTMLAnchorElement | undefined>();
	// Every close hands focus back, or it falls to <body> with the tray's keys: to the Cheer key if live, else the line.
	const refocus = () => (cheerKey && !cheerKey.inert ? cheerKey : metaLink)?.focus();
	function closeCheers() {
		clearTimeout(cheerTimer);
		moreOpen = false;
		const had = cheering && !!strip?.contains(document.activeElement);
		cheering = false;
		if (had) void tick().then(refocus);
	}
	// The More sheet (#1467), a lazy chunk: it takes the tray's place and closes on the tray's own conditions.
	let Sheet = $state<typeof import('$lib/ui/ReactionSheet.svelte').default | undefined>();
	let moreOpen = $state(false);
	async function openMore() {
		clearTimeout(cheerTimer);
		Sheet ??= (await import('$lib/ui/ReactionSheet.svelte')).default;
		cheering = false;
		moreOpen = true;
	}
	function closeMore() {
		moreOpen = false;
		void tick().then(refocus);
	}
	function holdCheers() {
		clearTimeout(cheerTimer);
		cheerTimer = setTimeout(closeCheers, CHEER_TRAY_MS);
	}
	function openCheers() {
		cheering = true;
		holdCheers();
	}
	$effect(() => {
		void entryId;
		if (!canCheer) return;
		return closeCheers;
	});
	// Play gives its slot to the Cheer key when the song starts; focus follows, never to <body>.
	let playTapped = false;
	$effect(() => {
		if (!hasSong || !playTapped) return;
		playTapped = false;
		if (document.activeElement === document.body) refocus();
	});
</script>

<!-- Inline box, to cost `/` no CSS; the open tray narrows the padding so its six keys keep 44 px at 320. -->
<section
	class="strip"
	aria-label="Now playing"
	bind:this={strip}
	style="position: relative; display: flex; align-items: center; gap: var(--space-md); touch-action: none; container-type: inline-size; margin-bottom: var(--space-sm); border-radius: var(--radius-lg); overflow: hidden; background: var(--card)"
	style:padding-inline={cheering ? 'var(--space-2xs)' : 'var(--space-lg)'}
	use:swipe={{ up: () => onsheet && !sheetOpen && !cheering && onsheet() }}
>
	<!-- Not hit-tested, or it takes the top of the now-line's 44 px target. -->
	<i
		aria-hidden="true"
		style="position: absolute; inset: 4px 0 auto; margin: auto; width: 32px; height: 4px; border-radius: 2px; background: var(--ink-dim); opacity: 0.5; pointer-events: none"
	></i>
	<!-- Decoration, not a progressbar (the TV shows the clock); `?? 0`, since `scaleX(null)` drew it full with no song. -->
	<div
		class="rail"
		aria-hidden="true"
		style="position: absolute; inset: 0 0 auto; height: var(--space-3xs); background: var(--track-bg); pointer-events: none"
	>
		<div class="fill" style:transform="scaleX({fraction ?? 0})"></div>
	</div>

	{#if cheering && canCheer && onreact}
		<ReactionRow
			singerName={singerName}
			onreact={(kind) => {
				holdCheers();
				onreact(kind);
			}}
			onmore={() => void openMore()}
			onclose={closeCheers}
		/>
	{:else}
		<!-- A tap opens the Queue sheet (#1558); `href` stays for a phone without the sheet's chunk. -->
		<a
			class="meta"
			href="/queue"
			bind:this={metaLink}
			aria-expanded={onsheet ? sheetOpen : undefined}
			aria-controls={onsheet ? 'queue-sheet' : undefined}
			onclick={(e) => {
				if (!onsheet) return;
				e.preventDefault();
				onsheet();
			}}
		>
			{#if !connected}
				<!-- In the title slot, so a wifi blip never grows the dock; --warn, as the socket heals by itself. -->
				<span class="offline" role="status" aria-live="polite"><Icon name="warning" /> Reconnecting…</span>
			{:else if hasSong}
				<!-- Mounted empty, a live region whose words arrive, so a screen reader says it once. -->
				<span class="next" role="status">{onDeck ? "You're next" : ''}</span>
				<!-- Keyed, so a new song is new nodes rather than spans sliding sideways (a layout shift every song). -->
				{#key `${entryId}:${onDeck}`}
					<!-- The mic stays after "You're next", or it read as Theo being next (#1503). -->
					<span class="dot" style:color={singerColor ?? 'var(--accent)'}><Icon name="mic" /></span>
					<span class="who">{singerName ?? 'Someone'}</span>
					<span class="sep" aria-hidden="true">·</span>
					<span class="song">{title ?? 'Untitled'}</span>
				{/key}
			{:else if live}
				<!-- `.status` wraps to two lines: the waiting line can be a sentence; `.song` means a song is playing. -->
				<span class="status">{canStart ? 'Ready when you are' : waitingLine}</span>
			{:else}
				<span class="idle">Nothing playing</span>
			{/if}
		</a>

		<!-- The heart and Cheer keys keep their slots all song, hidden and inert when resting, so the line never moves. -->
		{#if hasSong}
			<div class="tp">
				<button
					class="btn heart"
					class:resting={saveResting}
					class:saved={saved}
					onclick={() => onsave?.()}
					inert={saveResting}
					aria-pressed={saved}
					aria-label="Save {title ?? 'this song'} to your songs"
				>
					<Icon name="heart" />
				</button>
				<button
					class="btn cheer-key"
					class:resting={!canCheer}
					bind:this={cheerKey}
					onclick={openCheers}
					inert={!canCheer}
					aria-label="Cheer for {singerName ?? 'the singer'}"
				>
					<span class="pic"><ReactionGlyph kind="clap" /></span>
				</button>
			</div>
		{:else if canStart && onplay}
			<!-- A room idle with a ready queue (after a server restart) waits for this tap. -->
			<div class="tp">
				<button class="btn primary play" onclick={() => ((playTapped = true), onplay())} aria-label="Play"
					><Icon name="play" /></button
				>
			</div>
		{/if}
	{/if}
	{#if moreOpen && Sheet && canCheer && onreact}
		<Sheet singerName={singerName} onreact={onreact} onclose={closeMore} />
	{/if}
</section>

<style>
	/* Large text (#1558): the singer, then the song, whose row "You're next" takes. An em container query, because a
	   media query's em ignores the root font-size. */
	@container (max-width: 15em) {
		.meta {
			flex-wrap: wrap;
		}
		.next,
		.song {
			flex-basis: 100%;
		}
		.next {
			order: 1;
		}
		.next:not(:empty) ~ .song,
		.sep {
			display: none;
		}
	}

	.fill {
		height: 100%;
		transform-origin: left center;
		background: var(--grad);
	}

	/* The whole line is the link, so the target is the full width the keys leave. */
	.meta {
		flex: 1 1 auto;
		/* Load-bearing: without it the nowrap title sizes the item and pushes the keys off a 320 screen. */
		min-width: 0;
		display: flex;
		align-items: center;
		gap: var(--space-xs);
		min-height: var(--tap);
		color: var(--ink);
		text-decoration: none;
		font-size: var(--ph-text-sm);
	}

	.dot {
		flex: 0 0 auto;
		line-height: 0;
	}

	/* Never shrinks, so a short name shows whole; a long one ellipsises at the cap, leaving the title room. */
	.who {
		font-weight: 600;
		white-space: nowrap;
		flex-shrink: 0;
		max-width: 60%;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.next {
		font-weight: 800;
		white-space: nowrap;
		flex-shrink: 0;
	}
	.next:empty {
		display: none;
	}
	.sep,
	.idle {
		color: var(--ink-dim);
	}

	/* One line, so the strip keeps its one height. */
	.offline {
		display: flex;
		align-items: center;
		gap: var(--space-xs);
		white-space: nowrap;
		color: var(--warn);
		font-weight: 600;
	}

	/* The title gives up width, not the name: a cut title still reads as the right song, a cut name as the wrong person. */
	.song {
		min-width: 4ch;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--ink-dim);
	}

	/* The waiting line wraps to two lines at most: it can be a sentence, and two lines fit in the one tap floor. */
	.status {
		min-width: 4ch;
		overflow: hidden;
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		line-height: var(--lh-snug);
		font-weight: 600;
	}

	.tp {
		flex: 0 0 auto;
		display: flex;
		align-items: center;
		gap: var(--space-2xs);
	}

	.btn {
		flex: 0 0 var(--tap);
		width: var(--tap);
		height: var(--tap);
		display: grid;
		place-items: center;
		padding: 0;
		border: 0;
		border-radius: var(--radius-pill);
		background: none;
		color: var(--ink);
	}

	/* The idle Play, the strip's one fill; --on-accent is the ink certified on --accent (5.09:1). */
	.btn.primary {
		background: var(--role-accent);
		color: var(--role-on-accent);
	}

	/* Saved is the filled mark in the accent, so the state is the shape as well as the colour. */
	.saved :global(svg) {
		color: var(--role-accent);
		fill: currentColor;
	}
	/* The cheers' own surface, so the key reads as the way into them. */
	.cheer-key {
		background: var(--card2);
	}

	/* `visibility` too, so a resting key is neither hit-tested nor found by a locator. */
	.btn.resting {
		opacity: 0;
		visibility: hidden;
	}

	.pic {
		width: calc(var(--tap) / 2);
		height: calc(var(--tap) / 2);
	}

	@media (prefers-reduced-motion: no-preference) {
		/* One --motion-tick per once-a-second write, so the fill glides rather than steps. */
		.fill {
			transition: transform var(--motion-tick) linear;
		}
		/* Resting is a fade in place, so it touches no layout. */
		.cheer-key,
		.heart {
			transition:
				opacity var(--motion-base) ease-out,
				visibility var(--motion-base);
		}
	}
</style>
