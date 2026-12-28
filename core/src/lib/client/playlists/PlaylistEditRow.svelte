<!-- ENC-NGYOU-002 Edit order (list-playlist-edit, NG-060 §3): a playlist row with its grip and no ⋯ or swipe. The grip
  drags by pointer, or picks up with Space and moves with the arrows (C6's Reorder), each step said in the page's
  live region. -->
<script lang="ts">
	import { tick } from 'svelte';
	import { LINE_ROW_WORDS } from '$lib/copy/kit';
	import Grip from '$lib/components/enc/icons/Grip.svelte';
	import SongArt from '$lib/components/enc/song-card/SongArt.svelte';
	import { Reorder } from '$lib/components/enc/line-row/useReorder.svelte';
	import { focusGrip } from '$lib/queue-drag';
	import type { PlaylistRow } from './playlist';

	interface Props {
		row: PlaylistRow;
		index: number;
		count: number;
		badge: string | null;
		onmove: (itemId: string, toIndex: number) => void;
		onsay: (s: string) => void;
	}
	let { row, index, count, badge, onmove, onsay }: Props = $props();
	const w = LINE_ROW_WORDS;
	const song = $derived(row.view.song);

	const reorder = new Reorder(
		() => ({ index, count, title: song.title, sr: w.sr }),
		(to) => {
			const kept = (document.activeElement as HTMLElement | null)?.dataset?.grip === row.item.id;
			onmove(row.item.id, to);
			if (kept) void tick().then(() => focusGrip(row.item.id));
		},
		() => onsay
	);
</script>

<div
	class="row"
	class:drag={reorder.lifted}
	data-line-row
	data-item={row.item.id}
	style:transform={reorder.dy ? `translateY(${reorder.dy}px)` : undefined}
>
	<SongArt song={song} size="row" />
	<span class="tx"><span>{song.title}</span><span class="sub">{song.artist}</span></span>
	{#if badge}<span class="tag">{badge}</span>{/if}
	<button
		type="button"
		class="grip"
		data-grip={row.item.id}
		aria-pressed={reorder.held !== null}
		aria-label={w.gripAria(song.title)}
		onkeydown={reorder.key}
		onblur={reorder.blur}
		onpointerdown={reorder.down}
		onpointermove={reorder.move}
		onpointerup={reorder.up}
		onpointercancel={reorder.up}><Grip aria-hidden="true" /></button
	>
</div>

<style>
	.row {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-tap);
		padding: var(--enc-space-xs) var(--enc-space-base);
		border-top: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		background: var(--enc-color-bg);
	}
	.row.drag {
		position: relative;
		z-index: 1;
		background: var(--enc-color-surface-raised);
	}
	.row :global(.art) {
		flex: none;
		width: var(--enc-size-art-row);
		height: var(--enc-size-art-row);
		border-radius: var(--enc-radius-sm);
	}
	.tx {
		display: grid;
		flex: 1 1 0;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.sub {
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	/* SongRow's badge. */
	.tag {
		flex: none;
		padding: var(--enc-space-3xs) var(--enc-space-sm);
		border: var(--enc-border-line) solid var(--enc-color-border-strong);
		border-radius: var(--enc-radius-pill);
		color: var(--enc-color-text-secondary);
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-min);
		text-transform: uppercase;
		letter-spacing: var(--enc-font-tracking-caps);
		white-space: nowrap;
	}
	.grip {
		appearance: none;
		display: grid;
		flex: none;
		place-items: center;
		width: var(--enc-size-tap-min);
		height: var(--enc-size-tap-min);
		margin-right: calc(-1 * var(--enc-space-sm));
		padding: 0;
		border: 0;
		border-radius: var(--enc-radius-sm);
		background: transparent;
		color: var(--enc-color-text-secondary);
		touch-action: none;
		cursor: grab;
	}
	.grip[aria-pressed='true'] {
		background: var(--enc-color-surface-pressed);
		color: var(--enc-color-text-primary);
	}
</style>
