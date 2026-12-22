<!-- The tick row part (#5852 PR 4): one pickable row in a list, the caller's content and a tick at the end. `box` is
  a pressed button (multi-select) with a square box; `radio` a radio with a round one. Picked is shape and fill, never
  colour alone (DS-06). No words of its own: the caller names the row. The `pick` class stays, for name-words. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLButtonAttributes } from 'svelte/elements';
	import Check from '$lib/components/enc/icons/Check.svelte';

	interface TickRowProps extends Omit<HTMLButtonAttributes, 'children'> {
		kind: 'box' | 'radio';
		on: boolean;
		/** sm by default; md when an art leads the row. */
		gap?: 'sm' | 'md';
		/** The tick's check mark: xs by default. */
		mark?: 'xs' | 'sm';
		/** A grid item: it may shrink below its longest word instead of widening the column. */
		shrink?: boolean;
		/** A radio's mark fades in when picked (Who with); otherwise it shows at once, as the prototype's `.pick .ck`. */
		fade?: boolean;
		children: Snippet;
	}

	let { kind, on, gap = 'sm', mark = 'xs', shrink = false, fade = false, children, ...rest }: TickRowProps = $props();
</script>

<button
	{...rest}
	type="button"
	class="pick"
	role={kind === 'radio' ? 'radio' : undefined}
	aria-checked={kind === 'radio' ? on : undefined}
	aria-pressed={kind === 'box' ? on : undefined}
	data-kind={kind}
	data-gap={gap}
	data-shrink={shrink ? '' : undefined}
	data-fade={fade ? '' : undefined}
	data-on={on ? '' : undefined}
>
	{@render children()}
	<span class="tick" data-mark={mark} aria-hidden="true"
		>{#if kind === 'radio' || on}<Check />{/if}</span
	>
</button>

<style>
	.pick {
		appearance: none;
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		width: 100%;
		min-height: var(--enc-size-row);
		padding: var(--enc-space-2xs) var(--enc-space-md) var(--enc-space-2xs) var(--enc-space-2xs);
		border-radius: var(--enc-radius-row);
		border: var(--enc-border-line) solid var(--enc-color-border-subtle);
		background: var(--enc-color-surface-raised);
		color: var(--enc-color-text-primary);
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.pick[data-gap='md'] {
		gap: var(--enc-space-md);
	}
	.pick[data-shrink] {
		min-width: 0;
	}
	.pick[data-kind='box'] {
		transition:
			background var(--enc-motion-duration-tap) var(--enc-motion-easing-out),
			border-color var(--enc-motion-duration-tap) var(--enc-motion-easing-out);
	}
	.pick[data-on] {
		border-color: var(--enc-color-accent-add);
		background: var(--enc-color-surface-pressed);
	}
	/* The tick keeps the row's end: content that doesn't grow leaves the space before it. */
	.tick {
		flex: none;
		display: grid;
		place-items: center;
		margin-left: auto;
		width: var(--enc-size-icon);
		height: var(--enc-size-icon);
		border: var(--enc-border-tube) solid var(--enc-color-border-strong);
	}
	.tick[data-mark='xs'] :global(svg) {
		width: var(--enc-size-icon-xs);
		height: var(--enc-size-icon-xs);
	}
	.tick[data-mark='sm'] :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	.pick[data-kind='box'] .tick {
		border-radius: var(--enc-radius-xs);
		color: var(--enc-color-text-on-neon);
		transition: background var(--enc-motion-duration-tap) var(--enc-motion-easing-out);
	}
	/* The radio's ring, at tube weight so the empty one reads at a glance; its mark fades in when picked. */
	.pick[data-kind='radio'] .tick {
		border-radius: 50%;
	}
	.pick[data-kind='radio'] .tick :global(svg) {
		opacity: 0;
	}
	.pick[data-kind='radio'][data-fade] .tick :global(svg) {
		transition: opacity var(--enc-motion-duration-tap) var(--enc-motion-easing-out);
	}
	.pick[data-on] .tick {
		border-color: var(--enc-color-accent-add);
		background: var(--enc-color-accent-add);
	}
	.pick[data-kind='radio'][data-on] .tick {
		color: var(--enc-color-text-on-neon);
	}
	.pick[data-kind='radio'][data-on] .tick :global(svg) {
		opacity: 1;
	}
	@media (prefers-reduced-motion: reduce) {
		.pick[data-kind='box'],
		.pick[data-kind='box'] .tick {
			transition: none;
		}
	}
</style>
