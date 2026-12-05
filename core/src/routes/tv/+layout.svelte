<script lang="ts">
	import '../../tv.css';

	let { children } = $props();
</script>

<svelte:head>
	<!-- The sign face is `optional` (fonts.css), and the words only show once a song plays, after the first paint: a
		face first asked for then is never used unless its file is already in hand (as #2701 on the phone). The
		phone's faces stay the phone's (FontPreload). -->
	<link rel="preload" href="/fonts/asap-condensed-700.woff2" as="font" type="font/woff2" crossorigin="anonymous" />
</svelte:head>

<div class="app-shell">
	{@render children()}
</div>
