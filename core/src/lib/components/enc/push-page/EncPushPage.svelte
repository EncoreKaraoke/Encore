<!-- ENC-NGF-003 pushed page (shell.md, the prototype's `main.moment`): a back chevron top-left, the title or a song
  header, and an optional action top-right, over the page's body; the tab bar and mini-player stay. Its move in and
  out is a view transition that push-move.ts starts over the navigation; the CSS is here. A `header` brings its own
  h1, which takes focus as the title would. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import Back from '../icons/Back.svelte';
	import { kitWords } from '../kit-words';

	interface Props {
		title?: string;
		/** In the title's place: a song header, with its own h1. */
		header?: Snippet;
		action?: Snippet;
		onback: () => void;
		children: Snippet;
	}
	let { title, header, action, onback, children }: Props = $props();
	const w = kitWords().pushPage;
</script>

<div class="push" data-push-page>
	<header class="head">
		<button type="button" class="back" aria-label={w.back} onclick={onback}><Back aria-hidden="true" /></button>
		{#if header}
			<div class="title">{@render header()}</div>
		{:else}
			<h1 class="title" tabindex="-1">{title}</h1>
		{/if}
		{#if action}{@render action()}{/if}
	</header>
	{@render children()}
</div>

<style>
	.push {
		view-transition-name: enc-push-page;
		background: var(--enc-color-bg);
	}
	.head {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		margin-bottom: var(--enc-space-base);
	}
	.title {
		flex: 1;
		min-width: 0;
		margin: 0;
		font-size: var(--enc-font-size-phone-title);
	}
	.back {
		appearance: none;
		flex: none;
		display: inline-grid;
		place-items: center;
		width: var(--enc-size-tap);
		height: var(--enc-size-tap);
		margin-left: calc(var(--enc-space-xs) * -1);
		padding: 0;
		border: 0;
		border-radius: var(--enc-radius-pill);
		background: transparent;
		color: var(--enc-color-text-primary);
		cursor: pointer;
	}
	.back :global(svg) {
		width: var(--enc-size-icon);
		height: var(--enc-size-icon);
	}
	.back:active {
		background: var(--enc-color-surface-pressed);
	}
	/* The move (push-move.ts sets `data-push-move` for its length). The dock holds still; in, the page under moves
	   push.distance left as the new one covers it from the right; out reverses both. `fade` (Reduce motion) keeps the
	   view transition's own cross-fade. */
	:global(html[data-push-move] [data-region='nowbar']) {
		view-transition-name: enc-shell-dock;
	}
	:global(html[data-push-move]::view-transition-group(*)) {
		animation-duration: var(--enc-motion-duration-ui);
		animation-timing-function: var(--enc-motion-easing-out);
	}
	:global(html[data-push-move='in']::view-transition-new(root)),
	:global(html[data-push-move='out']::view-transition-old(root)) {
		animation: none;
		opacity: 0;
	}
	:global(html[data-push-move='in']::view-transition-old(root)) {
		animation: enc-push-under var(--enc-motion-duration-ui) var(--enc-motion-easing-out) both;
	}
	:global(html[data-push-move='out']::view-transition-new(root)) {
		animation: enc-push-under var(--enc-motion-duration-ui) var(--enc-motion-easing-out) reverse both;
	}
	:global(html[data-push-move='in']::view-transition-new(enc-push-page)) {
		animation: enc-push-in var(--enc-motion-duration-ui) var(--enc-motion-easing-out) both;
	}
	:global(html[data-push-move='out']::view-transition-old(enc-push-page)) {
		animation: enc-push-in var(--enc-motion-duration-ui) var(--enc-motion-easing-out) reverse both;
	}
	@keyframes -global-enc-push-in {
		from {
			transform: translateX(100%);
		}
	}
	@keyframes -global-enc-push-under {
		to {
			transform: translateX(calc(var(--enc-motion-push-distance) * -100%));
		}
	}
</style>
