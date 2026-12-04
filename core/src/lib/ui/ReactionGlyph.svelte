<script lang="ts" module>
	/* The reaction pictures, shared by the phone and the TV so both draw the same thing. Bundled Noto Emoji artwork
	   (src/lib/assets/reactions/README.md), not emoji text: a TV with no emoji font drew empty boxes. The tray's four
	   ship with the page; Again!, the sheet's only other kind (assets/reactions/more/), loads on first use, so /tv and
	   the phone entry pay nothing for it until someone sends one (#1467). */
	import type { ReactionKind } from '$lib/contract';
	// `?no-inline`: hashed files the service worker precaches, not 4.6 KB of data URLs in every page's JS (#1551).
	import clap from '$lib/assets/reactions/clap.svg?no-inline';
	import fire from '$lib/assets/reactions/fire.svg?no-inline';
	import heart from '$lib/assets/reactions/heart.svg?no-inline';
	import sparkles from '$lib/assets/reactions/sparkles.svg?no-inline';

	export const SRC: Partial<Record<ReactionKind, string>> = { clap, love: heart, fire, star: sparkles };
</script>

<script lang="ts">
	let { kind }: { kind: ReactionKind } = $props();

	let lazy = $state<string | undefined>();
	$effect(() => {
		if (SRC[kind]) return;
		let live = true;
		void import('$lib/assets/reactions/more').then((m) => live && (lazy = m.MORE[kind]));
		return () => (live = false);
	});
	const src = $derived(SRC[kind] ?? lazy);
</script>

<!-- Decorative: the button or the lane around it carries the name. -->
{#if src}<img class="glyph" src={src} alt="" draggable="false" />{/if}

<style>
	.glyph {
		display: block;
		width: 100%;
		height: 100%;
	}
</style>
