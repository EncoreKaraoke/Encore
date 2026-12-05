<!-- T-11 So far (screens/tv/T-11): "The night so far", for the server's 10 s between songs. The title in the phase's
  neon with the screen's one hum, then three recap cards from the server's recap (D-17), never counted here: songs
  sung, the loudest so far, cheers tonight. Up next at the bottom, whose place a live room notice takes (TVS-17). The
  corner QR and the host chip sit in the frame's corners. Nothing here takes focus (section 6). -->
<script lang="ts">
	import type { TvSnapshot } from '$lib/contract';
	import { t } from '$lib/copy/en-tv';
	import TvQr from '../qr/TvQr.svelte';
	import { joinShow } from '../on-screen';
	import NeonWord from '../signs/NeonWord.svelte';
	import TvChip from '../chips/TvChip.svelte';
	import HostChip from '../notices/HostChip.svelte';
	import RoomNotice from '../notices/RoomNotice.svelte';
	import RecapCard from '../recap/RecapCard.svelte';
	import { noticeViews } from '../notices/queue';
	import { personOf } from './attract';
	import { soFarOf } from './so-far';
	import { extraOn } from '../extras-guard.svelte';

	let { tv }: { tv: TvSnapshot } = $props();
	// D-48 `glow-flicker`: the title's halo flickers once as the screen arrives, over its hum.
	const flicker = $derived(extraOn(tv.extras, 'glow-flicker'));

	const cards = $derived(soFarOf(tv));
	const next = $derived(
		tv.nextUp && personOf(tv, tv.nextUp.singer.singerId)
			? {
					singer: personOf(tv, tv.nextUp.singer.singerId)!,
					partner: personOf(tv, tv.nextUp.partner?.singerId) ?? undefined,
					title: tv.nextUp.song?.title
				}
			: null
	);
	const host = $derived(personOf(tv, tv.here.host?.by.singerId));
	const notices = $derived(noticeViews(tv.notices, tv.people));
</script>

<div class="so-far" data-so-far>
	<h1 class="title"><NeonWord text={t.tv.t11.title} size="lyric" glow="phase" halo="pill" hum flicker={flicker} /></h1>
	<div class="cards">
		<RecapCard kind="songs" title={t.tv.recap.songsTitle} stat={cards.songs.stat} sub={cards.songs.sub} />
		{#if cards.loud}
			<RecapCard
				kind="loud"
				title={t.tv.t11.loudTitle}
				song={cards.loud.song}
				singer={cards.loud.singer}
				partner={cards.loud.partner}
				sub={cards.loud.sub}
			/>
		{:else}
			<RecapCard kind="loud" title={t.tv.t11.loudTitle} sub={t.tv.t11.noCheers} />
		{/if}
		<RecapCard kind="cheers" title={t.tv.recap.cheersTitle} stat={cards.cheers.stat} sub={cards.cheers.sub} />
	</div>
	<div class="bottom">
		<RoomNotice notices={notices}>
			{#if next}
				<p class="next" data-region="next-up">
					<span class="label">{t.tv.t09.upNext}</span>
					<TvChip person={next.singer} partner={next.partner} size="md" />
					{#if next.title}<bdi class="next-title">{next.title}</bdi>{/if}
				</p>
			{/if}
		</RoomNotice>
		<!-- The host chip ends the bottom row, so it and Up next never meet. -->
		{#if host}
			<div class="host"><HostChip host={host} locks={tv.here.host?.locks ?? []} /></div>
		{/if}
	</div>
	<div class="corner-qr">
		<TvQr
			svg={tv.room.qrSvg}
			code={tv.room.code}
			size="tv-corner"
			show={joinShow(tv.room.settings.tvOnScreen, false)}
		/>
	</div>
</div>

<style>
	/* T-11 §3 at 960 × 540: the title from the safe frame's top, the cards from y 120 (under the corner QR) to 456,
	   Up next 472 → 513. */
	.so-far {
		display: grid;
		grid-template-rows: auto minmax(0, 1fr) auto;
		row-gap: var(--enc-space-base);
		block-size: 100%;
	}
	/* Painted over its neighbours, so the hum's one layer has nothing above it to promote (TV-71). */
	.title {
		position: relative;
		z-index: 1;
		/* A flex box, so the word's inline-block sits at the top, not on a baseline above the safe frame. */
		display: flex;
		justify-self: start;
		/* §3: y 27 → 82, so the cards below start at 120; at 1.3 the word grows it. */
		min-block-size: 3.4375rem;
		margin: 0;
		font: inherit;
	}
	.cards {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: var(--enc-space-base);
		min-block-size: 0;
		margin-block-start: 1.375rem;
	}
	.bottom {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--enc-space-lg);
		min-inline-size: 0;
		min-block-size: 2.5625rem;
	}
	.bottom > :global(:first-child) {
		min-inline-size: 0;
	}
	.next {
		display: flex;
		align-items: center;
		gap: var(--enc-space-md);
		min-inline-size: 0;
		margin: 0;
	}
	.label {
		flex: none;
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-tv960-secondary);
	}
	/* §3: one line, then "…". */
	.next-title {
		overflow: hidden;
		min-inline-size: 0;
		font-size: var(--enc-font-size-tv960-body);
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.corner-qr {
		position: absolute;
		inset-block-start: 0;
		inset-inline-end: 0;
	}
	.host {
		flex: none;
		margin-inline-start: auto;
	}
</style>
