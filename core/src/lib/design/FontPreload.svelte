<!-- Mounted by the phone shell (EncShell) and the component stories, so /tv and /admin never fetch the phone faces.
  `signInline`: the (client) shell carries the sign face inlined (sign-face.css), so its file is not preloaded there,
  and the glyph asks for the face in the server's HTML: an `optional` face first asked for after the first paint is
  never used, and a narrow screen may set no sign text until it hydrates (#2701). -->
<script lang="ts">
	import { PRELOADED_FONTS } from './fonts';

	let { signInline = false }: { signInline?: boolean } = $props();
	const hrefs = $derived(PRELOADED_FONTS.filter((h) => !(signInline && h.includes('asap-condensed'))));
</script>

<svelte:head>
	{#each hrefs as href (href)}
		<link rel="preload" href={href} as="font" type="font/woff2" crossorigin="anonymous" />
	{/each}
</svelte:head>

{#if signInline}<span class="warm" aria-hidden="true">A</span>{/if}

<style>
	.warm {
		position: absolute;
		inline-size: 0;
		block-size: 0;
		overflow: hidden;
		pointer-events: none;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
	}
</style>
