<!-- G-34 Your night (/you/nights/[id]): one night's recap as a rail of cards, and Save picture. A past night is D-35's
  `NightRecap`; `tonight` is tonight's (`TonightRecap`), whose room totals follow the store's `recap` live (D-17,
  AR-12), the card in view kept. Save picture draws the card in view to a PNG on the phone and shares or downloads it
  (no server call). No writes; offline the cards and the picture still work.
  shortcut: the page waits on its load (for S-03's 404), so S-04's story card shows only while a fixture room holds
  loads; `tonight` after the night ended isn't redirected to its saved id yet. -->
<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import { hasAppEntryBefore } from '$lib/client/shell/back';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import type { PersonRef } from '$lib/party/phone-view';
	import { party } from '$lib/party/store.svelte';
	import { durations } from '$lib/design/tokens';
	import { Button } from '$lib/components/ui/button';
	import { toast } from '$lib/components/enc/toast/toast';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import { focusPageHeading } from '$lib/components/enc/page-heading';
	import ScreenBanner from '$lib/client/shell/ScreenBanner.svelte';
	import Loading from '$lib/components/enc/loading/Loading.svelte';
	import { device } from '$lib/client/device.svelte';
	import { saveNightPicture } from '$lib/night-picture';
	import RecapCard from './RecapCard.svelte';
	import { pastCards, tonightCards, type NightLoad, type RecapCardView } from './night';
	import { inCanvas } from '$lib/components/enc/canvas';
	import DotLine from '$lib/components/enc/DotLine.svelte';

	/** `night` is null when its load failed (§5): the title row stays, with the error line and Try again (#5368).
	 *  `loading`: the title row, live, over S-04's story card (§5). */
	let {
		night,
		loading = false,
		tonight = night?.kind === 'tonight',
		onretry
	}: { night: NightLoad; loading?: boolean; tonight?: boolean; onretry?: () => Promise<void> } = $props();
	const n = t.you.night;

	const nameOf = (p: PersonRef) => party.people.get(p.singerId)?.firstName ?? t.state.someone;
	// ENC-NGYOU-003 (night.html): a past night is titled with its date; "Your night" only until it loads.
	const title = $derived(tonight ? t.room.sheet.tonight : night?.kind === 'past' ? night.recap.date : n.title);
	// #6047 (r6 spot-night): on the canvas one card fills the column at 4:5, with a past night's row line under it.
	const canvas = inCanvas();
	const meta = $derived(
		night?.kind === 'past'
			? t.you.nights.rowMeta(
					night.recap.place || t.you.nights.placeUnknown,
					night.recap.songs.length,
					night.recap.cheers
				)
			: ''
	);
	const cards = $derived.by<RecapCardView[]>(() => {
		if (!night) return [];
		if (night.kind === 'past') return pastCards(night.recap, nameOf);
		// The room's numbers are the store's live `recap` when it has one (D-17), else the answer's own.
		const recap = { ...night.recap, room: party.recap ?? night.recap.room };
		return tonightCards(recap, { name: party.room?.name ?? '', meId: party.me?.singerId }, nameOf);
	});

	// The card in view, read off the rail as it scrolls; Save picture draws it.
	let rail = $state<HTMLElement | null>(null);
	let current = $state(0);
	const step = () => {
		const first = rail?.querySelector<HTMLElement>('[data-card]');
		if (!rail || !first) return 0;
		return first.offsetWidth + parseFloat(getComputedStyle(rail).columnGap || '0');
	};
	function onScroll(): void {
		const s = step();
		if (s) current = Math.min(cards.length - 1, Math.max(0, Math.round(rail!.scrollLeft / s)));
	}
	const reduced = () => device.reduceMotion || matchMedia('(prefers-reduced-motion: reduce)').matches;
	/** ← / → move one card (§6); a jump under reduced motion (§9). */
	function onKey(e: KeyboardEvent): void {
		const dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
		if (!dir || !rail) return;
		e.preventDefault();
		rail.scrollBy({ left: dir * step(), behavior: reduced() ? 'auto' : 'smooth' });
	}

	let saving = $state(false);
	let saved = $state(false);
	async function save(): Promise<void> {
		if (saving) return;
		const card = cards[current];
		if (!card) return;
		saving = true;
		const css = getComputedStyle(document.documentElement);
		try {
			const kept = await saveNightPicture(
				{ kick: card.label, big: card.big, sub: [card.sub] },
				{
					heading: title,
					fill: css.getPropertyValue(`--enc-color-accent-${card.colour}`).trim(),
					ink: css.getPropertyValue('--enc-color-text-on-neon').trim()
				},
				night?.kind === 'past' ? night.recap.day : undefined
			);
			// A closed share sheet saved nothing: no "Saved to your photos." (#4980).
			if (!kept) return;
			saved = true;
			setTimeout(() => (saved = false), durations.done);
			toast.info(t.toast.night.picSaved);
		} catch {
			toast.fail(t.toast.night.picFailed, { onretry: () => void save() });
		} finally {
			saving = false;
		}
	}

	// Back (AR-42): the entry before when it is the parent, else the parent in this one's place.
	const parent = $derived(tonight ? '/you' : '/you/nights');
	let fromParent = false;
	afterNavigate((nav) => {
		fromParent = nav.type !== 'enter' && nav.from?.url.pathname === parent;
	});
	function back(): void {
		if (fromParent && hasAppEntryBefore()) history.back();
		else void goto(resolve(tonight ? '/you' : '/you/nights'), { replaceState: true });
	}
	onMount(() => focusPageHeading());
	// Try again goes with the alert it sits in, so focus goes back to the heading (as G-33's, #5367).
	// A failed retry draws the alert anew, so a screen reader announces it again.
	let failures = $state(0);
	const retry = () =>
		void onretry?.()
			.then(tick)
			.then(() => {
				if (!night) failures++;
				focusPageHeading();
			});
</script>

<main data-screen="G-34" class="g34" class:canvas={canvas}>
	<div class="top" data-region="page-head">
		<Button variant="secondary" size="icon" aria-label={t.nav.back} onclick={back}><Back aria-hidden="true" /></Button>
		<h1 tabindex="-1">{title}</h1>
	</div>
	<ScreenBanner />

	<div class="body" data-region="page-body">
		<Loading pending={loading} label={t.state.loading.night} shape="story">
			{#if !night}
				{#key failures}
					<div class="error" role="alert">
						<p>{t.state.someDidntLoad}</p>
						<span><Button variant="secondary" size="tap" onclick={retry}>{t.state.tryAgain}</Button></span>
					</div>
				{/key}
			{:else}
				<!-- A scroll region the keyboard moves through with ← / → (§6). -->
				<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
				<div
					class="rail"
					bind:this={rail}
					role="region"
					tabindex="0"
					aria-label={n.railLabel}
					data-region="recap-cards"
					onscroll={onScroll}
					onkeydown={onKey}
				>
					{#each cards as card, i (i)}<RecapCard card={card} index={i} count={cards.length} />{/each}
				</div>
				{#if canvas && meta}<p class="meta" data-region="night-meta"><DotLine text={meta} /></p>{/if}
			{/if}
		</Loading>
	</div>

	{#if night}
		<div class="go" data-region="page-action">
			<Button
				variant="primary"
				size="action"
				block
				loading={saving}
				loadingLabel={t.state.saving}
				done={saved}
				doneLabel={t.state.saved}
				onclick={() => void save()}
				>{#if !canvas}<Check aria-hidden="true" />{/if}{n.save}</Button
			>
		</div>
	{/if}
</main>

<style>
	/* The page fills the screen above the Now bar, so Save picture sits at its foot (the prototype's `.go`). */
	.g34 {
		display: flex;
		flex-direction: column;
		gap: var(--enc-space-lg);
		padding: var(--enc-space-xs) var(--enc-space-base) 0;
		min-width: 0;
		min-height: calc(100dvh - var(--dock-h, 0rem));
	}
	.top {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-tap);
	}
	h1 {
		margin: 0;
		min-width: 0;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-stretch: condensed;
		font-size: var(--enc-font-size-page-title);
		line-height: var(--enc-font-line-height-tight);
		outline: none;
	}
	/* No "Swipe for more cards." under the rail (less text): its dots and the next card's edge show there are more. */
	.body {
		min-width: 0;
	}
	/* §3: the rail bleeds to the screen's edge and snaps a card to the centre; only it scrolls sideways. */
	.rail {
		display: flex;
		gap: var(--enc-space-md);
		margin: 0 calc(var(--enc-space-base) * -1);
		padding: var(--enc-space-3xs) var(--enc-space-base) var(--enc-space-xs);
		overflow-x: auto;
		overscroll-behavior-x: contain;
		scroll-snap-type: x mandatory;
		scrollbar-width: thin;
	}
	@media (pointer: coarse) {
		.rail {
			scrollbar-width: none;
		}
	}
	/* §5: a failed load is S-02's line with Try again, under the title row (#5368). */
	.error {
		display: grid;
		gap: var(--enc-space-sm);
		justify-items: start;
	}
	.error p {
		margin: 0;
		color: var(--enc-color-text-secondary);
	}
	/* The one action, pinned over the Now bar with a fade into the phase's background. While the page scrolls, its
	   bottom inset sits under the bar, so the button meets the bar's edge (the prototype's `.go.stick`, bottom -xl). */
	.go {
		position: sticky;
		margin-top: auto;
		bottom: calc(var(--dock-h, 0rem) - var(--enc-space-xl));
		padding: var(--enc-space-lg) 0 var(--enc-space-xl);
		background: linear-gradient(to bottom, transparent, var(--enc-phase-bg) var(--enc-space-lg));
	}
	/* The canvas (spot-night): a centre page, so its title is a pushed page's size beside Back; the recap cards stay
	   G-34's rail (the mock's one art box is their placeholder). */
	:global(.enc-canvas) h1 {
		font-size: var(--enc-font-size-phone-title);
	}
	/* The column is the prototype's 1.8 phones wide inside its gutters, so the max adds them. */
	@media (width >= 37.5em) {
		.g34 {
			width: 100%;
			max-width: calc(var(--enc-size-phone) * 1.8 + var(--enc-space-base) * 2);
			margin-inline: auto;
		}
	}
	@media (width >= 64em) {
		.g34 {
			max-width: calc(var(--enc-size-phone) * 1.8 + var(--enc-space-xl) * 2);
			margin-inline: 0;
			padding-inline: var(--enc-space-xl);
		}
		h1 {
			font-size: var(--enc-font-size-phone-display);
		}
		/* The Now bar has no inset above it here, so the action's own bottom inset ends at the bar's edge. */
		.go {
			bottom: var(--dock-h, 0rem);
		}
	}
	/* The canvas (#6047, r6 spot-night): the centre column's page, titled in the body face beside Back; one card at a
	   time across the column at 4:5, the row line under it, and Save picture right after, not pinned. */
	.g34.canvas {
		gap: var(--enc-space-md);
		max-width: none;
		min-height: 0;
		margin-inline: 0;
	}
	.canvas h1 {
		font-family: inherit;
		font-weight: var(--enc-font-weight-semibold);
		font-stretch: normal;
		font-size: var(--enc-font-size-phone-title);
	}
	.canvas .rail {
		margin: 0;
		padding: 0;
	}
	/* Short of the screen's height less the header, the line, Save picture and the band, so Save stays in view (the
	   main action, quality()); a landscape canvas draws it shorter than r6's 4:5. */
	.canvas .rail :global([data-card]) {
		width: 100%;
		aspect-ratio: 4 / 5;
		min-height: 0;
		max-height: calc(100dvh - var(--dock-h, 0rem) - 16rem);
	}
	.meta {
		margin: var(--enc-space-md) 0 0;
		font-size: var(--enc-font-size-phone-small);
	}
	.canvas .go {
		position: static;
		margin-top: 0;
		padding: 0 0 var(--enc-space-xl);
		background: none;
	}
</style>
