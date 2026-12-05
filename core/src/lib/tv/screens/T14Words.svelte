<!-- T-14 Copy: Words only (screens/tv/T-14): a second screen with just the lyrics, e.g. a tablet facing the singer,
  whatever the room's scene. The copy chip at the safe frame's top, then T-04's turn and engine with LyricStage's
  `words` variant: three centred lines (prev, current at 48, next), no bands, cheers, notices, host chip or QR.
  Between songs: "Next up" and the next singer's names, else "The mic is free". Muted: it never makes an
  AudioContext. Nothing takes focus.
  shortcut: the words follow the server's `positionAt` (T-04's clock); the copy clock (`tv:clock` relayed from the
  main TV, the 300 ms drift check and the "Catching up with the song..." chip, one fps-10 frame user) comes when the
  new TV's main screen relays its clock. -->
<script lang="ts">
	import type { TvSnapshot } from '$lib/contract';
	import { t } from '$lib/copy/en-tv';
	import Screen from '$lib/components/enc/icons/Screen.svelte';
	import NeonWord from '../signs/NeonWord.svelte';
	import { namesOf } from '../lobby/lobby';
	import T04Stage from './T04Stage.svelte';

	let { tv }: { tv: TvSnapshot } = $props();

	const next = $derived(tv.nextUp ? namesOf(tv.nextUp, tv.people) : '');
	const slot = $derived(tv.nextUp ? (tv.people[tv.nextUp.singer.singerId]?.slot ?? 1) : 1);
</script>

<div class="words" data-words>
	<p class="copychip"><Screen aria-hidden="true" /><span>{t.tv.copy.words}</span></p>
	<div class="body">
		{#if tv.now}
			<T04Stage tv={tv} variant="words" />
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
	.copychip {
		display: inline-flex;
		align-items: center;
		justify-self: start;
		gap: var(--enc-space-xs);
		margin: 0;
		padding: 0.15rem 0.8rem;
		border-radius: var(--enc-radius-tv-pill);
		background: var(--enc-color-surface-raised);
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-tv960-secondary);
	}
	.copychip :global(svg) {
		inline-size: 1.25rem;
		block-size: 1.25rem;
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
