<!-- ENC-NGF-006 top-fade hero (shell.md, the prototype's `.bhero`): full bleed at the top of a tab, the room's stage
  light with a glow, fading into color.bg over its last 18 %. `tint` is a singer slot: the glow takes that singer's
  dimmed colour (color.singer-dim.N), as the You and Profile heroes do; without one it is sign pink. -->
<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		/** A singer slot, 1 to 10. */
		tint?: number;
		children: Snippet;
	}
	let { tint, children }: Props = $props();
</script>

<div class="hero" data-hero style:--enc-hero-glow={tint ? `var(--enc-color-singer-dim-${tint})` : undefined}>
	{@render children()}
</div>

<style>
	/* The gradient is the `--enc-pattern-hero` role (design/roles.css). */
	.hero {
		position: relative;
		margin: 0 calc(var(--enc-space-base) * -1) var(--enc-space-sm);
		padding: var(--enc-space-base) var(--enc-space-base) var(--enc-space-md);
		background: var(--enc-pattern-hero);
	}
</style>
