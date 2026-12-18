<!-- T-05 Song being made (screens/tv/T-05): "Getting Kai's song ready" with its steps, each an icon and a word
  (Never-Colour-Alone), keyed by job so a step changing state repaints only its row. A failed step says so once,
  with nothing after it, and the footer says the singer keeps their spot. No rAF: the spinner is a CSS loop on
  `transform`, still under reduced motion. Nothing is focusable (TVS-33). -->
<script lang="ts">
	import type { TvMaking, TvSnapshot } from '$lib/contract';
	import TvChip from '../chips/TvChip.svelte';
	import TvSteps from '../steps/TvSteps.svelte';
	import Named from '../Named.svelte';
	import { markName } from '../names';
	import TvCorner from '../qr/TvCorner.svelte';
	import HostChip from '../notices/HostChip.svelte';
	import RoomNotice from '../notices/RoomNotice.svelte';
	import { tvViews } from '../views';
	import { afterReads, fitCol, fitCorner, watchFit } from '../fit';
	import { makingView } from './making';

	let { tv }: { tv: TvSnapshot } = $props();
	const views = tvViews(() => tv);

	// The scene's payload carries the card; a `making` scene always has one (D-47).
	const EMPTY: TvMaking = { songId: '', title: '', artist: '', for: { singerId: '' }, steps: [], pct: 0 };
	const making = $derived(tv.scenePayload.scene === 'making' ? tv.scenePayload.making : EMPTY);

	const view = $derived(makingView(tv, making, markName));
	const singer = $derived(views.person(making.for.singerId));
	const partner = $derived(making.partner ? views.person(making.partner.singerId) : null);
	const host = $derived(views.host);
	const notices = $derived(views.notices);

	// T-05 §3 at font scale 1.3: the footer folds first, then the song line; the hero and the steps always stay.
	let col = $state<HTMLElement>();
	let chip = $state<HTMLElement>();
	let hero = $state<HTMLElement>();
	let steps = $state<HTMLElement>();
	let song = $state<HTMLElement>();
	let foot = $state<HTMLElement>();
	let fit: ReturnType<typeof watchFit> | undefined;
	$effect(() => {
		if (!col || !chip || !hero || !steps) return;
		const [c, k, h, s] = [col, chip, hero, steps];
		const drop = [foot, song].filter((e): e is HTMLElement => !!e);
		// Then, where the hero's text still runs under the corner at 1.3, the corner's "Join" folds and the code stays
		// (#4566). Only the lines the clamp shows count: a hidden third line is not under anything.
		fit = watchFit(c, () => {
			fitCol(c, { items: [k, h, s], dropOrder: drop });
			afterReads(() => {
				if (!c.parentElement) return;
				delete k.dataset.capped;
				const pill = k.firstElementChild;
				const shown = h.getBoundingClientRect().bottom;
				const lines = [...(h.querySelector('bdi')?.getClientRects() ?? [])].filter((r) => r.top < shown);
				fitCorner(c.parentElement, [...lines, ...(pill ? [pill] : [])], { keepCode: true });
				// #4898: a duet's chip still under the plate leaves the centre: it takes the row from the column's start
				// to the plate and ends just before it; only past that do its names cut evenly with "…" (#4445).
				const plate = c.parentElement.querySelector('[data-corner-qr]');
				if (!pill || !plate) return;
				const p = plate.getBoundingClientRect();
				const r = pill.getBoundingClientRect();
				if (r.left >= p.right || r.right <= p.left || r.top >= p.bottom || r.bottom <= p.top) return;
				const box = c.getBoundingClientRect();
				const gap = parseFloat(getComputedStyle(c).rowGap) || 0;
				const room = getComputedStyle(c).direction === 'rtl' ? box.right - p.right : p.left - box.left;
				k.style.setProperty('--chip-room', `${Math.max(0, room - gap)}px`);
				k.dataset.capped = '';
			});
		});
		return () => fit?.stop();
	});
	$effect(() => {
		void [view.hero, view.song, view.footer, view.steps.length];
		fit?.refit();
	});
</script>

<div class="making" data-state={view.failed ? 'error' : 'ready'}>
	<TvCorner room={tv.room} />
	<div class="col" bind:this={col}>
		<div class="chip" bind:this={chip}>
			{#if singer}<TvChip person={singer} partner={partner ?? undefined} size="md" lit />{/if}
		</div>
		<h1 class="hero" bind:this={hero}><bdi>{view.hero}</bdi></h1>
		{#if view.song}<p class="song" dir="auto" data-song-meta bind:this={song}>{view.song}</p>{/if}
		<TvSteps steps={view.steps} bind:el={steps} />
		<!-- TVS-17: a live room notice takes the footer's place for its 5 s. -->
		<RoomNotice notices={notices}>
			{#if view.footer}<p class="foot" bind:this={foot}><Named text={view.footer} /></p>{/if}
		</RoomNotice>
	</div>
	{#if host}
		<div class="host"><HostChip host={host} locks={tv.here.host?.locks ?? []} /></div>
	{/if}
</div>

<style>
	/* The column fills the frame above the host chip's row, so the two never meet. */
	.making {
		position: relative;
		display: grid;
		grid-template-rows: minmax(0, 1fr) auto;
		block-size: 100%;
	}
	/* T-05 §3: one centred column, 12.8 apart. The gaps and the steps' padding are frame boxes (their 1.0 value at 540
	   tall, 1rem being 2.963vh), so 1.3 grows the words, not the air between them, and the wait line keeps its room. */
	.col {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: min(0.8rem, 2.37vh);
		block-size: 100%;
		min-block-size: 0;
		/* The frame's width, so a long song line ends in "…" rather than widening the column. */
		inline-size: 100%;
		min-inline-size: 0;
		text-align: center;
	}
	/* Nothing squeezes: a column that is too tall folds its footer, then its song line (fitCol). */
	.col > :global(*) {
		flex-shrink: 0;
	}
	/* #4898: set by the fit pass for a chip under the plate; the room runs from the column's start to the plate. */
	.chip:global([data-capped]) {
		align-self: flex-start;
		inline-size: var(--chip-room);
		text-align: end;
	}
	.chip:global([data-capped]) > :global(*) {
		max-inline-size: 100%;
	}
	.hero {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-black);
		font-size: var(--enc-font-size-tv960-heading);
		line-height: 1.25;
		overflow-wrap: anywhere;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	.song {
		margin: 0;
		max-inline-size: 100%;
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-tv960-name);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	/* Two lines, then "…" (T-05 §3). */
	.foot {
		margin: 0;
		max-inline-size: 100%;
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-tv960-body);
		overflow-wrap: anywhere;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	[data-state='error'] .foot {
		color: var(--enc-color-text-primary);
	}
	/* TVS-20: the host chip at the safe frame's bottom-right corner. */
	.host {
		justify-self: end;
	}
</style>
