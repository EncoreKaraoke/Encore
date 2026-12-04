<!-- Mounted by each new screen's root layout, so /tv and the old screens never fetch the phone faces. -->
<script lang="ts">
	import { PRELOADED_FONTS } from './fonts';
</script>

<svelte:head>
	{#each PRELOADED_FONTS as href (href)}
		<link rel="preload" href={href} as="font" type="font/woff2" crossorigin="anonymous" />
	{/each}
</svelte:head>
