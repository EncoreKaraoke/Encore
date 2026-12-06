<!-- The TV's layout (#2598, TV-13/TV-14): its own stylesheet, lib/tv/next.css, never app.css, whose global rules (blurs,
  filters, `transition: all`) the TV denylist forbids. -->
<script lang="ts">
	import '$lib/tv/next.css';
	import { PRELOADED_FONTS } from '$lib/design/fonts';

	let { children } = $props();
	// The lyrics' sign face (D-44's default, #2714) is `optional` (fonts.css): first asked for when the words appear,
	// seconds after the first paint, it would never be used on that page. Fetched with the page, it's ready by then.
	const sign = PRELOADED_FONTS.find((h) => h.includes('asap-condensed'))!;
</script>

<svelte:head>
	<link rel="preload" href={sign} as="font" type="font/woff2" crossorigin="anonymous" />
</svelte:head>

{@render children()}
