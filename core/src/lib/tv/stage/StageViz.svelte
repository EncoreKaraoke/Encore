<!-- D-44 `tvBehind: 'viz'` on T-04 (#2558): the visualizer band behind the lyrics. With the box's `beat-visualizer`
  extra on (D-48, SHARED §13.1) it is the extra's canvas (`extras/beat-visualizer/VizCanvas.svelte`), loaded only then
  (`extras-load.ts`, TV-65). Off, or while it loads, the base fallback: the same band painted once as a static gradient
  in the phase accent at the song's mean level, with no canvas, no frame user and no layer. -->
<script lang="ts">
	import type { Component } from 'svelte';
	import { meanLevel } from '../behind';
	import { loadExtra } from '../extras-load';
	import { extraMounted } from '../extras-guard.svelte';
	import { tvHints } from '../debug';
	import type { SongClock } from './lyricsEngine';

	let {
		live,
		energy,
		clock = null
	}: {
		live: boolean;
		/** The song's level, one value 0..255 per second (`Now.beat.energy`). */
		energy: readonly number[];
		clock?: SongClock | null;
	} = $props();

	const level = $derived(meanLevel(energy));

	// TVS-34a: a hidden page has no canvas either (frame.ts only holds its draws); back in view, it comes back.
	let hidden = $state(typeof document !== 'undefined' && document.hidden);
	$effect(() => {
		const onVisibility = () => (hidden = document.hidden);
		document.addEventListener('visibilitychange', onVisibility);
		return () => document.removeEventListener('visibilitychange', onVisibility);
	});
	// `dbg.vizFps=0` (the Android shell's debug build, #2204): the visualizer off, its still band in its place.
	const on = $derived(live && !hidden && tvHints().vizFps !== 0);

	type Live = Component<{ energy: readonly number[]; clock?: SongClock | null }>;
	let Canvas = $state.raw<Live | null>(null);
	$effect(() => {
		if (!on) return void (Canvas = null);
		let gone = false;
		void loadExtra<Live>('beat-visualizer').then((c) => {
			if (!gone) Canvas = c;
		});
		return () => (gone = true);
	});
	$effect(() => {
		if (on && Canvas) extraMounted();
	});
</script>

{#if on && Canvas}
	<Canvas energy={energy} clock={clock} />
{:else}
	<div class="viz still" aria-hidden="true" data-viz="still" style:--level={level}></div>
{/if}

<style>
	/* The band under the lyric stack, behind it: low and soft, so the words keep their contrast (TV-70). */
	.viz {
		position: absolute;
		inset-inline: 0;
		inset-block-end: 0;
		block-size: 40%;
		inline-size: 100%;
		color: color-mix(in srgb, var(--enc-phase-accent) calc(45% * var(--enc-phase-glow-strength, 1)), transparent);
		pointer-events: none;
	}
	/* A glow rising from the band's foot to the song's mean level, in 24 bars like the live one's: soft, never a
	   block. The gaps are painted the night's colour (Visualizer has no song wash), so no mask and no layer. */
	.still {
		background:
			repeating-linear-gradient(to right, transparent 0 2.5%, var(--enc-phase-bg) 2.5% 4.1667%),
			linear-gradient(to top, currentColor, transparent calc(var(--level) * 100%));
	}
</style>
