<!-- ENC-NGW-003 (wide.md "Now in place", AT-W-09, AT-W-10): the band's song or ⌃ grows Now over the canvas's centre
  column; the Line stays. Now's own block (the song and your status as the band says it, the transport with Restart asked under it, Skip, Key and Guide's
  fine level, every cheer), then Report a problem. ✕, Escape or Back shrinks it to the band, focus back on the band's song; Tab
  stays inside while it is open. No route change: a shallow entry on the page's URL (`openNowInPlace`). -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { closeNowInPlace, openReport } from '$lib/client/shell/history.svelte';
	import PartyNowCard from '$lib/client/drawer/PartyNowCard.svelte';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import { bandStatus } from './band-status.svelte';

	let el = $state<HTMLElement | null>(null);

	onMount(() => {
		el?.querySelector<HTMLElement>('.close')?.focus();
		// Back on the band, under the Now it grew from.
		return () => requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-band-song]')?.focus());
	});

	function onkeydown(e: KeyboardEvent) {
		// A sheet over Now (Report, Locked) takes its own Escape and Tab; so does a menu that took it (a Line row's ⋯),
		// or a control outside Now that has the focus.
		if (page.state.sheet || !el || e.defaultPrevented) return;
		const at = document.activeElement;
		if (at && at !== document.body && !el.contains(at)) return;
		if (e.key === 'Escape') {
			e.preventDefault();
			return closeNowInPlace();
		}
		if (e.key !== 'Tab') return;
		const all = [...el.querySelectorAll<HTMLElement>('button:not(:disabled), [href], input, [tabindex="0"]')];
		const first = all[0];
		const last = all.at(-1);
		if (e.shiftKey && document.activeElement === first) {
			e.preventDefault();
			last?.focus();
		} else if (!e.shiftKey && document.activeElement === last) {
			e.preventDefault();
			first?.focus();
		}
	}
</script>

<svelte:window onkeydown={onkeydown} />

<section class="nowv" data-region="now-in-place" aria-label={t.drawer.nowPlayingVh} bind:this={el}>
	<button type="button" class="close" aria-label={t.state.close} onclick={closeNowInPlace}>
		<Back aria-hidden="true" />
	</button>
	<div data-region="song-card"><PartyNowCard page ask status={bandStatus.line} /></div>
	{#if party.now}
		{@const song = party.now.songId}
		<button type="button" class="report" onclick={() => openReport(song, 'now')}>
			<span>{t.song.page.report}</span><Back aria-hidden="true" />
		</button>
	{/if}
</section>

<style>
	/* r6 `.nowv`: the centre column's width, level with the Line's first row, over the page under it. */
	.nowv {
		position: relative;
		display: grid;
		align-content: start;
		gap: var(--enc-space-lg);
		width: 100%;
		max-width: 40rem;
		margin: 0 auto;
		padding: var(--enc-space-lg) var(--enc-space-lg) var(--enc-space-2xl);
		animation: grow var(--enc-motion-duration-ui) var(--enc-motion-easing-out);
	}
	@keyframes grow {
		from {
			transform: translateY(2rem);
			opacity: 0;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.nowv {
			animation: none;
		}
	}
	/* r6's ⌄ at the block's top right: Back's chevron turned down, a round 44 px target. */
	.close {
		appearance: none;
		position: absolute;
		top: var(--enc-space-lg);
		right: var(--enc-space-lg);
		z-index: 1;
		display: grid;
		place-items: center;
		width: var(--enc-size-tap);
		height: var(--enc-size-tap);
		padding: 0;
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: 50%;
		background: var(--enc-color-surface-raised);
		color: var(--enc-color-text-primary);
		cursor: pointer;
	}
	.close :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		transform: rotate(-90deg);
	}
	/* The song block's head leaves ⌄ its corner. */
	[data-region='song-card'] :global(.head) {
		padding-right: calc(var(--enc-size-tap) + var(--enc-space-sm));
	}
	.report {
		appearance: none;
		display: flex;
		align-items: center;
		justify-content: space-between;
		min-height: var(--enc-size-tap);
		padding: 0 var(--enc-space-base);
		border: 0;
		background: none;
		color: var(--enc-color-text-primary);
		font: inherit;
		font-weight: var(--enc-font-weight-semibold);
		cursor: pointer;
	}
	.report :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		transform: rotate(180deg);
		color: var(--enc-color-text-secondary);
	}
</style>
