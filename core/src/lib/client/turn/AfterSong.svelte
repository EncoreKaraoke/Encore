<!-- G-24 §3.4 After-song: a short thank-you once your song leaves the stage. Your chip, the cheer-orange sign ("Nice one,
  Sam" when anyone cheered, else "Thanks for singing, Sam"), one line on how it went, your next song when you have one,
  then Find another song (or Pick your next song) and See the line. The sign hums, and not with reduced motion. -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { t } from '$lib/copy';
	import { ord } from '$lib/copy/format';
	import type { PersonView, SongView } from '$lib/party/types';
	import { Button } from '$lib/components/ui/button';
	import SingerChip from '$lib/components/enc/singer/SingerChip.svelte';
	import Browse from '$lib/components/enc/icons/Browse.svelte';
	import TurnSong from './TurnSong.svelte';
	import ScreenBanner from '$lib/client/shell/ScreenBanner.svelte';

	interface Props {
		singer: PersonView;
		title: string;
		/** People who cheered (D-06), and the newest names. */
		people: number;
		names: string[];
		more: number;
		early: boolean;
		next: { song: SongView; place: number } | null;
		onfind: () => void;
		onseeline: () => void;
	}
	let { singer, title, people, names, more, early, next, onfind, onseeline }: Props = $props();

	const sign = $derived(people ? t.turn.after.niceOne(singer.firstName) : t.turn.after.thanks(singer.firstName));
	const lead = $derived(
		people ? t.turn.after.cheered(people, title) : early ? t.turn.after.endedEarly(title) : t.turn.after.done(title)
	);
	const who = $derived(people && names[0] ? t.cheer.names(names[0], names[1], names[1] ? more : undefined) : '');

	let heading = $state<HTMLElement | null>(null);
	onMount(() => heading?.focus({ preventScroll: true }));
</script>

<main data-region="turn" data-turn-screen="after" data-screen="G-24" aria-label={t.turn.after.label}>
	<div class="bd">
		<ScreenBanner />
		<div class="place" data-region="turn-hero">
			<SingerChip person={singer} size="lg" />
			<h1 class="sign neon-text" data-t={sign} tabindex="-1" bind:this={heading}>{sign}</h1>
			<p class="lead">{lead}</p>
			{#if who}<p class="who">{who}</p>{/if}
		</div>
		{#if next}<TurnSong song={next.song} over={t.turn.after.nextSong(ord(next.place))} />{/if}
		<div class="go" data-region="turn-actions">
			<Button variant="primary" size="action" block onclick={onfind}
				><Browse aria-hidden="true" />{next ? t.turn.after.findAnother : t.turn.after.pickNext}</Button
			>
			{#if next}<Button variant="quiet" size="action" block onclick={onseeline}>{t.turn.after.seeLine}</Button>{/if}
		</div>
	</div>
</main>

<style>
	main {
		box-sizing: border-box;
		min-height: 100dvh;
		display: flex;
		width: 100%;
	}
	.bd {
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		gap: var(--enc-space-lg);
		width: 100%;
		padding: var(--enc-space-xs) var(--enc-space-base) var(--enc-space-xl);
	}
	@media (min-width: 37.5em) {
		.bd {
			/* The prototype's moment column is 1.3 phones of content, with the inset outside it. */
			max-width: calc(var(--enc-size-phone) * 1.3 + var(--enc-space-base) * 2);
			margin-inline: auto;
		}
	}
	/* §3.4 `.place`: the chip, the sign, the lead and one line, centred. */
	.place {
		display: grid;
		justify-items: center;
		gap: var(--enc-space-sm);
		padding-top: var(--enc-space-2xl);
		text-align: center;
	}
	.sign {
		margin: var(--enc-space-lg) 0 0;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-black);
		font-stretch: condensed;
		font-size: var(--enc-font-size-phone-display);
		line-height: var(--enc-font-line-height-tight);
		/* Cream letters in a cheer glow, as the prototype's neon sign. */
		color: var(--enc-color-text-primary);
		--enc-glow-color: var(--enc-color-accent-cheer);
		overflow-wrap: anywhere;
		outline: none;
	}
	/* §9: the sign's neon breathes with the phase's hum, as opacity only; steady with reduced motion. */
	.sign::before {
		content: attr(data-t) / '';
		animation: after-hum var(--enc-phase-hum, var(--enc-motion-duration-hum)) var(--enc-motion-easing-hum) infinite
			alternate;
	}
	@keyframes after-hum {
		to {
			opacity: 0;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.sign::before {
			animation: none;
		}
	}
	:global(html[data-motion='reduce']) .sign::before {
		animation: none;
	}
	.lead {
		margin: 0;
		font-size: var(--enc-font-size-phone-title);
		font-weight: var(--enc-font-weight-semibold);
		overflow-wrap: anywhere;
	}
	.who {
		margin: 0;
		max-width: 32ch;
		font-size: var(--enc-font-size-phone-body);
		color: var(--enc-color-text-secondary);
	}
	/* `.go`: the actions sit at the bottom of the column (thumb reach); centred with the rest from breakpoint.wide. */
	.go {
		display: grid;
		gap: var(--enc-space-sm);
		margin-top: auto;
	}
	@media (min-width: 64em) {
		.bd {
			justify-content: center;
		}
		.go {
			margin-top: 0;
		}
	}
</style>
