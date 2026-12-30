<!-- ENC-NGF-005 SongRow (rules.md NG-059 § Swipe to add, NG-060 § Row menus; search.md §2, §6): a flat song row. A tap
  opens the song; a swipe right reveals the cyan Add and, past 40 %, adds it; badges, then ⋯, at the trailing edge.
  The caller owns the state: after `onadd` it passes `status="inline"`, and the row shows In the line and stops
  swiping. -->
<script lang="ts">
	import { onMount, tick } from 'svelte';
	import type { SongView } from '$lib/party/types';
	import { motion } from '$lib/design/motion';
	import More from '../icons/More.svelte';
	import SongArt from '../song-card/SongArt.svelte';
	import { SwipeAdd } from './useSwipeAdd.svelte';
	import { inCanvas } from '../canvas';
	import type { SongRowWords } from './words';

	interface Props {
		song: Pick<SongView, 'id' | 'title' | 'signColour' | 'art'>;
		/** The line under the title ("ABBA · sung 2× tonight"). */
		sub: string;
		words: SongRowWords;
		/** `inline`: already in the line; `banned`: banned in this room. Neither swipes, and each shows its badge. */
		status?: 'ready' | 'inline' | 'banned';
		/** Offline, no row swipes (it has no Add to offer). */
		offline?: boolean;
		/** The list's first row: it peeks once, the first time its page shows it. */
		peek?: boolean;
		onopen: () => void;
		onadd: () => void;
		/** The ⋯; it gets its own button, the anchor for the song menu. */
		onmore?: (opener: HTMLButtonElement) => void;
		menuOpen?: boolean;
	}
	let {
		song,
		sub,
		words: w,
		status = 'ready',
		offline = false,
		peek = false,
		onopen,
		onadd,
		onmore,
		menuOpen = false
	}: Props = $props();

	const PEEK_DELAY_MS = 600;
	let used = false;
	const canAdd = $derived(status === 'ready' && !offline);
	const swipe = new SwipeAdd(() => onadd());
	let openBtn = $state<HTMLButtonElement>();

	// The Add button goes once the song is in the line, so focus stays in the row, on the song.
	function addHere() {
		onadd();
		void tick().then(() => {
			if (!openBtn?.isConnected) return;
			const a = document.activeElement;
			if (!a || a === document.body) openBtn.focus();
		});
	}

	// Once per page per visit, never under reduced motion (the peek is motion, nothing else), and never on the wide
	// canvas, whose rows lead with ⋯ (r6 `spot-sung`, `spot-playlist`).
	// shortcut: keyed by the path, so each list page peeks once a visit; key by list if one page ever holds two.
	const canvas = inCanvas();
	onMount(() => {
		if (!peek || !canAdd || motion.reduced || canvas) return;
		const key = `enc-peek:${location.pathname}`;
		try {
			if (sessionStorage.getItem(key)) return;
			sessionStorage.setItem(key, '1');
		} catch {
			return;
		}
		// Not once the row was used: a tap that opened its song's sheet or menu leaves it still behind them.
		const id = setTimeout(() => !menuOpen && !used && swipe.peek(), PEEK_DELAY_MS);
		return () => clearTimeout(id);
	});
	// The row stays still under its menu: a peek still out goes back as the menu opens.
	$effect(() => {
		if (menuOpen && !swipe.swiping) swipe.pulled = 0;
	});
</script>

<div
	class="row"
	class:swiping={swipe.swiping}
	data-song-row={song.id}
	data-status={offline && status === 'ready' ? 'offline' : status}
	style:--dx="{swipe.pulled}px"
	onpointerdown={canAdd ? swipe.down : undefined}
	onpointermove={canAdd ? swipe.move : undefined}
	onpointerup={canAdd ? swipe.up : undefined}
	onpointercancel={canAdd ? swipe.cancel : undefined}
	onclickcapture={(e) => {
		used = true;
		swipe.click(e);
	}}
>
	<!-- As wide as the row has moved, so its word is cut on purpose until the swipe uncovers it. Kept once the swipe
	  added the song, so it closes with the row as it eases back instead of leaving a gap. -->
	{#if canAdd || status === 'inline'}<span class="reveal" aria-hidden="true" data-clip-ok>{w.reveal}</span>{/if}
	<div class="slide">
		<button type="button" class="open" bind:this={openBtn} onclick={onopen}>
			<SongArt song={song} size="row" />
			<span class="tx"><span>{song.title}</span><span class="sub">{sub}</span></span>
		</button>
		{#if canAdd}
			<button type="button" class="sra" onclick={addHere}>{w.add}</button>
		{:else if status === 'inline'}
			<span class="tag">{w.inLine}</span>
		{:else if status === 'banned' && w.banned}
			<span class="tag">{w.banned}</span>
		{/if}
		{#if onmore}
			<button
				type="button"
				class="more"
				aria-label={w.menu}
				aria-haspopup="menu"
				aria-expanded={menuOpen}
				onclick={(e) => onmore(e.currentTarget)}><More aria-hidden="true" /></button
			>
		{/if}
	</div>
</div>

<style>
	.row {
		position: relative;
		/* The row takes its width from the list, never from its longest word, so a grid or flex parent can't grow. */
		contain: inline-size;
		overflow: clip;
		touch-action: pan-y;
		border-top: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	.row:first-child {
		border-top: 0;
	}
	.row.swiping {
		user-select: none;
	}
	/* DL-BLD-79: a word never breaks inside. When the words' longest one and In the line no longer fit side by side
	  (a 320 phone), In the line and ⋯ drop under the words, at the row's end. */
	.slide {
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		align-items: center;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-tap);
		padding: var(--enc-space-xs) var(--enc-space-base);
		transform: translateX(var(--dx));
		transition: transform var(--enc-motion-duration-ui) var(--enc-motion-easing-out);
	}
	/* The cyan Add under the row, as wide as the row has moved (the tile ＋'s colour, NG-046). */
	.reveal {
		position: absolute;
		inset: 0 auto 0 0;
		display: flex;
		align-items: center;
		box-sizing: border-box;
		width: var(--dx);
		padding-left: min(var(--enc-space-base), var(--dx));
		overflow: hidden;
		background: var(--enc-color-accent-add);
		color: var(--enc-color-text-on-neon);
		font-family: var(--enc-font-family-sign);
		text-transform: uppercase;
		letter-spacing: var(--enc-font-tracking-caps);
		white-space: nowrap;
		transition:
			width var(--enc-motion-duration-ui) var(--enc-motion-easing-out),
			padding-left var(--enc-motion-duration-ui) var(--enc-motion-easing-out);
	}
	.swiping .slide,
	.swiping .reveal {
		transition: none;
	}
	.open {
		appearance: none;
		display: flex;
		flex: 1 1 0;
		/* The art and the words hang from the top, so the words stay put when In the line takes room and they wrap
		  once more (CLAIM 11). */
		align-items: flex-start;
		gap: var(--enc-space-sm);
		/* The flex item's automatic minimum (the art plus the longest word) wraps a word whole; the max caps that
		  minimum at the row, so a word wider than the row breaks (`.tx`'s break-word) and the page never scrolls. */
		max-width: 100%;
		min-height: var(--enc-size-tap);
		padding: 0;
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.open :global(.art) {
		flex: none;
		width: var(--enc-size-art-row);
		height: var(--enc-size-art-row);
		border-radius: var(--enc-radius-sm);
	}
	/* The words wrap in full, never cut (search.md shots: "sung 2× tonight" takes a second line at 360). */
	.tx {
		/* A column, not a grid: its lines take its width, so a word wider than the row breaks inside it. */
		display: flex;
		flex-direction: column;
		min-width: 0;
		overflow-wrap: break-word;
	}
	.sub {
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	/* Screen readers and keyboards get Add as a button (search.md §6); it shows, over the row, only when focused. Its
	  box is the row's either way, only the clip goes, so focusing it moves nothing (CLAIM 11). */
	.sra {
		position: absolute;
		inset: 0;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
		padding: 0;
		border: 0;
		background: var(--enc-color-accent-add);
		color: var(--enc-color-text-on-neon);
		font: inherit;
		font-weight: var(--enc-font-weight-bold);
	}
	.sra:focus-visible {
		clip-path: none;
		z-index: 1;
	}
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
	.more {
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
		color: var(--enc-color-text-dim);
		cursor: pointer;
	}
	.more :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	.more[aria-expanded='true'] {
		background: var(--enc-color-surface-pressed);
		color: var(--enc-color-text-primary);
	}
</style>
