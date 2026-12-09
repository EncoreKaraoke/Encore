<!-- Mounted by the phone shell (EncShell) and the component stories, so /tv and /admin never fetch the phone faces.
  A phone page's `Link` header (hooks.server.ts) names the same files sooner; these cover a page reached in-app. -->
<script lang="ts">
	import { PRELOADED_FONTS } from './fonts';
</script>

<svelte:head>
	{#each PRELOADED_FONTS as href (href)}
		<link rel="preload" href={href} as="font" type="font/woff2" crossorigin="anonymous" />
	{/each}
</svelte:head>
