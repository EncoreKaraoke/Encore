<script lang="ts">
	// Song progress as the line under the singer's pill (TvNowBar), with the reduced-motion rule stated once. D-44's
	// `tvOnScreen.progress` is on (`edge`) or off; `off` renders nothing.
	import { progressFraction } from '$lib/clock';
	import type { TvProgressStyle } from '$lib/contract';
	import { onMount } from 'svelte';
	import { androidWebView } from './audio-latency';

	interface Props {
		style: TvProgressStyle;
		elapsedSec: number;
		durationSec: number;
	}
	let { style, elapsedSec, durationSec }: Props = $props();

	const progress = $derived(progressFraction(elapsedSec, durationSec));
	// On an Android WebView the fill steps once a tick: an always-running glide redraws the whole TV every frame (#1775).
	let stepped = $state(false);
	onMount(() => (stepped = androidWebView(location.search, navigator.userAgent)));
</script>

{#if progress !== null && style === 'edge'}
	<div class="edgebar"><i class={{ stepped }} style="transform:scaleX({progress})"></i></div>
{/if}

<style>
	/* scaleX on a full-width fill, never an animated width: animating a LAYOUT property is banned outright, and on the
	   TV it would jank the frame underneath. Inked in the pill's certified on_fill: currentColor. */
	.edgebar > i {
		display: block;
		height: 100%;
		width: 100%;
		transform-origin: left center;
		background: currentColor;
	}
	/* OPT-IN, not declared-then-reset: a `transition: none` reset under `reduce` is a declaration a later rule can
	   out-cascade, and then the bar glides again for a viewer who asked for no motion. Reduced, the fill jumps one
	   broadcast's worth per tick. */
	@media (prefers-reduced-motion: no-preference) {
		.edgebar > i:not(.stepped) {
			transition: transform var(--motion-tick) linear;
		}
	}

	/* The pill's underline: its bottom edge, inside the safe area, never the screen's (redesign step 8). */
	.edgebar {
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		height: 0.2em;
		background: color-mix(in srgb, currentColor 25%, transparent);
	}
</style>
