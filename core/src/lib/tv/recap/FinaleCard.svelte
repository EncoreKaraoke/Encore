<!-- FinaleCard (screens/tv/T-12 §3): one card of the finale's reel, drawn from `cardOf()`'s view. T-11's RecapCard is
  the three-card grid's; the reel's card is centred, wider and has three more kinds. Opaque and contained (TV-55,
  TV-71), so the reel's crossfade repaints only itself. The ring follows the card: pink for the songs and the thanks,
  the cheer colour for the loudest moment, the late colour for the duet, a hairline for the rest. The firsts show the
  chips that fit, then "+ n more" (`fitRow`, once per change). -->
<script lang="ts">
	import { t } from '$lib/copy/en-tv-screens';
	import TvChip from '../chips/TvChip.svelte';
	import NeonWord from '../signs/NeonWord.svelte';
	import { fitRow, watchFit } from '../fit';
	import type { RecapCardView } from '../screens/finale';

	let { card }: { card: RecapCardView } = $props();

	const RING: Partial<Record<RecapCardView['kind'], string>> = {
		songs: 'var(--enc-color-accent-primary)',
		thanks: 'var(--enc-color-accent-primary)',
		loud: 'var(--enc-color-accent-cheer)',
		duet: 'var(--enc-color-accent-late)'
	};

	let row = $state<HTMLElement>();
	let more = $state<HTMLElement>();
	$effect(() => {
		if (!row || !more || card.kind !== 'firsts') return;
		const [r, m, total] = [row, more, card.total];
		const fit = watchFit(r, () =>
			fitRow(r, { items: [...r.querySelectorAll<HTMLElement>('[data-first]')], more: m, total })
		);
		return fit.stop;
	});
</script>

<article
	class="card"
	data-card={card.kind}
	data-ring={RING[card.kind] ? '' : undefined}
	style:--card-ring={RING[card.kind]}
>
	{#if card.kind === 'songs'}
		<h2 class="title">{t.tv.recap.songsTitle}</h2>
		<p class="stat">{card.stat}</p>
		<p class="sub" data-tv-text="body">{t.tv.t12.songsSub(card.singers, card.people)}</p>
	{:else if card.kind === 'loud'}
		<h2 class="title">{t.tv.t12.loudTitle}</h2>
		<!-- A title in any script, isolated as T-11's is. -->
		<p class="song" data-song-meta><bdi>{card.song}</bdi></p>
		<div class="chips">
			{#if card.who[0]}<TvChip person={card.who[0]} partner={card.who[1]} size="md" />{/if}
			<p class="sub">{t.tv.recap.cheeredBy(card.cheers)}</p>
		</div>
	{:else if card.kind === 'duet'}
		<h2 class="title">{t.tv.t12.duetTitle}</h2>
		<p class="song" data-song-meta><bdi>{card.song}</bdi></p>
		{#if card.who.length}
			<div class="chips">
				{#each card.who as p (p.id)}<TvChip person={p} size="md" />{/each}
			</div>
		{/if}
	{:else if card.kind === 'firsts'}
		<h2 class="title">{t.tv.t12.firstsTitle}</h2>
		<div class="chips firsts" bind:this={row}>
			{#each card.who as p (p.id)}<span data-first><TvChip person={p} size="md" /></span>{/each}
			<span class="more" bind:this={more} hidden></span>
		</div>
	{:else if card.kind === 'cheers'}
		<h2 class="title">{t.tv.recap.cheersTitle}</h2>
		<p class="stat">{card.stat}</p>
	{:else}
		<p class="thanks"><NeonWord text={t.tv.t12.thanks} size="lyric" glow="pink" /></p>
		<p class="title">{t.tv.t12.onPhone}</p>
		{#if card.private}<p class="sub" data-tv-text="body">{t.tv.t12.private}</p>{/if}
	{/if}
</article>

<style>
	/* §3: 595 wide (62 % of 960), 22.4 padding, 16 apart, centred; opaque, on its own paint (TV-55, TV-71). */
	.card {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--enc-space-base);
		box-sizing: border-box;
		inline-size: min(37.2rem, 100%);
		padding: var(--enc-space-xl);
		border-radius: var(--enc-radius-tv-row);
		background: var(--enc-color-surface-base);
		box-shadow: inset 0 0 0 var(--enc-border-tv-hairline) var(--enc-color-border-subtle);
		text-align: center;
		contain: layout paint;
	}
	/* The ring: a tube border in the card's colour plus a hairline at 40 %, inset so the card never paints outside its
	   box (glow-tv's ring, no blur). */
	[data-ring] {
		--enc-ring-color: var(--card-ring);
		--enc-ring-strength: 1;
		box-shadow:
			inset 0 0 0 var(--enc-border-tv-tube) var(--card-ring),
			inset 0 0 0 calc(var(--enc-border-tv-tube) + var(--enc-border-tv-hairline)) var(--enc-ring-outline);
	}
	p,
	h2 {
		margin: 0;
	}
	/* T-11's type (RecapCard, the prototype's `.stat`; #4954): a sign-face title, a black stat at .9. */
	.title {
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-tv960-name);
		font-weight: var(--enc-font-weight-bold);
	}
	.stat {
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-tv960-sign);
		font-weight: var(--enc-font-weight-black);
		font-variant-numeric: tabular-nums;
		line-height: var(--enc-font-line-height-numeral);
	}
	.sub {
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-tv960-body);
		font-variant-numeric: tabular-nums;
	}
	/* The song at 48, 2 lines then "…". */
	.song {
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		overflow: hidden;
		overflow-wrap: anywhere;
		max-inline-size: 100%;
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-tv960-lyric);
		font-weight: var(--enc-font-weight-bold);
		line-height: var(--enc-font-line-height-snug);
	}
	.chips {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: var(--enc-space-md);
		max-inline-size: 100%;
	}
	.firsts {
		inline-size: 100%;
		flex-wrap: nowrap;
	}
	.firsts > :global([hidden]) {
		display: none;
	}
	.more {
		flex: none;
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-tv960-body);
	}
	.thanks {
		font: inherit;
	}
</style>
