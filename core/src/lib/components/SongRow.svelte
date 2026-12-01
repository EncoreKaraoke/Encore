<script lang="ts">
	// One row shape for every readiness state, so a row that finishes processing changes in place. Rules for what the
	// row shows: docs/FRONTEND.md, "The list rows".
	import { untrack, type Snippet } from 'svelte';
	import type { Readiness } from '$lib/readiness';
	import { processStageLabel, STALLED_TURN_LABEL } from '$lib/phrasing/process-phrasing';
	import { songRef } from '$lib/phrasing/row-action-names';
	import { type MediaStatus } from '$lib/contract';
	import { overallProcessPct } from '$lib/process-progress';
	import Icon from '$lib/ui/Icon.svelte';
	import { toast } from '$lib/ui/toast';
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import { Progress } from '$lib/components/ui/progress';
	import * as Item from '$lib/components/ui/item';
	import {
		classifyVideoKind,
		durationHint,
		formatDuration,
		formatViewCount,
		isUnusualSongDuration,
		VIDEO_KIND_LABEL
	} from '$lib/video-kind';

	interface Props {
		/** The RAW source title, shown verbatim and deliberately NOT the canonical one: the normalizer feeds LOOKUPS,
		 * where a wrong guess costs a missed match, and here a wrong guess would be shown to a human as fact. */
		title: string;
		/** The UPLOADER as the source reported it — a YouTube channel, often not the artist. */
		artist?: string;
		/** The normalizer's confident artist (Media.artistCanonical), when there is one. */
		artistCanonical?: string;
		readiness: Readiness;
		/** Remote thumbnail URL (proxied through /api/thumb). Absent → the gradient placeholder. */
		thumbnail?: string;
		/** Runtime in seconds; 0/absent hides the badge rather than rendering "0:00". */
		durationSec?: number;
		/** Views as the source reported them. Absent → no chip; see Media.viewCount. */
		viewCount?: number;
		/** How long making it would take (Media.make): the byline's last fact, on a row that can be made. */
		make?: string;
		/** A FLAT prop rather than the whole profile, because the row shows only this string. MUST stay ASCII
		 * ('G#'/'Ab'): a typographic sharp or flat is a codepoint whose glyph the platform picks, and a TV browser may
		 * have none for it. */
		keyName?: string;
		/** Descriptive library tags, shown on a READY row only — a raw search result has none worth showing. */
		tags?: string[];
		pct?: number; // processing progress, 0..100
		/** Present, the bar shows `overallProcessPct(status, pct)` rather than the raw per-step pct, which fills to
		 * 100% at the end of EVERY step and jumps backward when the next resets it. Absent, the raw pct is used. */
		status?: MediaStatus;
		/** The server's verdict that no connected worker can make this (`media:status.unservable`). */
		unservable?: boolean;
		/** Already in the rotation — the add action becomes a confirmation instead of a repeat. */
		inQueue?: boolean;
		/** False is the metadata-only case, and BOTH actions must go with it: the branches below are an either/or, so
		 * dropping only `onmake` falls through to a live add — and a turn on a song that can never be processed is held
		 * in the rotation and silently skipped every pass. The row still says why, in the chip line. */
		processable?: boolean;
		/** Nothing connected can make it now: no action, since a Sing that cannot work is a dead tap (docs/FRONTEND.md). */
		cantMake?: boolean;
		/** The Spotlight row (Sing): no card, a 44 px cover square, text that wraps, an outlined action. */
		flat?: boolean;
		/** More chips, after the rest: Your songs' key, guide and ×n. */
		extra?: Snippet;
		/** A saved song (Your songs): the filled heart before the action, and a tap removes the save. */
		onunsave?: () => void;
		onadd?: () => void;
		/** Request stem separation. Absent when it makes no sense (already ready / already processing). */
		onmake?: () => void;
		/** A save whose song left the library: the row says "Needs making", and its action searches for the song. */
		onfind?: () => void;
	}
	let {
		title,
		artist,
		artistCanonical,
		readiness,
		thumbnail,
		durationSec,
		viewCount,
		make,
		keyName,
		tags,
		pct = 0,
		status,
		unservable = false,
		inQueue = false,
		processable = true,
		cantMake = false,
		flat = false,
		extra,
		onunsave,
		onadd,
		onmake,
		onfind
	}: Props = $props();

	// A candidate upload is told apart by its channel; a song in the library by its artist.
	const byline = $derived(
		readiness === 'ready' ? (artistCanonical ?? artist ?? '') : (artist ?? artistCanonical ?? '')
	);

	// Always the app's own proxy: a LAN phone may have no internet, and a direct img leaks each guest's IP upstream.
	const thumbSrc = $derived(thumbnail ? `/api/thumb?u=${encodeURIComponent(thumbnail)}` : null);
	const duration = $derived(formatDuration(durationSec));
	// Carried by BOTH the badge colour and a worded chip: colour alone reads as "a red badge you don't understand".
	const oddDuration = $derived(isUnusualSongDuration(durationSec));
	const durationNote = $derived(durationHint(durationSec));

	// Guessed from the RAW title, so `unknown` yields no label and therefore no chip, not a false "Official".
	const kind = $derived(classifyVideoKind(title));
	const kindLabel = $derived(VIDEO_KIND_LABEL[kind]);

	const views = $derived(formatViewCount(viewCount));

	// Ready rows only: an unprocessed row has no analysed key, and a tag on a candidate upload is noise.
	const showKey = $derived(readiness === 'ready' && !!keyName);
	const showTags = $derived(readiness === 'ready' && !!tags && tags.length > 0);

	// Measurements are byline text, not pills. Built here, not inline, so no `{#if}` puts a newline in the text; it
	// must stay below `showKey`, or the checker reports a use before declaration.
	const metaFacts = $derived(
		[byline, views ? `${views} views` : '', showKey ? keyName : '', flat ? duration : '', onmake && make]
			.filter(Boolean)
			.join(' · ')
	);
	// `durationNote` keeps its `warn` pill: in the byline it was cut away or crushed the artist.

	const barPct = $derived(status ? overallProcessPct(status, pct) : pct);
	// No connected worker can make it: no bar, sparkle or percentage, since any figure would be invented.
	const stalled = $derived(readiness === 'processing' && unservable);

	// The stage alone is announced, not `stateChip`: its percentage would speak at every step.
	const announcedStage = $derived(
		stalled
			? STALLED_TURN_LABEL
			: readiness === 'processing' || readiness === 'failed' || readiness === 'ready'
				? processStageLabel(readiness === 'processing' ? 'queued' : readiness === 'failed' ? 'failed' : 'ready')
				: ''
	);
	// Captured once, so only a change of stage is announced; below `announcedStage` for the checker.
	const bornStage = untrack(() => announcedStage);
	const NAME_MATCH_ONLY = 'Name match only — search to sing it';

	const stateChip = $derived.by(() => {
		if (onfind) return 'Needs making';
		if (readiness === 'ready') return processStageLabel('ready');
		// A dead process must say so, or it keeps rendering the in-flight line forever on a stopped job.
		if (readiness === 'failed') return processStageLabel('failed');
		if (stalled) return STALLED_TURN_LABEL;
		// 'queued' names no step the row cannot know; only the readout is rounded, so the bar glides.
		if (readiness === 'processing') return processStageLabel('queued', { pct: Math.round(barPct) });
		return null;
	});

	// The marks' whole names, short and naming the song ($lib/phrasing/row-action-names). `onmake` with `inQueue` is a
	// retry of a turn already held, so it says so rather than "Sing".
	const retryProcess = $derived(!!onmake && inQueue);
	const song = $derived(songRef(title, byline));
	const actionLabel = $derived(
		retryProcess
			? `Make ${song} again — you keep your turn`
			: onmake
				? `Sing ${song}`
				: // Before `inQueue`: the stronger fact.
					!processable
					? `Can't sing ${song} — it's a name match only`
					: inQueue
						? `${song} is already in the queue`
						: `Add a turn for ${song}`
	);
</script>

<!-- A container, never a button: a button row announces one control while offering three. -->
<Item.Root variant="bare" size="bare">
	{#snippet child({ props })}
		<div
			{...props}
			class={[
				'row',
				'list-row',
				{ card: !flat, flat, ready: readiness === 'ready', processing: readiness === 'processing' }
			]}
		>
			{#if flat}
				<!-- The box and its note from the first frame, so a late or missing cover moves nothing (#1465). -->
				<Item.Media
					><span class="cover"
						><span class="ph"><Icon name="note" /></span>{#if thumbSrc}<img
								src={thumbSrc}
								alt=""
								loading="lazy"
								decoding="async"
							/>{/if}</span
					></Item.Media
				>
			{:else}
				<Item.Media
					><div class="thumb">
						{#if thumbSrc}
							<!-- alt="": the title beside it already says the song. -->
							<img src={thumbSrc} alt="" loading="lazy" decoding="async" width="84" height="47" />
						{:else}
							<span class="ph"><Icon name="play" /></span>
						{/if}
						{#if duration}
							<span class={['dur', { odd: oddDuration }]}>{duration}</span>
						{/if}
					</div></Item.Media
				>
			{/if}

			<Item.Content>
				<!-- The mark is a sibling of `.t`, never a child: the clamp would clip it (FRONTEND.md, "The list rows"). -->
				<div class="title-line">
					<span class="t">{title}</span>
					{#if readiness === 'processing' && !stalled}<span class="sparkle"><Icon name="sparkle" /></span>{/if}
				</div>
				<!-- `display: contents` except on a flat row, where the byline and chips share one line. -->
				<div class="meta">
					{#if metaFacts}<div class="byline">{metaFacts}</div>{/if}
					{#if kindLabel || stateChip || durationNote || showTags || extra}
						<div class="chips">
							{#if stateChip}
								<Badge
									variant={readiness === 'ready'
										? 'ok'
										: readiness === 'processing'
											? 'warn'
											: readiness === 'failed'
												? 'bad'
												: 'neutral'}
									wrap>{stateChip}</Badge
								>
							{/if}
							<!-- Only the exceptional kinds are toned; green stays the ready pill's alone. -->
							{#if kindLabel}<Badge
									variant={kind === 'lyric'
										? 'accent'
										: kind === 'live'
											? 'warn'
											: kind === 'suspect'
												? 'bad'
												: 'neutral'}>{kindLabel}</Badge
								>{/if}
							<!-- After the kind, so "Live · Longer than a song" reads as one thought. -->
							{#if durationNote}<Badge variant="warn" wrap>{durationNote}</Badge>{/if}
							{#if showTags}{#each tags! as tag (tag)}<Badge variant="tag">{tag}</Badge>{/each}{/if}
							{@render extra?.()}
						</div>
					{/if}
				</div>
				{#if readiness === 'processing' && !stalled}
					<div class="bar-slot"><Progress value={barPct} size="sm" aria-label="Process progress" /></div>
				{/if}
			</Item.Content>

			{#if onunsave}
				<Button
					variant="ghost"
					size="icon"
					class="saved-heart"
					aria-pressed="true"
					aria-label="Saved: remove {title} from your songs"
					onclick={onunsave}><Icon name="heart" /></Button
				>
			{/if}
			{#if cantMake}
				<!-- The button's box, empty: the row keeps its height when a maker drops, so nothing moves under a thumb. -->
				<span class="action-slot" aria-hidden="true"></span>
			{:else if onfind}
				<Button
					variant="iconPrimary"
					size="icon"
					data-testid="song-find"
					aria-label="Find {song}"
					onclick={() => onfind?.()}
				>
					<Icon name="search" />
				</Button>
			{:else if onmake}
				<!-- One action that makes and queues (FRONTEND.md, "The list rows"); the sparkle says this add gets made first. -->
				<Button
					variant="iconPrimary"
					size="icon"
					data-testid="song-sing"
					data-retry={retryProcess ? '' : undefined}
					aria-label={actionLabel}
					onclick={() => onmake?.()}
				>
					<Icon name="plus" /><span class="make-mark" aria-hidden="true"><Icon name="sparkle" /></span>
				</Button>
			{:else}
				<!-- aria-disabled, never `disabled`: a disabled button drops focus the moment the add lands, and leaves the
					tab order, where its label is the row's only "Already in the queue". -->
				<Button
					variant="iconPrimary"
					size="icon"
					data-testid="song-add"
					data-row-state={inQueue ? 'queued' : !processable ? 'unavailable' : undefined}
					aria-label={actionLabel}
					title={actionLabel}
					aria-disabled={inQueue || !processable || undefined}
					onclick={() => {
						// aria-disabled still clicks, so the guard stops a second turn; a name match's (i) says why (#1468).
						if (!processable && !inQueue) toast(NAME_MATCH_ONLY);
						if (inQueue || !processable) return;
						onadd?.();
					}}
				>
					{#if inQueue}<Icon name="check" />{:else if !processable}<Icon name="info" />{:else}<Icon name="plus" />{/if}
				</Button>
			{/if}
		</div>
	{/snippet}
</Item.Root>

<!-- Only a stage the row changed into is announced, never the one it was born in (FRONTEND.md, "The list rows"). -->
{#if announcedStage && announcedStage !== bornStage}
	<div class="vh" role="status">{announcedStage}</div>
{/if}

<style>
	/* Geometry is `.list-row` (app.css); every colour rule stays here, so this file answers a contrast question. */
	@media (prefers-reduced-motion: no-preference) {
		.row {
			transition: background var(--motion-fast) ease;
		}
	}
	/* Ready says so once, in its worded pill, with no border; the `ready` class stays as a state hook. Processing keeps
	   its tint: it is the only mark of a row changing under the guest. */
	.row.processing {
		background: linear-gradient(var(--card), var(--card-tint));
		border-color: var(--line-tint);
	}
	/* The `size="icon"` button's box (`size-tap`), with nothing in it. */
	.action-slot {
		width: var(--tap);
		height: var(--tap);
		flex: 0 0 auto;
	}
	/* The now-line's saved mark: the filled heart in the accent. */
	.row :global(.saved-heart svg) {
		color: var(--role-accent);
		fill: currentColor;
	}

	/* 16:9, as the source frame; tokens, so the search skeleton reserves this exact box. */
	.thumb {
		position: relative;
		width: var(--row-thumb-w);
		height: var(--row-thumb-h);
		border-radius: var(--radius-btn);
		flex: 0 0 auto;
		overflow: hidden;
		background: linear-gradient(135deg, var(--track-bg), var(--card));
		display: grid;
		place-items: center;
	}
	.thumb img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	/* A real element, never a `content:` glyph; its white is a photo-overlay exception, not a theme colour. */
	.ph {
		color: rgba(255, 255, 255, 0.55);
		font-size: var(--ph-text-md);
		display: grid;
		place-items: center;
	}

	/* Duration burned into the frame's corner, so it needs no label and costs the row no height. */
	.dur {
		position: absolute;
		right: 3px;
		bottom: 3px;
		/* Photo-overlay exceptions, `#fff` and the small size: it sits on any video frame and must fit it. */
		background: var(--scrim-strong);
		color: #fff;
		font-size: 0.62rem;
		font-weight: 700;
		padding: 1px var(--space-2xs);
		border-radius: var(--radius-xs);
		font-variant-numeric: tabular-nums;
		letter-spacing: 0.01em;
	}
	/* Dark ink on --danger: white is 2.78:1 there, --danger-bg 5.92:1. */
	.dur.odd {
		background: var(--danger);
		color: var(--danger-bg);
	}

	/* Two lines, so the version marker at a title's end shows; `flex-grow` stays 0, or the mark drifts to the far edge. */
	.title-line {
		display: flex;
		align-items: flex-start;
	}
	.t {
		flex: 0 1 auto;
		min-width: 0;
		font-weight: 600;
		font-size: var(--ph-text-md);
		line-height: 1.28;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	/* A margin, since flex collapses the markup's space; `margin-top` sits it on the first title line. */
	.sparkle {
		flex: 0 0 auto;
		color: var(--warn);
		display: inline-grid;
		place-items: center;
		margin-left: 5px;
		margin-top: var(--space-3xs);
	}

	/* One ellipsising line, artist first, so a narrow phone drops a number, not the identity. */
	.byline {
		font-size: var(--ph-text-xs);
		color: var(--ink-dim);
		margin-top: var(--space-3xs);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 5px;
		margin-top: var(--space-xs);
	}
	.bar-slot {
		margin-top: 7px;
	}

	/* Row states as data attributes (a passed class is stripped as unused), anchored under `.row`. */
	.row :global([data-slot='button'][data-retry]) {
		/* A retry keeps the fill; the ring says it failed once. */
		box-shadow: inset 0 0 0 2px var(--danger-line);
	}
	.row :global([data-slot='button'][data-row-state='queued']) {
		/* Done is outlined, not a dimmed fill: a 70% fill measures 2.31:1 on the row, under 3:1; the border is 3.38:1. */
		background: var(--card2);
		border-color: var(--accent);
		color: var(--accent-ink);
	}
	/* A dead key gives no press feedback: Button presses with both `transform` and `translate`, so both go. */
	.row :global([data-slot='button'][aria-disabled='true']:active) {
		transform: none;
		translate: none;
	}
	/* An unsingable row must not look live: no accent fill, a faint border, and a dim (no text here, so opacity is fine). */
	.row :global([data-slot='button'][data-row-state='unavailable']) {
		background: var(--card2);
		border-color: var(--line);
		color: var(--ink-dim);
		opacity: 0.65;
	}

	/* The make key's sparkle badge (#1503): in px, as the key is, and inside its box, or it overflows at 320 with
	   200% text (p15-phone-reflow). */
	.row :global([data-testid='song-sing']) {
		position: relative;
	}
	.make-mark {
		position: absolute;
		top: 0;
		right: 0;
		padding: 3px;
		border-radius: 50%;
		background: var(--role-ground);
	}
	.make-mark :global(svg) {
		width: 14px;
		height: 14px;
	}

	/* The flat row's cover: one tap target square, the same box the flat skeleton's `cover` variant reserves. */
	.cover {
		position: relative;
		width: var(--tap);
		height: var(--tap);
		border-radius: var(--radius-btn);
		flex: 0 0 auto;
		overflow: hidden;
		background: linear-gradient(135deg, var(--track-bg), var(--card));
		display: grid;
		place-items: center;
	}
	/* Muted theme ink, not the frame's photo-overlay white: an empty square is a placeholder, not a control. */
	.cover .ph {
		color: var(--ink-dim);
		opacity: 0.5;
	}
	.cover img {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	/* THE FLAT ROW: ink on the ground, a hairline between rows, and nothing ellipsised at 320 (G2). */
	.row.flat {
		margin: 0;
		padding: var(--step-8) 0;
		min-height: 64px;
		border: 0;
		border-bottom: 1px solid var(--role-rule);
		border-radius: 0;
		background: none;
		container-type: inline-size;
	}
	/* Large text (#1639): the title and meta stack tall, so the art and the Add key sit at the title, not centred on the
	   meta. An em query, so 100% text is untouched. */
	@container (max-width: 14em) {
		.flat > :global(*) {
			align-self: start;
		}
	}
	.flat .t {
		display: block;
		-webkit-line-clamp: none;
		line-clamp: none;
		overflow: visible;
		overflow-wrap: anywhere;
		font-size: var(--type-title);
	}
	/* On a flat row the chips are toned words on the byline's line, so a row is a title and one meta line. */
	.meta {
		display: contents;
	}
	.flat .meta {
		display: block;
	}
	.flat .byline,
	.flat .chips {
		display: inline;
		margin: 0;
		white-space: normal;
		overflow-wrap: anywhere;
		font-size: var(--type-meta);
	}
	.flat :global([data-slot='badge']) {
		padding: 0;
		border: 0;
		background: none;
		font-size: var(--type-meta);
		white-space: normal;
		margin-right: var(--step-8);
	}
	.flat .byline + .chips {
		margin-left: var(--step-8);
	}
	/* Outlined, so the Spotlight keeps the screen's one accent. */
	.flat :global([data-slot='button'][data-testid]) {
		border-radius: var(--round-pill);
		border: 1.5px solid var(--role-control);
		background: none;
		color: var(--role-ink);
	}
	.flat :global([data-slot='button'][data-row-state='queued']) {
		border-color: var(--role-accent);
		color: var(--role-accent-ink);
	}
	.flat :global([data-slot='button'][data-row-state='unavailable']) {
		border-color: var(--role-rule);
		color: var(--role-ink-dim);
	}

	/* Narrow phones: a third title line keeps the version marker; tighter gaps, never a smaller 44 px target. */
	@media (max-width: 380px) {
		.t {
			-webkit-line-clamp: 3;
			line-clamp: 3;
		}
		.row {
			gap: 9px;
		}
		.chips {
			gap: var(--space-2xs);
			margin-top: 5px;
		}
		.byline {
			font-size: var(--ph-text-xs);
		}
		.row {
			padding: var(--space-sm);
		}
	}
</style>
