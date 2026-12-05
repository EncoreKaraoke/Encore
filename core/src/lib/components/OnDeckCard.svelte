<script lang="ts">
	/* YOUR CARD on /queue (redesign steps 5 and 5b): the Spotlight, filled in your colour. "You're next" while the song
	   before yours plays, setting the key and guide it will START in (the entry's preset), with "Not yet" once; then
	   "You're up" while it plays, the same rows driving the live song. ONE BOX FOR BOTH MOMENTS: the route keeps this one
	   instance across the handoff and both moments draw the same rows, so the card never changes height when your song
	   starts (#1154). PRESENTATIONAL: the route owns the queue ops, the commands and the heads-up timing. */
	import { MAX_KEY_SHIFT, type SongProfile } from '$lib/contract';
	import { YOURE_UP } from '$lib/phrasing/turn-phrasing';
	import { songFacts } from '$lib/song-facts';
	import Spotlight from '$lib/ui/Spotlight.svelte';
	import GuideSegments from '$lib/ui/GuideSegments.svelte';
	import Icon from '$lib/ui/Icon.svelte';
	import { Button } from '$lib/components/ui/button';
	import { keyStepName } from '$lib/phrasing/row-action-names';
	import { resolve } from '$app/paths';
	import { formatClock, formatRemaining, progressFraction } from '$lib/clock';

	interface Props {
		/** 'up' once your song is the one playing: the same card, now on the live song. */
		moment?: 'on-deck' | 'up';
		/** The turn the card is for: a guide pick never carries onto the next one. */
		entryId: string;
		title: string;
		artist?: string | null;
		profile: SongProfile | null;
		keyShift: number;
		/** The guide level shown, 0..1. */
		guideLevel: number | null;
		guideAvailable: boolean;
		/** False when the room turned key shift off: the keycaps stay in place, disabled. */
		keyAvailable?: boolean;
		/** Up only: the song whose details and lyrics page opens from the slot "Not yet" holds on deck. */
		detailsId?: string | null;
		/** "~2 min"; absent when the current song's length is unknown. */
		timeLeft?: string | null;
		/** The last stretch of the song before: the card says so. */
		headsUp: boolean;
		singerColor: string;
		/** Who "Not yet" lets go first; absent hides the button (spent, or nobody ready behind). */
		notYetName?: string | null;
		onkey: (next: number) => void;
		/** A level, or null for the room's (the More panel). Returns false when the pick never reached the wire. */
		onguide: (level: number | null) => boolean | void;
		onnotyet: () => void;
		/** Up only (#1558): the playing song's clock, and the transport that is the singer's, Restart with it. */
		elapsedSec?: number;
		durationSec?: number;
		isPlaying?: boolean;
		transport?: { restart: () => void; toggle: () => void; skip: () => void };
	}
	let {
		moment = 'on-deck',
		entryId,
		title,
		artist,
		profile,
		keyShift,
		guideLevel,
		guideAvailable,
		keyAvailable = true,
		detailsId = null,
		timeLeft,
		headsUp,
		singerColor,
		notYetName,
		onkey,
		onguide,
		onnotyet,
		elapsedSec = 0,
		durationSec = 0,
		isPlaying = false,
		transport
	}: Props = $props();
	const shownSec = $derived(Math.min(elapsedSec, durationSec));

	const facts = $derived(songFacts(profile, keyShift));
	const up = $derived(moment === 'up');
	const keyWords = $derived(
		[facts.keyShifted ? `${facts.keyOriginal} → ${facts.keySounding}` : facts.keyOriginal, facts.rangeText]
			.filter(Boolean)
			.join(' · ')
	);
	// No "After Maya" (#1468): the Now row right under the card names her with her dot.
	const meta = $derived(up ? 'Your song' : 'On deck');
	/* The height it had on deck holds once it is up: a wrapped "Not yet" at 320 would otherwise make the up card
	   shorter and pull everything under it up at the handoff. */
	let box = $state<HTMLElement>();
	let height = $state(0);
	let deckHeight = $state(0);
	// The guide's More panel (#1464); its open height is not the card's, so the hold below never takes it.
	let guideMore = $state(false);
	const moreId = $props.id();
	// Loaded on first open; a plain import rather than {#await}, whose runtime /queue would otherwise ship.
	let GuideMore = $state<typeof import('$lib/ui/GuideMore.svelte').default | null>(null);
	function toggleMore() {
		guideMore = !guideMore;
		if (guideMore) void import('$lib/ui/GuideMore.svelte').then((m) => (GuideMore = m.default));
	}
	$effect(() => {
		if (!up && !guideMore) deckHeight = height;
	});
	// "Not yet" leaves at the handoff; focus on it would drop to <body>, so it goes to the card's first live key.
	let refocus = false;
	$effect.pre(() => {
		if (up) refocus = !!box?.querySelector('.foot')?.contains(document.activeElement);
	});
	$effect(() => {
		if (up && refocus) box?.querySelector<HTMLElement>('.keys button:enabled')?.focus();
		refocus = false;
	});
</script>

<div
	class={['deck', { 'heads-up': headsUp || up, up }]}
	bind:this={box}
	bind:offsetHeight={height}
	style:min-height={up && deckHeight ? `${deckHeight}px` : undefined}
>
	<Spotlight
		moment="on-deck"
		label={up ? 'Your song' : 'On deck'}
		colour={singerColor}
		title={up ? YOURE_UP : 'You’re next'}
		meta={meta}
		metaEnd={timeLeft && !headsUp && !up ? timeLeft : undefined}
	>
		<!-- Your song's progress (#1558): a rail on the card's top edge, and the clock in its top row: no row is added. -->
		{#if up && durationSec > 0}
			<div class="bar" aria-hidden="true">
				<i style:transform="scaleX({progressFraction(shownSec, durationSec) ?? 0})"></i>
			</div>
			<span class="clock">{formatClock(shownSec)} · {formatRemaining(shownSec, durationSec)}</span>
		{/if}
		<!-- Spoken once per switch; the headline above is not a live region. -->
		<span class="vh" role="status">{up ? YOURE_UP : headsUp ? 'You’re next' : ''}</span>
		<p class="song">
			{title}{#if artist}<span class="artist">&nbsp;— {artist}</span>{/if}
		</p>

		<div class="row ctl">
			<!-- The key words are always a line, so a key tap changes words rather than adding a row. -->
			<span class="lab">
				<span class="control-label">{facts.keyLabel}</span>
				<small>{keyWords || 'Original'}</small>
			</span>
			<div class="keys">
				<Button
					size="tap"
					variant="keycap"
					disabled={!keyAvailable || keyShift <= -MAX_KEY_SHIFT}
					aria-label={keyStepName(-1, title)}
					onclick={() => onkey(keyShift - 1)}><Icon name="minus" /></Button
				>
				<Button
					size="tap"
					variant="keycap"
					disabled={!keyAvailable || keyShift >= MAX_KEY_SHIFT}
					aria-label={keyStepName(1, title)}
					onclick={() => onkey(keyShift + 1)}><Icon name="plus" /></Button
				>
			</div>
		</div>

		<div class="row">
			<span class="control-label">Guide</span>
			<GuideSegments
				level={guideLevel}
				scope={entryId}
				disabled={!guideAvailable}
				onpick={onguide}
				moreId={moreId}
				moreOpen={guideMore}
				onmore={toggleMore}
			/>
		</div>
		{#if guideMore && guideAvailable && GuideMore}
			<GuideMore id={moreId} level={guideLevel} scope={entryId} onset={onguide} onclose={() => (guideMore = false)} />
		{/if}

		<!-- One reserved slot: "Not yet" on deck; once it plays, your transport (#1558) and the song's details. -->
		<div class="foot">
			{#if up}
				{#if transport}
					<div class="tp" role="group" aria-label="Playback">
						<Button size="tap" variant="keycap" aria-label="Restart" onclick={transport.restart}
							><Icon name="restart" /></Button
						>
						<Button size="tap" variant="keycap" aria-label={isPlaying ? 'Pause' : 'Play'} onclick={transport.toggle}
							><Icon name={isPlaying ? 'pause' : 'play'} /></Button
						>
						<Button size="tap" variant="keycap" aria-label="Skip" onclick={transport.skip}><Icon name="next" /></Button>
					</div>
				{/if}
				{#if detailsId}
					<a
						class="more"
						aria-label="Song details and lyrics"
						href={resolve('/(client)/song/[mediaId]', { mediaId: detailsId })}><Icon name="info" size="1.5em" /></a
					>
				{/if}
			{:else if notYetName}
				<button type="button" class="notyet" aria-label="Not yet — let {notYetName} go first" onclick={onnotyet}
					>Let {notYetName} go first</button
				>
			{/if}
		</div>
	</Spotlight>
</div>

<style>
	/* Everything on the fill takes the stop's certified ink (`--on-spot`), the keycaps' boundary too, and the dim lines
	   are it at 80%, the floor that clears 4.5:1 on all 48 stops. On the section, where Spotlight sets --on-spot. */
	.deck :global(.spotlight) {
		--ink: var(--on-spot);
		--ink-dim: color-mix(in srgb, var(--on-spot) 80%, var(--spot));
		--control-line: var(--on-spot);
		--line-strong: color-mix(in srgb, var(--on-spot) 50%, var(--spot));
		--ring: var(--on-spot);
	}

	.song {
		margin: 0;
		font-size: var(--type-title);
		font-weight: 600;
		line-height: var(--lh-tight);
	}
	.artist {
		font-weight: 400;
		color: var(--ink-dim);
	}

	.row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--step-12);
		min-height: 56px;
		margin-top: var(--step-8);
	}
	.row + .row {
		margin-top: 0;
		border-top: 1px solid color-mix(in srgb, var(--on-spot) 14%, transparent);
	}
	.lab small {
		display: block;
		font-size: var(--type-meta);
		font-weight: 600;
		color: var(--ink-dim);
	}
	.keys {
		display: flex;
		gap: var(--step-8);
	}

	.foot {
		display: flex;
		justify-content: center;
		gap: var(--step-8);
		min-height: var(--tap);
		margin-top: var(--step-8);
	}
	/* Your song's progress and transport, in the card's own ink (#1558); the rail takes no layout. */
	.bar {
		position: absolute;
		top: var(--step-4);
		inset-inline: var(--step-16);
		height: var(--space-2xs);
		border-radius: var(--radius-pill);
		background: color-mix(in srgb, var(--on-spot) 25%, transparent);
		overflow: hidden;
	}
	.bar i {
		display: block;
		height: 100%;
		transform-origin: left center;
		background: var(--on-spot);
	}
	.tp {
		display: flex;
		gap: var(--step-16);
	}
	/* The clock sits at the top row's end, out of flow: a new node at the handoff, never a moved one. */
	.clock {
		position: absolute;
		top: var(--step-16);
		inset-inline-end: var(--step-16);
		font-size: var(--type-meta);
		font-weight: 600;
		line-height: var(--lh-snug);
		font-variant-numeric: tabular-nums;
		opacity: 0.8;
	}
	/* Too narrow for the label and the clock (320 at 200% text, #1636): the label goes, "You're up" already says it.
	   Hidden, not removed, so the row keeps its height. An em query: it follows the text size. */
	.deck {
		container-type: inline-size;
	}
	@container (max-width: 10em) {
		.up :global(.spotlight .meta > span:first-child) {
			visibility: hidden;
		}
	}
	/* The handoff (#1558): your song's rail and keys come in as the card becomes You're up, unless motion is reduced. */
	@media (prefers-reduced-motion: no-preference) {
		.bar,
		.clock,
		.tp {
			animation: arrive var(--motion-slow) var(--ease-out);
		}
	}
	@keyframes arrive {
		from {
			opacity: 0;
		}
	}
	/* A chip in the card's ink (#1468): an outlined pill, not a line of underlined words. */
	.notyet {
		min-height: var(--tap);
		padding: 0 var(--step-16);
		border: 1px solid currentColor;
		border-radius: var(--radius-pill);
		background: none;
		color: inherit;
		font: inherit;
		font-weight: 700;
		cursor: pointer;
	}
	.more {
		display: grid;
		place-items: center;
		min-width: var(--tap);
		min-height: var(--tap);
		color: inherit;
	}
	.notyet:focus-visible,
	.more:focus-visible {
		outline-color: var(--on-spot);
	}
</style>
