<script lang="ts">
	/* THE ROOM'S CHEERS, floating up behind the lyrics (#1467). Self-contained on purpose: the TV page is the most-fixed
	   file in the repo, so its links to this component are the mount and one `add()` call from its event handler.

	   ONE LAYER ACROSS THE SAFE AREA, on the tier below the words (--z-tv-screen, shared with the lobby, attract and
	   Tonight, which never show during a song), so a line always paints over a disc; its stroke and shadow keep it
	   readable there. Each disc rises from the bottom at a random x, and a nested wrapper sways it sideways on its own
	   period. Both animate transform and opacity only, over an OPAQUE fill: nothing to blend, no rAF, no filter.
	   tests/playwright/specs/probe/reactions-lane.spec.ts holds the safe area, the tier, the cap and reduced motion. */
	import { onDestroy } from 'svelte';
	import type { ServerEvent } from '$lib/contract';
	import ReactionGlyph, { SRC } from '$lib/ui/ReactionGlyph.svelte';

	// Fetch the four once the lane mounts, so a TV's first visit (no service worker cache yet) has them before the
	// first cheer does (#1557).
	$effect(() => {
		for (const u of Object.values(SRC)) new Image().src = u!;
	});

	type Reacted = Extract<ServerEvent, { type: 'room:reacted' }>;
	type Item = {
		id: number;
		kind: Reacted['kind'];
		color: string;
		/** Where it rises, 0..1 across the free width, and its rise, sway, sway period and phase. */
		x: number;
		riseMs: number;
		amp: number;
		swayMs: number;
		phaseMs: number;
	};

	/** The longest rise; each one is 80-100% of it. */
	const RISE_MS = 4000;
	/** One disc released per step, so a burst is a stream and at most ceil(RISE_MS / SPACING_MS) = 5 are on screen,
	 *  few enough for a TV with no GPU. Counted from each disc's animation START (see `started`), so a late first
	 *  frame delays the next disc rather than bunching the line. */
	const SPACING_MS = 800;
	/** The waiting line. Past this the oldest waiting cheer drops, so a full line is at most 6 x 800 ms = 4.8 s behind
	 *  the tap that joined it last: late, but still during the song it was for. */
	const MAX_WAITING = 6;
	/** Reduced motion: each disc fades in place on one of these rows. Its whole fade lasts SLOTS x SPACING_MS, so a
	 *  row is free again by the time the release order comes back round to it. */
	const SLOTS = 4;

	let items = $state<Item[]>([]);
	let waiting: Item[] = [];
	let releaseTimer: ReturnType<typeof setTimeout> | undefined;
	/** The disc whose spacing has not run yet; the next one waits for it. */
	let pending: number | undefined;
	let seq = 0;
	let lastX = 0.5;

	const between = (a: number, b: number) => a + Math.random() * (b - a);
	/** A spot at least a quarter of the width from the last one, so two in a row never climb together. */
	function spot(): number {
		let x = Math.random();
		for (let i = 0; i < 4 && Math.abs(x - lastX) < 0.25; i++) x = Math.random();
		return (lastX = x);
	}

	/** @knipignore Called through `bind:this` from routes/tv/+page.svelte, which knip cannot follow. */
	export function add(e: Reacted): void {
		const it: Item = {
			id: ++seq,
			kind: e.kind,
			color: e.color,
			x: spot(),
			riseMs: Math.round(between(0.8, 1) * RISE_MS),
			amp: between(0.25, 0.5),
			swayMs: Math.round(between(700, 1100)),
			phaseMs: Math.round(between(0, 1000))
		};
		waiting = [...waiting, it].slice(-MAX_WAITING);
		if (pending === undefined) release();
	}

	function release(): void {
		const next = waiting.shift();
		pending = next?.id;
		if (next) items = [...items, next];
	}

	/* The spacing runs from the disc's own ANIMATION START, not from its mount: on a busy TV the first frame can
	   land hundreds of ms late, and a clock started at mount would release the next disc into the one ahead. */
	function started(id: number): void {
		// A restarted animation (reduced motion toggled mid-disc) must not early-arm or re-arm the timer.
		if (id !== pending || releaseTimer !== undefined) return;
		releaseTimer = setTimeout(() => {
			releaseTimer = undefined;
			release();
		}, SPACING_MS);
	}

	// Removed when its own rise (or reduced-motion fade) ends; the sway inside never ends, so it is told apart.
	const done = (id: number) => (items = items.filter((i) => i.id !== id));

	onDestroy(() => clearTimeout(releaseTimer));
</script>

<div class="reaction-lane" aria-hidden="true" style:--fade-ms="{SLOTS * SPACING_MS}ms">
	{#each items as it (it.id)}
		<span
			class="reaction"
			style:--singer={it.color}
			style:--slot={it.id % SLOTS}
			style:--x={it.x}
			style:--rise-ms="{it.riseMs}ms"
			style:--amp={it.amp}
			style:--sway-ms="{it.swayMs}ms"
			style:--phase-ms="-{it.phaseMs}ms"
			onanimationstart={(e) => e.target === e.currentTarget && started(it.id)}
			onanimationend={(e) => e.target === e.currentTarget && done(it.id)}
		>
			<span class="sway"><span class="pic"><ReactionGlyph kind={it.kind} /></span></span>
		</span>
	{/each}
</div>

<style>
	.reaction-lane {
		/* The whole safe area, so a rising disc never reaches the overscan gutter; the clip is the guarantee. */
		--rise-h: calc(100vh - 2 * var(--tv-safe-y));
		position: absolute;
		inset: var(--tv-safe-y) var(--tv-safe-x);
		overflow: hidden;
		z-index: var(--z-tv-screen);
		pointer-events: none;
	}

	.reaction {
		/* The sway's reach each way, so a disc at either end of its range still sways inside the layer. */
		--reach: calc(var(--amp) * var(--tv-reaction-w));
		position: absolute;
		bottom: 0;
		left: calc(var(--reach) + var(--x) * (100% - var(--tv-reaction-w) - 2 * var(--reach)));
		width: var(--tv-reaction-w);
		height: var(--tv-reaction-w);
		opacity: 0;
		animation: fade var(--fade-ms) ease-out forwards;
		transform: translateY(calc(var(--slot) * var(--tv-reaction-w) * -1.15));
	}

	.sway {
		display: grid;
		place-items: center;
		width: 100%;
		height: 100%;
		box-sizing: border-box;
		border-radius: 50%;
		/* OPAQUE: the sender's colour mixed toward the page, never toward transparent, so the disc blends with nothing
		   and neighbouring singers keep their own hue on any stage. The ring is the colour itself. */
		background: color-mix(in oklab, var(--singer) 62%, var(--bg));
		border: max(2px, 0.07rem) solid var(--singer);
	}

	.pic {
		width: 62%;
		height: 62%;
	}

	@media (prefers-reduced-motion: no-preference) {
		.reaction {
			transform: none;
			animation: rise var(--rise-ms) linear forwards;
		}
		.sway {
			animation: sway var(--sway-ms) ease-in-out var(--phase-ms) infinite alternate;
		}
	}

	@keyframes rise {
		0% {
			opacity: 0;
			transform: translateY(0) scale(0.6);
		}
		10% {
			opacity: 1;
			transform: translateY(calc(var(--rise-h) * -0.08)) scale(1);
		}
		75% {
			opacity: 1;
		}
		100% {
			opacity: 0;
			transform: translateY(calc(var(--tv-reaction-w) - var(--rise-h))) scale(1);
		}
	}

	@keyframes sway {
		from {
			transform: translateX(calc(var(--reach) * -1));
		}
		to {
			transform: translateX(var(--reach));
		}
	}

	/* Reduced motion: no travel and no sway, each disc fades in and out on its own row. */
	@keyframes fade {
		0%,
		100% {
			opacity: 0;
		}
		20%,
		75% {
			opacity: 1;
		}
	}
</style>
