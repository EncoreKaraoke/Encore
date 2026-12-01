<!-- Loaded once this phone has a turn, and its CSS rides in that chunk, so `/` pays nothing up front (#1670). -->
<svelte:options css="injected" />

<script lang="ts">
	/* YOUR TURN ON THE CLOSED DRAWER (#1670): a 28 px lip in your colour on the now-line while you are next, then the
	   104 px You're up card. One fixed box over the page, clipped to the lip or opened to the card, so nothing moves. */
	import Icon from '$lib/ui/Icon.svelte';
	import { nearestPaletteStop } from '$lib/contract/presentation/player-palette';
	import { progressFraction } from '$lib/clock';
	import { YOURE_UP } from '$lib/phrasing/turn-phrasing';
	import { swipe } from '$lib/ui/swipe';

	let {
		up,
		title,
		colour,
		elapsedSec,
		durationSec,
		isPlaying,
		ontoggle,
		onskip,
		onsheet
	}: {
		/** Your song is playing: the card. Otherwise you are next: the lip. */
		up: boolean;
		title: string;
		colour: string;
		elapsedSec: number;
		durationSec: number;
		isPlaying: boolean;
		ontoggle: () => void;
		onskip: () => void;
		onsheet: () => void;
	} = $props();

	const stop = $derived(nearestPaletteStop(colour));
	const fraction = $derived(progressFraction(elapsedSec, durationSec) ?? 0);
</script>

<div class="turn" data-dock-turn={up ? 'up' : 'next'}>
	<!-- `dt-` names: the page's own specs find rows and keys by class, and must never find these. -->
	<div class="dt-face" class:up={up} style:--spot={stop.fill} style:--on-spot={stop.on_fill}>
		<!-- The now-line already says "You're next" to assistive tech; the lip says it to the eye. -->
		<p class="dt-lip" aria-hidden="true"><b>You’re next</b> · {title}</p>
		{#if up}
			<div class="dt-card" role="group" aria-label={YOURE_UP}>
				<i class="dt-grab" aria-hidden="true"></i>
				<div class="dt-rail" aria-hidden="true"><i style:transform="scaleX({fraction})"></i></div>
				<div class="dt-row">
					<p class="dt-what"><b>{YOURE_UP}</b><span>{title}</span></p>
					<button class="dt-key" aria-label={isPlaying ? 'Pause' : 'Play'} onclick={ontoggle}>
						<Icon name={isPlaying ? 'pause' : 'play'} />
					</button>
					<button class="dt-key" aria-label="Skip" onclick={onskip}><Icon name="next" /></button>
				</div>
			</div>
		{/if}
	</div>
	<!-- What is shown above the now-line opens the Queue, by a tap or a swipe up; the now-line keeps its own. -->
	<!-- Two nodes, not one that moves: a node whose box changes is a layout shift even when it paints nothing. -->
	{#if up}
		<button class="dt-lift up" tabindex="-1" aria-hidden="true" use:swipe={{ up: onsheet }} onclick={onsheet}></button>
	{:else}
		<button class="dt-lift" tabindex="-1" aria-hidden="true" use:swipe={{ up: onsheet }} onclick={onsheet}></button>
	{/if}
</div>

<style>
	/* The card's box: the now-line (its measured height, one row or two at large text) and --over above it. In rem,
	   so 104 px and a 28 px lip at 100% grow with the text. Taps pass through it. */
	.turn {
		--line-h: calc(var(--dock-h, 52px) - var(--space-sm) - env(safe-area-inset-bottom, 0px));
		--over: 3.75rem;
		--lip-h: 1.75rem;
		--lip-top: calc(var(--over) - var(--lip-h));
		position: absolute;
		inset-inline: 0;
		bottom: calc(env(safe-area-inset-bottom, 0px) + var(--space-sm));
		width: auto;
		max-width: calc(var(--max-w) + 2 * var(--space-sm));
		height: calc(var(--line-h) + var(--over));
		margin-inline: auto;
		padding-inline: var(--space-sm);
		pointer-events: none;
	}
	/* Always the card's size; the clip shows the lip, or the whole card. */
	.dt-face {
		position: absolute;
		inset: 0 var(--space-sm);
		background: var(--spot);
		color: var(--on-spot);
		clip-path: inset(var(--lip-top) var(--space-sm) var(--line-h) round var(--radius-sm) var(--radius-sm) 0 0);
	}
	.dt-face.up {
		clip-path: inset(0 round var(--round-spot));
	}
	.dt-lip {
		position: absolute;
		top: var(--lip-top);
		inset-inline: calc(var(--space-sm) + var(--space-lg));
		height: var(--lip-h);
		margin: 0;
		display: flex;
		align-items: center;
		gap: var(--space-2xs);
		font-size: var(--ph-text-sm);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.up .dt-lip {
		opacity: 0;
	}
	.dt-lip b {
		font-weight: 800;
	}
	.dt-grab {
		position: absolute;
		inset: var(--space-xs) 0 auto;
		width: 32px;
		height: var(--space-2xs);
		margin: auto;
		border-radius: var(--radius-pill);
		background: currentColor;
		opacity: 0.35;
	}
	.dt-rail {
		position: absolute;
		inset: calc(var(--space-lg) + var(--space-2xs)) var(--space-lg) auto;
		height: var(--space-2xs);
		border-radius: var(--radius-pill);
		background: color-mix(in srgb, var(--on-spot) 25%, transparent);
		overflow: hidden;
	}
	.dt-rail i {
		display: block;
		height: 100%;
		transform-origin: left center;
		background: var(--on-spot);
	}
	.dt-row {
		position: absolute;
		inset: auto var(--space-lg) var(--space-lg);
		display: flex;
		align-items: center;
		gap: var(--space-sm);
	}
	.dt-what {
		flex: 1;
		min-width: 0;
		margin: 0;
	}
	.dt-what b {
		display: block;
		font-size: var(--type-lead);
		font-weight: 700;
		line-height: var(--lh-tight);
	}
	.dt-what span {
		display: block;
		font-size: var(--ph-text-sm);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.dt-key {
		width: var(--tap);
		height: var(--tap);
		display: grid;
		place-items: center;
		padding: 0;
		border: 0;
		border-radius: var(--radius-pill);
		background: var(--on-spot);
		color: var(--spot);
		pointer-events: auto;
	}
	.dt-key:focus-visible {
		outline: 2px solid var(--on-spot);
		outline-offset: 2px;
	}
	/* The lip's own box while you are next; the card's part above the now-line once it is up. */
	.dt-lift {
		position: absolute;
		top: var(--lip-top);
		inset-inline: calc(var(--space-sm) * 2);
		height: var(--lip-h);
		padding: 0;
		border: 0;
		background: none;
		pointer-events: auto;
		touch-action: none;
	}
	.dt-lift.up {
		top: 0;
		inset-inline: var(--space-sm);
		height: var(--over);
	}
	/* The handoff: the clip opens from the lip to the card in 400 ms; under Reduce Motion it just is. */
	@media (prefers-reduced-motion: no-preference) {
		.dt-face {
			transition: clip-path var(--motion-slow) var(--ease-out);
		}
		.dt-lip {
			transition: opacity var(--motion-base) var(--ease-out);
		}
		.dt-card {
			animation: arrive var(--motion-slow) var(--ease-out) both;
			animation-delay: calc(var(--motion-slow) * 0.3);
		}
	}
	@keyframes arrive {
		from {
			opacity: 0;
		}
	}
</style>
