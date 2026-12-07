<!-- PicturePicker (02 §7.0; C-04 §4, C-05 §4): a choice made by picture, as stacked buttons (`aria-pressed`), each a
  16:9 picture beside its name and helper; the pressed one has the tube border, the raised surface and a ✓ before its
  name, so it never rests on colour alone (DS-06). The page draws each picture (`picture`) and saves (`onchange`),
  holding its pick with SaveHold. The text drops under the picture when the row can't fit both (C-05 §3 p320). It
  has no disabled of its own: locked or offline, it relies on RoomShell's fieldset. -->
<script lang="ts" generics="V extends string">
	import type { Snippet } from 'svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';

	interface PicturePickerOption<T extends string> {
		value: T;
		label: string;
		helper: string;
	}

	interface PicturePickerProps<T extends string> {
		/** The group's name (`aria-label`), unless `labelledby` names a heading for it. */
		label?: string;
		labelledby?: string;
		value: T;
		options: PicturePickerOption<T>[];
		/** The picture for one option, drawn inside its 16:9 frame. */
		picture: Snippet<[T, boolean]>;
		onchange: (value: T) => void;
		/** The picture's width: C-04 `calc(size.tile-rail * .8)`, C-05 `calc(size.tile-rail * 1.1)`. */
		width?: string;
	}

	let {
		label,
		labelledby,
		value,
		options,
		picture,
		onchange,
		width = 'calc(var(--enc-size-tile-rail) * 1.1)'
	}: PicturePickerProps<V> = $props();
</script>

<div
	class="pics"
	role="group"
	aria-label={labelledby ? undefined : label}
	aria-labelledby={labelledby}
	style:--pic-w={width}
>
	{#each options as o (o.value)}
		{@const on = o.value === value}
		<button type="button" class="pic" aria-pressed={on} data-value={o.value} onclick={() => onchange(o.value)}>
			<span class="frame" aria-hidden="true">{@render picture(o.value, on)}</span>
			<span class="text">
				<b
					>{#if on}<Check aria-hidden="true" />{/if}{o.label}</b
				>
				<span class="helper">{o.helper}</span>
			</span>
		</button>
	{/each}
</div>

<style>
	.pics {
		display: grid;
		gap: var(--enc-space-sm);
	}
	.pic {
		appearance: none;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-md);
		min-height: var(--enc-size-tap);
		padding: var(--enc-space-sm);
		border: var(--enc-border-line) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-base);
		color: var(--enc-color-text-primary);
		font: inherit;
		text-align: start;
		cursor: pointer;
		transition:
			border-color var(--enc-motion-duration-ui) var(--enc-motion-easing-out),
			background-color var(--enc-motion-duration-ui) var(--enc-motion-easing-out);
	}
	.pic[aria-pressed='true'] {
		border: var(--enc-border-tube) solid var(--enc-color-accent-add);
		background: var(--enc-color-surface-raised);
	}
	.pic:disabled {
		cursor: default;
		opacity: 0.55;
	}
	.frame {
		position: relative;
		flex: none;
		width: var(--pic-w);
		aspect-ratio: 16 / 9;
		overflow: hidden;
		border: var(--enc-border-line) solid var(--enc-color-room-tv-bezel);
		border-radius: var(--enc-radius-sm);
		background: var(--enc-color-ink-0);
	}
	/* The text takes the rest of the row, and drops under the picture when less than a picture's width is left. Its
	   gaps are the prototype's `.pict` (3xs). */
	.text {
		flex: 1 1 var(--pic-w);
		display: grid;
		gap: var(--enc-space-3xs);
		min-width: 0;
	}
	/* The name in the sign face, as the prototype's `.pict b`. */
	b {
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-3xs);
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-stretch: condensed;
		font-size: var(--enc-font-size-phone-label);
	}
	b :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		color: var(--enc-color-accent-add);
	}
	.helper {
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	@media (prefers-reduced-motion: reduce) {
		.pic {
			transition: none;
		}
	}
</style>
