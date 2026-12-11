<!-- C11 BottomBand (T-04 §3, §5): progress, time, one Next up line, the beat dots and the join mark. -->
<script lang="ts">
	import { untrack } from 'svelte';
	import { t } from '$lib/copy/en-tv';
	import { mmss } from '$lib/copy/format';
	import type { Phase } from '$lib/contract';
	import { durations } from '$lib/design/tokens';
	import { motion } from '$lib/design/motion';
	import { flourish, onFrame } from '../frame';
	import type { SongClock } from './lyricsEngine';
	import type { TvTurnView } from '$lib/party/types';
	import LyricJoin from './LyricJoin.svelte';
	import TvChip from '../chips/TvChip.svelte';
	import type { StageRoom } from './types';
	import type { TvOnScreenSettings } from '$lib/contract';
	import { joinShow, ON_SCREEN_DEFAULT } from '../on-screen';
	import HostChip from '../notices/HostChip.svelte';
	import type { PersonView } from '$lib/party/types';
	import type { RoomControl } from '$lib/contract/roles';
	import { afterReads, setHidden, watchFit } from '../fit';
	import { hostFits, hostKey, remeasureHost } from './band-host';

	/** How late the brighten's CSS animation may start after its attribute is set, ms (a few frames on a busy TV). */
	const BRIGHTEN_SLACK_MS = 300;

	let {
		position,
		durationSec,
		nextUp,
		again = false,
		lastCall,
		phase,
		slow = false,
		reconnecting = false,
		paused = false,
		beatMs = null,
		room,
		clock = null,
		segment = '',
		onScreen = ON_SCREEN_DEFAULT,
		host = null,
		locks = []
	}: {
		position: number;
		durationSec: number;
		nextUp: TvTurnView | null;
		/** T-04 `nextUp.again`: the next turn is the singer on stage now, so the label is "Then again" (#4304). */
		again?: boolean;
		lastCall: boolean;
		phase: Phase;
		slow?: boolean;
		reconnecting?: boolean;
		paused?: boolean;
		/** T-04 §8: the beat dots' pulse, set once per song from `beat.bpm` (`beatMsOf`, #5004). Without a tempo there are
		 *  no dots: a pulse would claim a beat nobody knows (#5040 ruling). */
		beatMs?: number | null;
		room: StageRoom;
		/** T-04 live: the song clock. Progress, time and Get ready then follow it, not `position`. */
		clock?: SongClock | null;
		/** Changes only on a pause, resume or seek: the progress animation is re-created then and only then (TV-69). */
		segment?: string;
		/** D-44's `tvOnScreen`: the progress bar, Next up (`end`: only in the last 20 s), the join mark. */
		onScreen?: TvOnScreenSettings;
		/** TVS-20 (#4303): the room's host, whose chip sits before the join mark, and its locks. */
		host?: PersonView | null;
		locks?: RoomControl[];
	} = $props();

	// By value: the prop reads the room's `now`, so every snapshot would re-run what reads it, the fill's effect
	// included, as a second re-make beside the seek's own (#3640).
	const length = $derived(durationSec);
	const of = (p: number) => (length > 0 ? Math.min(1, Math.max(0, p / length)) : 0);
	const fraction = $derived(of(position));
	const late = $derived(!clock && length - position <= 20);
	// A picking singer has no song to get ready for (#4305).
	const soon = $derived(late && nextUp !== null && !nextUp.picking);
	const songLine = $derived(nextUp?.picking ? t.tv.line.picking : (nextUp?.song.title ?? ''));

	// TV-69: one linear WAAPI scaleX per segment, from where the song is to 1 over the time left; no transition and
	// no per-second write.
	let fill: HTMLElement | undefined = $state();
	$effect(() => {
		void segment;
		const el = fill;
		if (!clock || !el) return;
		const at = untrack(() => clock.songSec());
		// Stopped, the fill is a still scaleX, not a paused animation: one of those holds a layer all pause (#3800).
		if (!untrack(() => clock.playing)) {
			el.style.transform = `scaleX(${of(at)})`;
			return () => el.style.removeProperty('transform');
		}
		const left = Math.max(0, length - at) * 1000;
		const anim = el.animate([{ transform: `scaleX(${of(at)})` }, { transform: 'scaleX(1)' }], {
			duration: Math.max(left, 1),
			easing: 'linear'
		});
		return () => anim.cancel();
	});

	// The elapsed time and Get ready, once a second off the one loop (T-04 rAF user 2): a text node and one
	// attribute, each written only when it changes. The one node is rewritten in place, never replaced, so a tick is
	// one text layout in the time box (TV-74, #3560) and no DOM change for the page's `:has()` rules.
	let elapsed: HTMLElement | undefined = $state();
	let pill: HTMLElement | undefined = $state();
	/** #3604: a look drawn at --unshown is not read either. `aria-hidden` goes on the label not said and, in `end` mode,
	 *  on the pill until the last 20 s: the same state as `data-soon`, each written only when it changes. */
	function voice(p: HTMLElement, on: boolean): void {
		const hide = (el: Element | null, h: boolean) => {
			if (!el || el.hasAttribute('aria-hidden') === h) return;
			if (h) el.setAttribute('aria-hidden', 'true');
			else el.removeAttribute('aria-hidden');
		};
		hide(p, p.dataset.mode === 'end' && !on);
		hide(p.querySelector('.label[data-look="next"]'), on);
		hide(p.querySelector('.label[data-look="ready"]'), !on);
	}
	$effect(() => {
		const el = elapsed;
		const next = pill;
		const picking = !!nextUp?.picking;
		if (!clock || !el) return;
		const node = el.appendChild(document.createTextNode(''));
		const tick = () => {
			const at = clock.songSec();
			const text = mmss(at);
			if (text !== node.data) node.data = text;
			if (next) {
				const was = next.hasAttribute('data-soon');
				// TVS-28b: the one brighten takes the screen's flourish slot; a cheer chip in flight gives way. A CSS
				// animation starts at the next style pass, which a loaded TV can run frames late, so the slot holds longer.
				// Reduced motion has no brighten, so nothing waits for one (#4757).
				const on = !picking && length - at <= 20;
				if (next.toggleAttribute('data-soon', on) && !was && !motion.reduced)
					flourish.take(durations['flicker-tv'] + BRIGHTEN_SLACK_MS);
				voice(next, on);
			}
		};
		// Paused (T-06), the time stands still: one tick, again when the clock settles or a seek lands (`segment`), and
		// no loop (#3800).
		if (paused) void segment;
		tick();
		const stop = paused ? () => {} : onFrame(tick, { fps: 1 });
		return () => (stop(), node.remove());
	});
	// R4C-26 (#4303): the host chip gives way when Next up's title would be cut under 8 em (`hostFits`). One pass per
	// change on frame.ts (`watchFit`): the band's size, the faces, and the title or the chip changing.
	let row: HTMLElement | undefined = $state();
	let hostSlot: HTMLElement | undefined = $state();
	let fitHost: ReturnType<typeof watchFit> | null = null;
	$effect(() => {
		const r = row;
		const el = hostSlot;
		if (!r || !el) return;
		/** The chip's width and the gap after it, as last measured while it showed, and which chip that was. */
		let took = 0;
		let tookFor: string | null = null;
		fitHost = watchFit(r, () => {
			const title = r.querySelector<HTMLElement>('.song-copy[data-look="next"]');
			const key = host ? hostKey(host, locks) : '';
			// A new host or new locks while hidden: shown again before the reads, one layout, as fit.ts's remeasure.
			if (remeasureHost(el.hidden, tookFor, key)) el.hidden = false;
			const shown = !el.hidden;
			const w = shown ? el.getBoundingClientRect().width + (parseFloat(getComputedStyle(r).columnGap) || 0) : took;
			const fits =
				!title ||
				hostFits({
					title: title.clientWidth,
					scroll: title.scrollWidth,
					em: parseFloat(getComputedStyle(title).fontSize),
					chip: shown ? null : w
				});
			afterReads(() => {
				took = w;
				if (shown) tookFor = key;
				setHidden(el, !fits);
			});
		});
		return () => (fitHost?.stop(), (fitHost = null));
	});
	const tag = $derived(reconnecting ? t.tv.t04.reconnecting : slow ? t.tv.t04.catchingUp : null);
	// Anything else in the row takes its width too: the tag or the beat dots coming and going, the join mark's look.
	$effect(() => {
		void [nextUp?.song.title, nextUp?.partner?.id, host?.id, host?.firstName, locks.join(), onScreen.next];
		void [tag, beat, joinShow(onScreen, true)];
		untrack(() => fitHost?.refit());
	});
	const beat = $derived(!!beatMs && !paused && phase !== 'late');
	const edge = $derived(nextUp ? `var(--enc-color-singer-${nextUp.singer.slot})` : undefined);
	// The time's still part (" / 3:40") and the width its ticking part keeps: the length, every figure a nought.
	const ofLength = $derived(t.tv.t04.time(0, durationSec).replace(/^[^/]*/, ' '));
	const fit = $derived(mmss(durationSec).replace(/\d/g, '0'));
</script>

<footer class="band">
	{#if onScreen.progress}
		<div class="track" aria-hidden="true">
			<div class="fill" bind:this={fill} style:transform={clock ? undefined : `scaleX(${fraction})`}></div>
		</div>
	{/if}
	<div class="row" bind:this={row}>
		{#if clock}
			<!-- Two text nodes: the 1 Hz tick rewrites only the elapsed one (T-04 §3), in a box as wide as the song's
			     length drawn in noughts: the face draws a "1" narrower even with tabular figures, so " / 3:40" moved
			     at 0:11 (a layout shift each such tick). -->
			<p class="time" data-damage-exempt="time">
				<span class="elapsed" bind:this={elapsed} data-fit={fit}></span>{ofLength}
			</p>
		{:else}
			<p class="time" data-damage-exempt="time">{t.tv.t04.time(position, durationSec)}</p>
		{/if}
		<!-- #4304: with no turn next the band says nothing, unless it's the night's last song. -->
		{#if onScreen.next === 'off' || (!nextUp && !lastCall)}
			<span class="gap"></span>
		{:else if nextUp}
			<!-- Both looks are built up front and switched by opacity only (T-04 §5, TV-74): the label and the song each
			     have a Next up copy and a Get ready copy in one cell. -->
			<p
				class="next"
				bind:this={pill}
				data-mode={onScreen.next}
				data-soon={soon ? '' : undefined}
				aria-hidden={onScreen.next === 'end' && !soon ? 'true' : undefined}
				style:--edge={edge}
			>
				<span class="overlay" aria-hidden="true"></span>
				<span class="labels">
					<span class="label" data-look="next" aria-hidden={soon ? 'true' : undefined}
						>{again ? t.tv.t04.thenAgain : t.tv.t04.nextUp}</span
					>
					<span class="label" data-look="ready" aria-hidden={soon ? undefined : 'true'}>{t.tv.t04.getReady}</span>
				</span>
				<TvChip person={nextUp.singer} partner={nextUp.partner ?? undefined} size="sm" />
				<span class="song">
					<!-- #4305: a picking turn is named with "Picking another song", in italics as on T-02. -->
					<span class="song-copy" class:picking={nextUp.picking} data-look="next">{songLine}</span>
					<span class="song-copy" class:picking={nextUp.picking} data-look="ready" aria-hidden="true">{songLine}</span>
				</span>
			</p>
		{:else}
			<p
				class="next sentence"
				bind:this={pill}
				data-mode={onScreen.next}
				data-soon={late ? '' : undefined}
				aria-hidden={onScreen.next === 'end' && !late ? 'true' : undefined}
			>
				{t.tv.t04.lastSong}
			</p>
		{/if}
		{#if tag}
			<p class="tag" data-damage-exempt="beat">
				<svg class="spin" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 0 1 9 9" /></svg>
				<span>{tag}</span>
			</p>
		{:else if beat}
			<span class="beat" aria-hidden="true" data-damage-exempt="beat" style:animation-duration={`${beatMs}ms`}>
				<i></i><i></i><i></i><i></i>
			</span>
		{/if}
		{#if host}
			<!-- TVS-20: inline before the join mark (T-04 sections 3 and 4). -->
			<span class="host-slot" bind:this={hostSlot}><HostChip host={host} locks={locks} /></span>
		{/if}
		<LyricJoin room={room} show={joinShow(onScreen, true)} />
	</div>
</footer>

<style>
	.band {
		display: grid;
		gap: var(--enc-space-sm);
		contain: layout paint;
	}
	/* T-04 §8: no z-index. With one, the track painted after the stage's middle (z-index 1), so after the running
	   wipe, and the compositor promoted it and the middle as one 864×373 layer for overlap. In paint order it comes
	   before the middle, and nothing painted after the progress fill overlaps it. */
	.track {
		position: relative;
		block-size: var(--enc-space-2xs);
		border-radius: var(--enc-radius-tv-pill);
		background: var(--enc-color-border-subtle);
		overflow: hidden;
	}
	/* TV-69: the WAAPI scaleX only, never a transition. */
	.fill {
		transition: none;
		block-size: 100%;
		background: var(--enc-color-accent-add);
		transform-origin: left center;
	}
	.row {
		display: flex;
		align-items: center;
		gap: var(--enc-space-base);
		min-width: 0;
		min-block-size: var(--enc-space-3xl);
	}
	/* TV-74: each damage-exempt box is its own paint layer, so its tick repaints it alone, not the whole band. */
	.time,
	.tag,
	.beat {
		position: relative;
	}
	.time {
		flex: none;
		inline-size: 6.5em;
		margin: 0;
		font-family: var(--enc-font-family-body);
		font-size: var(--enc-font-size-tv960-secondary);
		font-variant-numeric: tabular-nums;
		/* #3729: the font's own advances, not hinted ones. Hinting rounds each tabular figure to a whole pixel apart
		   (25, 26 or 27 px at this size on Chromium for Linux), so the time still changed width as it ticked. */
		text-rendering: geometricPrecision;
		color: var(--enc-color-text-secondary);
	}
	/* At the box's end: on a 10:00+ song "0:05" is a figure short of the box, so the spare goes before it. */
	.elapsed {
		display: inline-block;
		white-space: nowrap;
		text-align: end;
	}
	/* The box's width only: a zero-height line the elapsed text is never narrower than. */
	.elapsed::before {
		content: attr(data-fit);
		display: block;
		block-size: 0;
		overflow: hidden;
		visibility: hidden;
	}
	/* Painted above the stage's middle and the track: its one Get ready brighten then promotes nothing after it. */
	.next {
		position: relative;
		z-index: 2;
		display: flex;
		align-items: center;
		gap: var(--enc-space-xs);
		flex: 0 1 auto;
		min-width: 0;
		margin: 0 auto 0 0;
		padding: var(--enc-space-2xs) var(--enc-space-base);
		border: var(--enc-border-tv-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-tv-pill);
		background: var(--enc-color-surface-base);
		font-family: var(--enc-font-family-body);
		font-size: var(--enc-font-size-tv960-body);
		white-space: nowrap;
	}
	/* Get ready's switch changes only opacity values, so nothing repaints (#3604, TV-74). Each part that switches is
	   drawn at --unshown or --shown, never hidden, at 0 or at 1. Chrome skips painting a box under 0.0004 opacity, so
	   at 0 or `visibility: hidden` the switch would paint it; at 0.001 it is painted ahead and invisible (under half a
	   step of an 8-bit channel). At 1 a box has no opacity effect and is no stacking context, so a switch to or from
	   1 restructures the paint and repaints the pill; 0.999 keeps both and draws as 1 does. */
	.next {
		/* Not 0 or 1: at 0 Chrome skips the paint, and to or from 1 the paint restructures; either repaints the switch. */
		--unshown: 0.001;
		--shown: 0.999;
		opacity: var(--shown);
	}
	.next[data-mode='end']:not([data-soon]) {
		opacity: var(--unshown);
	}
	.gap {
		margin: 0 auto 0 0;
	}
	.host-slot {
		display: flex;
		flex: none;
	}
	/* The fit hides it with `hidden`, which the display above would beat. */
	.row > :global(.host-slot[hidden]) {
		display: none;
	}
	/* A sentence folds to two lines at 1.3 rather than lose its end (TV-01: fold, never clip). */
	.sentence {
		white-space: normal;
		border-radius: var(--enc-radius-tv-row);
		color: var(--enc-color-text-secondary);
	}
	.overlay {
		position: absolute;
		inset: calc(-1 * var(--enc-border-tv-hairline));
		border: var(--enc-border-tv-tube) solid var(--edge);
		border-radius: inherit;
		background: var(--enc-color-surface-raised);
		opacity: var(--unshown);
		pointer-events: none;
	}
	.labels {
		position: relative;
		display: grid;
		flex: none;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		color: var(--enc-color-text-secondary);
	}
	.label,
	.song-copy {
		grid-area: 1 / 1;
	}
	/* Each pair shares one cell: the copy shown is at --shown, the other at --unshown. */
	.label[data-look='ready'] {
		color: var(--enc-color-text-primary);
	}
	[data-look='next'],
	.next[data-soon] [data-look='ready'] {
		opacity: var(--shown);
	}
	[data-look='ready'],
	.next[data-soon] [data-look='next'] {
		opacity: var(--unshown);
	}
	.next > :global(.chip) {
		flex: none;
	}
	.next > :global(.chip),
	.song {
		position: relative;
	}
	.song {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		min-width: 0;
	}
	/* Not `.title`: TopBand's song line is `.title`, which the TV's tests read (#3630). */
	.song-copy {
		overflow: hidden;
		text-overflow: ellipsis;
		color: var(--enc-color-text-secondary);
	}
	.song-copy.picking {
		font-style: italic;
	}
	.song-copy[data-look='ready'] {
		color: var(--enc-color-text-primary);
	}
	/* Get ready: the overlay brightens once over flicker-tv in opacity steps; the labels and the song switch at once. */
	.next[data-soon] .overlay {
		opacity: var(--shown);
		animation: brighten var(--enc-motion-duration-flicker-tv) steps(1, end) 1;
	}
	/* Reduced motion: no flicker, the overlay takes its end opacity at once (#4757), as every flicker-tv swap does. */
	:global(html[data-motion='reduce']) .next[data-soon] .overlay {
		animation: none;
	}
	@media (prefers-reduced-motion: reduce) {
		.next[data-soon] .overlay {
			animation: none;
		}
	}
	@keyframes brighten {
		0% {
			opacity: 0;
		}
		15% {
			opacity: 0.6;
		}
		25% {
			opacity: 0.1;
		}
		50% {
			opacity: 0.8;
		}
		60% {
			opacity: 0.3;
		}
		100% {
			opacity: 1;
		}
	}
	/* TVS-27: one loop on one element. The four dots pulse together, in place, on the song's beat: the group scales
	   and fades as one, so the band runs one infinite animation (one layer), not four. Nothing moves across the
	   band: a dot stepping across it cost main-thread frames at 6× CPU (#2985's perf traces). */
	.beat {
		display: flex;
		gap: var(--enc-space-xs);
		flex: none;
		animation: beat 500ms ease-out infinite;
	}
	/* #3537 (T-04 §8.1, ≤ 4 layers): the band's one loop, the beat or the Reconnecting spinner, paints last in the
	   band. Inside the band's paint containment the compositor counts anything painted after a running loop as
	   overlapping it: in flow, the loop came before the positioned track and Next up, so Next up was promoted with the
	   stage's middle squashed in (864×431). Painted last, the loop promotes nothing after it. */
	.beat,
	.tag {
		position: relative;
		z-index: 3;
	}
	.beat i {
		inline-size: var(--enc-space-xs);
		block-size: var(--enc-space-xs);
		border-radius: var(--enc-radius-tv-pill);
		background: var(--enc-color-accent-add);
	}
	@keyframes beat {
		0% {
			transform: scale(1.15);
			opacity: 1;
		}
		100% {
			transform: scale(1);
			opacity: 0.5;
		}
	}
	:global(html[data-motion='reduce']) .beat {
		display: none;
	}
	@media (prefers-reduced-motion: reduce) {
		.beat {
			display: none;
		}
	}
	.tag {
		display: flex;
		align-items: center;
		gap: var(--enc-space-xs);
		/* #5376: a tight row takes the words first, down to the spinner, before Up next loses a name. */
		flex: 0 1000 auto;
		min-width: calc(1.25rem + 2 * var(--enc-space-md));
		margin: 0;
		padding: var(--enc-space-3xs) var(--enc-space-md);
		border-radius: var(--enc-radius-tv-pill);
		background: var(--enc-color-surface-raised);
		font-family: var(--enc-font-family-body);
		font-size: var(--enc-font-size-tv960-secondary);
		color: var(--enc-color-text-secondary);
	}
	.tag span {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.spin {
		flex: none;
		inline-size: 1.25rem;
		block-size: 1.25rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 3;
		stroke-linecap: round;
	}
	/* SHARED §9 (#3858): under reduced motion the spinner is a static arc, as on T-01, T-05 and T-16. */
	@media (prefers-reduced-motion: no-preference) {
		.spin {
			animation: spin var(--enc-motion-duration-spin) linear infinite;
		}
	}
	@keyframes spin {
		to {
			transform: rotate(1turn);
		}
	}
</style>
