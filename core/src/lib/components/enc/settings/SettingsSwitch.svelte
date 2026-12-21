<!-- C13's switch, drawn at a toggle row's end: the row itself is the `role="switch"` button, so this only draws. -->
<script lang="ts">
	import Check from '../icons/Check.svelte';

	let { on, off }: { on: boolean; off: boolean } = $props();
</script>

<span class="tgl" class:on={on} class:off={off}><i><Check aria-hidden="true" /></i></span>

<style>
	/* Toggle: the whole row is the switch; on, the thumb moves, the track fills cyan and a tick shows. */
	.tgl {
		position: relative;
		flex: none;
		width: var(--enc-size-art-row);
		height: calc(var(--enc-size-avatar) + var(--enc-space-3xs));
		border-radius: var(--enc-radius-pill);
		border: var(--enc-border-line) solid var(--enc-color-border-strong);
		background: var(--enc-color-surface-bezel);
		transition:
			background-color var(--enc-motion-duration-ui) var(--enc-motion-easing-out),
			box-shadow var(--enc-motion-duration-ui) var(--enc-motion-easing-out);
	}
	.tgl i {
		position: absolute;
		top: 50%;
		left: var(--enc-space-3xs);
		display: grid;
		place-items: center;
		width: var(--enc-size-icon);
		height: var(--enc-size-icon);
		border-radius: 50%;
		background: var(--enc-color-text-secondary);
		color: var(--enc-color-accent-add);
		transform: translateY(-50%);
		transition: transform var(--enc-motion-duration-ui) var(--enc-motion-easing-out);
	}
	.tgl i :global(svg) {
		width: var(--enc-size-icon-xs);
		height: var(--enc-size-icon-xs);
		opacity: 0;
	}
	/* On, the track glows its own cyan (the style guide's and both prototypes' `.tgl`). */
	.tgl.on {
		border-color: var(--enc-color-accent-add);
		background: var(--enc-color-accent-add);
		--enc-glow-color: var(--enc-color-accent-add);
		box-shadow: var(--enc-glow-sm);
	}
	.tgl.on i {
		background: var(--enc-color-text-on-neon);
		transform: translate(
			calc(var(--enc-size-art-row) - var(--enc-size-icon) - var(--enc-space-3xs) * 2 - var(--enc-border-line) * 2),
			-50%
		);
	}
	.tgl.on i :global(svg) {
		opacity: 1;
	}
	.tgl.off {
		border-style: dashed;
		background: transparent;
	}
	.tgl.off i {
		background: var(--enc-color-text-dim);
	}
</style>
