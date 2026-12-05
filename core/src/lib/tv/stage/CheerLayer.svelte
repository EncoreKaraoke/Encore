<!-- C11 CheerLayer (DL-BLD-51, T-04 §3): the cheer lane right of the lyrics, always present so the layout never jumps.
  Empty, it is one faint static cheer icon at its foot. shortcut: the chips that rise up it need cheers on the TV
  feed, which the TV channel doesn't carry yet; they land with T-04's slice 3 (with dense-cheers and hype-meter). -->
<script lang="ts">
	import Clap from '$lib/components/enc/icons/Clap.svelte';

	/** D-44's `tvOnScreen.cheers`: off, the lane keeps its box (the lyrics never move) and draws nothing. */
	let { on = true }: { on?: boolean } = $props();
</script>

<aside class="lane" aria-hidden="true" data-damage-exempt="cheer-lane" data-off={on ? undefined : ''}>
	{#if on}<span class="foot"><Clap /></span>{/if}
</aside>

<style>
	.lane {
		position: relative;
		inline-size: 100%;
		block-size: 100%;
		contain: strict;
	}
	.foot {
		position: absolute;
		inset-inline: 0;
		inset-block-end: 0;
		display: grid;
		place-items: center;
		color: var(--enc-color-accent-cheer);
		/* The dim strength (T-04 §3, the late phase's 40 %): faint, static, never a layer. */
		opacity: 0.4;
	}
	.foot :global(svg) {
		inline-size: var(--enc-size-icon);
		block-size: var(--enc-size-icon);
	}
</style>
