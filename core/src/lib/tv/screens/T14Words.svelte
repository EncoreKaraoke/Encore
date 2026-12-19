<!-- T-14 Copy: Words only (screens/tv/T-14): a second screen with just the lyrics, e.g. a tablet facing the singer,
  whatever the room's scene. The copy chip at the safe frame's top, then T-04's turn and engine with LyricStage's
  `words` variant: three centred lines (prev, current at 48, next), no bands, cheers, notices, host chip or QR.
  Between songs: "Up next" and the next singer's names, else "The mic is free". Muted: it never makes an
  AudioContext. Nothing takes focus. The words follow the main TV's relayed clock (`followClock.ts`); one fps-10 check
  re-reads it and says "Catching up..." while the room and the TV are 300 ms apart (D-21). The same drift goes to the
  server as `tv:drift` at most every 2 s (§7, #5267), which is what Room › Screens reads for "Out of sync". -->
<script lang="ts">
	import type { ClientEvent, TvSnapshot } from '$lib/party/tv-view';
	import { t } from '$lib/copy/en-tv-screens';
	import Screen from '$lib/components/enc/icons/Screen.svelte';
	import NeonWord from '../signs/NeonWord.svelte';
	import { namesOf } from '../lobby/lobby';
	import { serverClock } from '../server-clock.svelte';
	import { createDriftWatch, createFollowClock, type Relayed } from '../stage/followClock';
	import { playheadClock } from './t04';
	import T04Stage from './T04Stage.svelte';

	let {
		tv,
		relayed = () => null,
		send = () => {}
	}: { tv: TvSnapshot; relayed?: () => Relayed | null; send?: (e: ClientEvent) => void } = $props();

	const follow = createFollowClock({
		base: playheadClock(
			() => tv.now,
			() => serverClock.now()
		),
		relayed: () => relayed(),
		turnId: () => tv.now?.turnId ?? null,
		core: () => serverClock.core(),
		page: () => Date.now()
	});
	let rev = $state(0);
	let catching = $state(false);
	// One read-only check at 10 fps (T-14 §12.1a): it re-anchors the words on a jump and flips the chip, nothing else.
	// It runs inside the stage's lyrics check, the copy's one frame callback (#3801).
	const watch = createDriftWatch((on) => (catching = on));
	/** T-14 §7: how often the copy may tell the server its drift. */
	const DRIFT_REPORT_MS = 2_000;
	let reported = -Infinity;
	const check = () => {
		if (follow.take()) rev++;
		const drift = follow.driftMs();
		const now = Date.now();
		watch(drift, now);
		if (drift !== null && now - reported >= DRIFT_REPORT_MS) {
			reported = now;
			send({ type: 'tv:drift', ms: Math.round(drift) });
		}
	};
	// Paused, the check stops and nothing is behind: the chip goes, through the watch so a resume can show it again.
	$effect(() => {
		if (tv.now?.state === 'paused') watch(null, Date.now());
	});

	const next = $derived(tv.nextUp ? namesOf(tv.nextUp, tv.people) : '');
	const slot = $derived(tv.nextUp ? (tv.people[tv.nextUp.singer.singerId]?.slot ?? 1) : 1);
</script>

<div class="words" data-words>
	<div class="head">
		<p class="copychip"><Screen aria-hidden="true" /><span>{t.tv.copy.words}</span></p>
		{#if catching && tv.now}
			<p class="sync" data-sync>
				<svg class="spin" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 0 1 9 9" /></svg>
				<span>{t.tv.t14.catchingUp}</span>
			</p>
		{/if}
	</div>
	<div class="body">
		{#if tv.now}
			<T04Stage tv={tv} variant="words" follow={follow} followRev={rev} onCheck={check} />
		{:else}
			<div class="between" data-between>
				{#if next}
					<p class="label">{t.tv.t02.nextUp}</p>
					<p class="who"><NeonWord text={next} size="lyric" glow={slot} /></p>
				{:else}
					<p class="who"><NeonWord text={t.tv.t02.micFree} size="lyric" glow="phase" /></p>
				{/if}
			</div>
		{/if}
	</div>
</div>

<style>
	/* T-14 §3: the chip at the safe frame's top, then the words from y 70 to 513 (443 tall), centred. */
	.words {
		display: grid;
		grid-template-rows: auto minmax(0, 1fr);
		row-gap: var(--enc-space-sm);
		block-size: 100%;
	}
	/* The copy chip at the left; the sync chip, while out of sync, at the right (T-14 §3). */
	.head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--enc-space-sm);
	}
	.copychip,
	.sync {
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-xs);
		margin: 0;
		padding: 0.15rem 0.8rem;
		border-radius: var(--enc-radius-tv-pill);
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-tv960-secondary);
	}
	.copychip {
		background: var(--enc-color-surface-raised);
	}
	.sync {
		background: var(--enc-color-status-info-plate);
	}
	.copychip :global(svg),
	.spin {
		inline-size: 1.25rem;
		block-size: 1.25rem;
	}
	.spin {
		fill: none;
		stroke: currentColor;
		stroke-width: 3;
		stroke-linecap: round;
	}
	/* SHARED §9 (#3858): under reduced motion the spinner is a static arc, as on T-01, T-05 and T-16. */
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
	.body {
		min-block-size: 0;
	}
	.between {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: var(--enc-space-base);
		block-size: 100%;
		text-align: center;
	}
	p {
		margin: 0;
	}
	.label {
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-tv960-name);
	}
	.who {
		overflow-wrap: anywhere;
	}
</style>
