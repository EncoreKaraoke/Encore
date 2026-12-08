<!-- T-07 Tap for sound (screens/tv/T-07): the TV's browser needs one press before it can play songs. One centred
  column and the TV's one control, focused on mount so OK works with no arrow first (TV-38a). The button, OK or a click
  anywhere on the page runs `onunlock`; the screen leaves as soon as the sound runs, and a refused press leaves it up
  with focus where it was. -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { t } from '$lib/copy/en-tv';
	import TvIcon from '../TvIcon.svelte';

	let { onunlock }: { onunlock: () => void } = $props();

	let button = $state<HTMLButtonElement>();
	onMount(() => {
		button?.focus();
		// §5: a desktop browser used as a TV: a click anywhere is the press.
		const press = (e: PointerEvent) => {
			if (e.target !== button) onunlock();
		};
		document.addEventListener('pointerdown', press);
		return () => document.removeEventListener('pointerdown', press);
	});
</script>

<section class="t07" data-t07>
	<span class="icon"><TvIcon name="volume" /></span>
	<h1 class="hero">{t.tv.t07.hero}</h1>
	<p class="body">{t.tv.t07.body}</p>
	<button bind:this={button} type="button" class="action" data-tv-primary onclick={onunlock}>
		<TvIcon name="volume" />{t.tv.t07.button}
	</button>
</section>

<style>
	/* T-07 §3: one column, 480 wide, 16 apart, centred in the safe frame. */
	.t07 {
		position: absolute;
		inset: 0;
		margin: auto;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: var(--enc-space-base);
		inline-size: min(30rem, 100%);
		text-align: center;
		animation: flicker-on var(--enc-motion-duration-flicker-tv) steps(1, end) 1;
	}
	.icon {
		display: inline-flex;
		font-size: 4rem;
		color: var(--enc-color-accent-add);
	}
	.hero {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-tv960-lyric);
		font-weight: var(--enc-font-weight-black);
		letter-spacing: var(--enc-font-tracking-display);
		line-height: var(--enc-font-line-height-tight);
		white-space: nowrap;
	}
	.body {
		margin: 0;
		font-size: var(--enc-font-size-tv960-body);
		/* The prototype's `.t-body` leading (#3737). */
		line-height: 1.3;
		color: var(--enc-color-text-secondary);
	}
	/* TVS-08: full-width primary, 56 high (≥ 48, TV-07): no hover, no shadow, no transition; the TV ring (TV-39) is
	   the scene's :focus-visible rule. */
	.action {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: var(--enc-space-xs);
		inline-size: 100%;
		block-size: 3.5rem;
		padding: 0 var(--enc-space-lg);
		border: 0;
		border-radius: var(--enc-radius-tv-pill);
		background: var(--enc-color-accent-primary);
		color: var(--enc-color-text-on-neon);
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-tv960-name);
		font-weight: var(--enc-font-weight-bold);
		/* T-07-AT-07: no pointer styling on a TV (a button's UA default is `default`). */
		cursor: auto;
	}
	/* §10: the scene flickers on; reduced motion swaps it in. */
	@keyframes flicker-on {
		0% {
			opacity: 0;
		}
		20% {
			opacity: 0.6;
		}
		30% {
			opacity: 0.2;
		}
		45% {
			opacity: 1;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.t07 {
			animation: none;
		}
	}
</style>
