<!-- C11 CheerChip (DL-BLD-51, TvChip size="sm"'s plate): one cheer, its reaction icon and first name, and "+N" when
  others rode on it (TVS-24). The plate only; where it sits and how it moves are the caller's (CheerLayer's one chip in
  flight, the `dense-cheers` fountain's groups). Extra attributes and attachments go on the plate. -->
<script lang="ts">
	import type { Component } from 'svelte';
	import type { HTMLAttributes } from 'svelte/elements';
	import type { ReactionBurst } from '$lib/party/tv-view';
	import { t } from '$lib/copy/en-tv';
	import Chip from '$lib/components/enc/chip/Chip.svelte';
	import Clap from '$lib/components/enc/icons/Clap.svelte';
	import Flame from '$lib/components/enc/icons/Flame.svelte';
	import Heart from '$lib/components/enc/icons/Heart.svelte';
	import Restart from '$lib/components/enc/icons/Restart.svelte';
	import Star from '$lib/components/enc/icons/Star.svelte';

	interface CheerChipProps extends HTMLAttributes<HTMLSpanElement> {
		kind: ReactionBurst['kind'];
		/** An `emoji` cheer's glyph (#5933), shown in the icon's place. */
		emoji?: string;
		name: string;
		more?: number;
	}
	let { kind, emoji, name, more = 0, class: cls = '', ...rest }: CheerChipProps = $props();

	const ICON: Record<Exclude<ReactionBurst['kind'], 'emoji'>, Component> = {
		clap: Clap,
		love: Heart,
		fire: Flame,
		star: Star,
		again: Restart
	};
	const Icon = $derived(kind === 'emoji' ? null : ICON[kind]);
</script>

<Chip {...rest} surface="tv" size="sm" lead="icon" class={cls} data-cheer={kind}>
	{#if Icon}<span class="icon"><Icon /></span>
	{:else}<span class="icon glyph" data-emoji={emoji}>{emoji}</span>{/if}
	<bdi class="name">{name}</bdi>
	{#if more}<span class="more">{t.tv.cheer.more(more)}</span>{/if}
</Chip>

<style>
	:global(.chip[data-cheer]) {
		max-inline-size: 100%;
	}
	.icon {
		flex: none;
		display: inline-grid;
		color: var(--enc-color-accent-cheer);
	}
	.icon :global(svg) {
		inline-size: var(--enc-size-icon);
		block-size: var(--enc-size-icon);
	}
	/* Sized from the icon's box, not the chip's text, so the glyph never runs into the name. */
	.glyph {
		place-items: center;
		inline-size: var(--enc-size-icon);
		block-size: var(--enc-size-icon);
		font-size: calc(var(--enc-size-icon) * 0.8);
		line-height: 1;
	}
	/* A capped name ellipsizes inside the 150 lane; the "+N" never does (T-04 §3). */
	.name {
		min-inline-size: 0;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.more {
		flex: none;
	}
</style>
