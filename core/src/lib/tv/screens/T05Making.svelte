<!-- T-05 Song being made (screens/tv/T-05): "Getting Kai's song ready" with its steps, each an icon and a word
  (Never-Colour-Alone), keyed by job so a step changing state repaints only its row. A failed step says so once,
  with nothing after it, and the footer says the singer keeps their spot. No rAF: the spinner is a CSS loop on
  `transform`, still under reduced motion. Nothing is focusable (TVS-33). -->
<script lang="ts">
	import type { TvMaking, TvSnapshot } from '$lib/contract';
	import { t } from '$lib/copy/en-tv-screens';
	import Alert from '$lib/components/enc/icons/Alert.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Clock from '$lib/components/enc/icons/Clock.svelte';
	import Music from '$lib/components/enc/icons/Music.svelte';
	import TvChip from '../chips/TvChip.svelte';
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

	const view = $derived(makingView(tv, making));
	const singer = $derived(views.person(making.for.singerId));
	const partner = $derived(making.partner ? views.person(making.partner.singerId) : null);
	const host = $derived(views.host);
	const notices = $derived(views.notices);
	const ICON = { done: Check, working: Music, next: Clock, failed: Alert };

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
		{#if view.song}<p class="song" dir="auto" bind:this={song}>{view.song}</p>{/if}
		<ol class="steps" data-region="steps" bind:this={steps}>
			{#each view.steps as step (step.job)}
				{@const Icon = ICON[step.state]}
				<li class="step" data-state={step.state} data-job={step.job}>
					<Icon aria-hidden="true" class="ic" />
					<span class="name">{t.tv.t05.step[step.job]}</span>
					<span class="pill">
						{#if step.state === 'working'}<span class="spin" aria-hidden="true"></span>{/if}
						{#if step.state === 'done'}<Check aria-hidden="true" class="pic" />{/if}
						{t.tv.t05.pill[step.state]}
					</span>
				</li>
			{/each}
		</ol>
		<!-- TVS-17: a live room notice takes the footer's place for its 5 s. -->
		<RoomNotice notices={notices}>
			{#if view.footer}<p class="foot" bind:this={foot}>{view.footer}</p>{/if}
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
	/* A step changing state repaints only its row (TVS-25c). */
	.steps {
		display: grid;
		gap: min(0.5rem, 1.48vh);
		inline-size: min(30rem, 100%);
		margin: 0;
		padding: 0;
		list-style: none;
		contain: layout paint;
	}
	.step {
		display: flex;
		align-items: center;
		gap: var(--enc-space-md);
		padding: min(0.6rem, 1.78vh) 1rem;
		border-radius: var(--enc-radius-tv-sm);
		background: var(--enc-color-surface-base);
		border: var(--enc-border-tv-hairline) solid var(--enc-color-border-subtle);
		text-align: start;
	}
	.step :global(.ic) {
		flex: none;
		inline-size: 1.5rem;
		block-size: 1.5rem;
	}
	.name {
		min-width: 0;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-size: var(--enc-font-size-tv960-name);
	}
	.pill {
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-xs);
		margin-inline-start: auto;
		padding: 0.15rem 0.6rem;
		border-radius: var(--enc-radius-tv-pill);
		font-size: var(--enc-font-size-tv960-secondary);
		white-space: nowrap;
	}
	.pill :global(.pic) {
		inline-size: 1rem;
		block-size: 1rem;
	}
	.step[data-state='done'] {
		border-color: var(--enc-color-status-ok-fg);
	}
	.step[data-state='done'] :global(.ic) {
		color: var(--enc-color-status-ok-fg);
	}
	.step[data-state='done'] .pill {
		background: var(--enc-color-status-ok-plate);
	}
	.step[data-state='working'] {
		border-color: var(--enc-color-status-info-fg);
	}
	.step[data-state='working'] .pill {
		background: var(--enc-color-status-info-plate);
	}
	.step[data-state='next'] {
		border-style: dashed;
		color: var(--enc-color-text-secondary);
	}
	.step[data-state='failed'] {
		border-color: var(--enc-color-status-error-fg);
		background: var(--enc-color-status-error-plate);
		color: var(--enc-color-status-error-text);
	}
	.step[data-state='failed'] .pill {
		background: var(--enc-color-status-error-plate);
	}
	.spin {
		flex: none;
		inline-size: 1rem;
		block-size: 1rem;
		border: var(--enc-border-tv-tube) solid var(--enc-color-border-subtle);
		border-block-start-color: var(--enc-color-status-info-fg);
		border-radius: var(--enc-radius-tv-pill);
	}
	@media (prefers-reduced-motion: no-preference) {
		.spin {
			animation: spin var(--enc-motion-duration-spin) linear infinite;
		}
	}
	@keyframes spin {
		to {
			transform: rotate(1turn);
		}
	}
	.foot {
		margin: 0;
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-tv960-body);
		overflow-wrap: anywhere;
	}
	[data-state='error'] .foot {
		color: var(--enc-color-text-primary);
	}
	/* TVS-20: the host chip at the safe frame's bottom-right corner. */
	.host {
		justify-self: end;
	}
</style>
