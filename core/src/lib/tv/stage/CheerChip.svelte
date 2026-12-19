<!-- C11 CheerChip (DL-BLD-51, TvChip size="sm"'s plate): one cheer, its reaction icon and first name, and "+N" when
  others rode on it (TVS-24). The plate only; where it sits and how it moves are the caller's (CheerLayer's one chip in
  flight, the `dense-cheers` fountain's groups). Extra attributes and attachments go on the plate. -->
<script lang="ts">
	import type { Component } from 'svelte';
	import type { HTMLAttributes } from 'svelte/elements';
	import type { ReactionBurst } from '$lib/party/tv-view';
	import { t } from '$lib/copy/en-tv';
	import Clap from '$lib/components/enc/icons/Clap.svelte';
	import Flame from '$lib/components/enc/icons/Flame.svelte';
	import Heart from '$lib/components/enc/icons/Heart.svelte';
	import Restart from '$lib/components/enc/icons/Restart.svelte';
	import Star from '$lib/components/enc/icons/Star.svelte';

	interface CheerChipProps extends HTMLAttributes<HTMLSpanElement> {
		kind: ReactionBurst['kind'];
		name: string;
		more?: number;
	}
	let { kind, name, more = 0, class: cls = '', ...rest }: CheerChipProps = $props();

	const ICON: Record<ReactionBurst['kind'], Component> = {
		clap: Clap,
		love: Heart,
		fire: Flame,
		star: Star,
		again: Restart
	};
	const Icon = $derived(ICON[kind]);
</script>

<span {...rest} class={['chip', cls]} data-cheer={kind}>
	<span class="icon"><Icon /></span>
	<bdi class="name">{name}</bdi>
	{#if more}<span class="more">{t.tv.cheer.more(more)}</span>{/if}
</span>

<style>
	.chip {
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-xs);
		max-inline-size: 100%;
		padding: var(--enc-space-3xs) var(--enc-space-md) var(--enc-space-3xs) var(--enc-space-xs);
		border: var(--enc-border-tv-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-tv-pill);
		background: var(--enc-color-surface-base);
		color: var(--enc-color-text-primary);
		font-family: var(--enc-font-family-body);
		font-size: var(--enc-font-size-tv960-secondary);
		font-weight: var(--enc-font-weight-semibold);
		line-height: 1.2;
		white-space: nowrap;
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
