<!-- ENC-NGF-005 flat song row (rules.md § Swipe to add, § Row menus; the prototype's `.rows.flat .row`): art, title and
  artist, then its badge and ⋯ at the trailing edge. No ＋: a touch swipe right reveals Add and, past
  gesture.swipe.commit of the row, adds the song (useSwipeAdd). A banned row, one in the line, and every row offline
  don't move. A tap opens the song; a drag never does. The visually hidden "Add to the line" button is the same action
  for screen readers and keyboards; focused, it shows the Add strip. The ⋯ hands its button to `onmore` for a popover. -->
<script lang="ts">
	import { onMount } from 'svelte';
	import type { SongView } from '$lib/party/types';
	import More from '../icons/More.svelte';
	import Tag from '../tag/Tag.svelte';
	import SongArt from '../song-card/SongArt.svelte';
	import { kitWords } from '../kit-words';
	import { motion } from '$lib/design/motion';
	import { SwipeAdd, peekOnce } from './useSwipeAdd.svelte';

	interface Props {
		song: Pick<SongView, 'id' | 'title' | 'artist' | 'signColour' | 'art'>;
		/** `added`: in the line already; `banned`: the host banned it here. Either shows its badge and won't swipe. */
		status?: 'ready' | 'added' | 'banned';
		/** Offline nothing swipes (rule 3). */
		offline?: boolean;
		/** The list's first row: it peeks once per page to show the swipe (rule 7). */
		peek?: boolean;
		/** After the artist, e.g. "sung 2× tonight". */
		sub?: string;
		onopen: (id: string) => void;
		onadd: (id: string) => void;
		onmore: (anchor: HTMLElement) => void;
	}
	let { song, status = 'ready', offline = false, peek = false, sub, onopen, onadd, onmore }: Props = $props();
	const w = kitWords().songRow;

	const swipeOn = $derived(status === 'ready' && !offline);
	const swipe = new SwipeAdd(() => onadd(song.id));
	let row = $state<HTMLElement | null>(null);

	onMount(() => {
		if (!peek || !swipeOn || motion.reduced || !matchMedia('(pointer: coarse)').matches) return;
		if (!peekOnce(location.pathname)) return;
		const t = setTimeout(() => row && swipe.peek(row), 400);
		return () => clearTimeout(t);
	});
</script>

<div
	bind:this={row}
	class="row"
	class:snap={!swipe.swiping}
	data-song-row
	data-status={status}
	style:--pull="{swipe.dx}px"
	onpointerdown={swipeOn ? swipe.down : undefined}
	onpointermove={swipeOn ? swipe.move : undefined}
	onpointerup={swipeOn ? swipe.up : undefined}
	onpointercancel={swipeOn ? swipe.up : undefined}
	onclickcapture={swipe.click}
>
	{#if swipeOn}<span class="reveal" aria-hidden="true">{w.swipe}</span>{/if}
	<div class="slide">
		<SongArt song={song} />
		<button type="button" class="g" onclick={() => onopen(song.id)}>
			<span class="t1">{song.title}</span>
			<span class="t2">{song.artist}{sub ? ` · ${sub}` : ''}</span>
		</button>
		{#if status === 'added'}<Tag label={w.inLine} variant="ok" />{:else if status === 'banned'}<Tag
				label={w.banned}
				variant="no"
			/>{/if}
		<button
			type="button"
			class="more"
			aria-label={w.more(song.title)}
			aria-haspopup="menu"
			onclick={(e) => onmore(e.currentTarget)}><More aria-hidden="true" /></button
		>
	</div>
	{#if swipeOn}
		<button type="button" class="sra" onclick={() => onadd(song.id)}>{w.add}</button>
	{/if}
</div>

<style>
	.row {
		position: relative;
		/* As wide as its list, never its one-line title's length: an ellipsis takes the rest. */
		contain: inline-size;
		overflow: clip;
		touch-action: pan-y;
		border-top: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		/* How far the row shows Add: the finger's pull, set inline. */
		--dx: var(--pull);
	}
	/* The keyboard's Add shows the strip a swipe would. */
	.row:has(.sra:focus-visible) {
		--dx: var(--enc-gesture-swipe-reveal);
	}
	.slide {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-tap);
		padding: var(--enc-space-xs) var(--enc-space-base);
		background: var(--enc-color-bg);
		transform: translateX(var(--dx));
	}
	.snap .slide,
	.snap .reveal {
		transition:
			transform var(--enc-motion-duration-ui) var(--enc-motion-easing-out),
			width var(--enc-motion-duration-ui) var(--enc-motion-easing-out);
	}
	/* The prototype's `.row::before`: cyan Add under the row, as wide as it is pulled. */
	.reveal {
		position: absolute;
		inset: 0 auto 0 0;
		width: var(--dx);
		overflow: hidden;
		display: flex;
		align-items: center;
		box-sizing: border-box;
		padding-left: min(var(--enc-space-base), var(--dx));
		background: var(--enc-color-accent-add);
		color: var(--enc-color-text-on-neon);
		font-family: var(--enc-font-family-sign);
		text-transform: uppercase;
		letter-spacing: var(--enc-font-tracking-caps);
		white-space: nowrap;
	}
	.g {
		appearance: none;
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		padding: 0;
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		text-align: start;
		cursor: pointer;
	}
	.t1,
	.t2 {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.t1 {
		font-weight: var(--enc-font-weight-semibold);
		color: var(--enc-color-text-primary);
	}
	.t2 {
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.more {
		appearance: none;
		flex: none;
		display: inline-grid;
		place-items: center;
		width: var(--enc-size-tap);
		height: var(--enc-size-tap);
		margin-right: calc(var(--enc-space-sm) * -1);
		padding: 0;
		border: 0;
		background: none;
		color: var(--enc-color-text-dim);
		cursor: pointer;
	}
	.more :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	/* Visually hidden until focused; then the strip above shows what it does. */
	.sra {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
</style>
