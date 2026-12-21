<!-- T-12 Finale (screens/tv/T-12): the end of the night. "What a night", then the reel: one FinaleCard at a time, 5 s
  each from the server's `reelStartedAt`, in the server's card order, held on Thanks for singing; the pips count the
  server's cards. A reload resumes the right card. The only motion is the 420 ms crossfade, the incoming card in as
  the outgoing one goes; reduced motion swaps. A live room notice takes the pips' place (TVS-17). No corner
  QR, no host chip, nothing to focus (§3, §6). One timeout per card, no rAF (TVS-25). -->
<script lang="ts">
	import type { TvSnapshot } from '$lib/party/tv-view';
	import { t } from '$lib/copy/en-tv-screens';
	import NeonWord from '../signs/NeonWord.svelte';
	import RoomNotice from '../notices/RoomNotice.svelte';
	import FinaleCard from '../recap/FinaleCard.svelte';
	import { tvViews } from '../views';
	import { cardOf, nextCardAt, reelIndex } from './finale';
	import { serverClock } from '../server-clock.svelte';

	let { tv }: { tv: TvSnapshot } = $props();

	const payload = $derived(tv.scenePayload.scene === 'finale' ? tv.scenePayload : null);
	const cards = $derived(payload?.cards.length ? payload.cards : (['thanks'] as const));
	const startedAt = $derived(payload ? Date.parse(payload.reelStartedAt) : 0);
	const views = tvViews(() => tv);
	const notices = $derived(views.notices);

	// On core's clock (#2771), so two TVs show the same card; it re-reads once the first pong sets the offset.
	let index = $state(0);
	$effect(() => {
		const [n, start, ms] = [cards.length, startedAt, tv.timings.reelCardMs];
		void serverClock.offsetMs;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const tick = () => {
			index = reelIndex(serverClock.now(), start, ms, n);
			const due = nextCardAt(index, start, ms, n);
			if (due !== null) timer = setTimeout(tick, Math.max(0, due - serverClock.now()) + 1);
		};
		tick();
		return () => clearTimeout(timer);
	});

	// The outgoing card, fading out under the incoming one.
	let leaving = $state<number | null>(null);
	let shown: number | undefined;
	$effect(() => {
		const k = index;
		const was = shown;
		shown = k;
		if (was === undefined || was === k || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		leaving = was;
		const done = setTimeout(() => (leaving = null), 420);
		return () => clearTimeout(done);
	});

	const view = (k: number) => cardOf(cards[k] ?? 'thanks', tv.recap, tv);
</script>

<div class="fin" data-reel-card={cards[index]}>
	<h1 class="title"><NeonWord text={t.tv.t12.title} size="lyric" glow="phase" halo="pill" /></h1>
	<div class="reel">
		{#if leaving !== null && leaving !== index}
			<div class="slot" data-leaving>
				{#key leaving}<FinaleCard card={view(leaving)} />{/key}
			</div>
		{/if}
		<div class="slot" data-in={leaving !== null ? '' : undefined}>
			{#key index}<FinaleCard card={view(index)} />{/key}
		</div>
	</div>
	<div class="foot">
		<RoomNotice notices={notices}>
			<p class="pips" role="img" aria-label={t.tv.t12.pips(index + 1, cards.length)}>
				{#each cards as kind, k (kind)}<i data-on={k === index ? '' : undefined}></i>{/each}
				<span aria-hidden="true">{t.tv.t12.pips(index + 1, cards.length)}</span>
			</p>
		</RoomNotice>
	</div>
</div>

<style>
	/* §3: the title (y 27 to 82), the reel (98 to 457) and the pips row (473 to 513), 16 apart, centred. */
	.fin {
		display: grid;
		grid-template-rows: auto minmax(0, 1fr) auto;
		justify-items: center;
		gap: var(--enc-space-base);
		block-size: 100%;
		text-align: center;
	}
	/* y 27 to 82: the word's own box is its line, so its letters stay inside the safe frame. */
	.title {
		margin: 0;
		font: inherit;
	}
	.title :global(.word) {
		display: inline-block;
		line-height: var(--enc-font-line-height-snug);
	}
	.reel {
		display: grid;
		place-items: center;
		inline-size: 100%;
		min-block-size: 0;
	}
	/* Both cards in one cell; the incoming one is later, so it paints over the outgoing one as it fades in. */
	.slot {
		grid-area: 1 / 1;
		display: grid;
		place-items: center;
		inline-size: 100%;
	}
	/* A crossfade (§10): the outgoing card fades out over the same 420 ms, so a taller one never pops off at the end. */
	@media (prefers-reduced-motion: no-preference) {
		.slot[data-in] {
			animation: card-in var(--enc-motion-duration-sheet) var(--enc-motion-easing-out);
		}
		/* At rest it is already gone, so the frame between the fade's end and its removal shows nothing. */
		.slot[data-leaving] {
			opacity: 0;
			animation: card-out var(--enc-motion-duration-sheet) var(--enc-motion-easing-out);
		}
	}
	@keyframes card-in {
		from {
			opacity: 0;
		}
		to {
			opacity: 1;
		}
	}
	@keyframes card-out {
		from {
			opacity: 1;
		}
		to {
			opacity: 0;
		}
	}
	.foot {
		display: grid;
		place-items: center;
		min-block-size: 2.5rem;
	}
	.pips {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		margin: 0;
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-tv960-secondary);
		font-variant-numeric: tabular-nums;
	}
	.pips i {
		inline-size: var(--enc-space-sm);
		block-size: var(--enc-space-sm);
		border-radius: 50%;
		background: var(--enc-color-border-strong);
	}
	.pips i[data-on] {
		background: var(--enc-phase-accent);
	}
	.pips span {
		margin-inline-start: 0.5rem;
	}
</style>
