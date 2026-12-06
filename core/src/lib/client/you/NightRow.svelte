<!-- G-33 §3's night row: the night's best song's art, the date in the sign face, the place · songs · cheers, and the
  chevron. The whole row is the link to the night, G-34. -->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import type { NightSummary } from '$lib/contract/nights';
	import SongArt from '$lib/components/enc/song-card/SongArt.svelte';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import Duet from '$lib/components/enc/icons/Duet.svelte';
	import { rowViewOf } from '$lib/client/discover/see-all';
	import { lit } from '$lib/client/playlists/playlist';

	let { night, index }: { night: NightSummary; index: number } = $props();
	const art = $derived(lit(night.bestSong, rowViewOf(night.bestSong, index)));
	const href = $derived(resolve('/(client)/you/nights/[id]', { id: night.id }));
</script>

<a class="night" href={href} data-night={night.id}>
	<span class="art"
		><SongArt song={art} size="row"
			>{#if night.bestSong.duet}<Duet />{/if}</SongArt
		></span
	>
	<span class="tx">
		<b>{night.date}</b>
		<small>{t.you.nights.rowMeta(night.place || t.you.nights.placeUnknown, night.songCount, night.cheers)}</small>
	</span>
	<Back class="chev" aria-hidden="true" />
</a>

<style>
	.night {
		display: flex;
		align-items: center;
		gap: var(--enc-space-md);
		min-height: var(--enc-size-row);
		padding: var(--enc-space-sm) var(--enc-space-md);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-surface-base);
		color: var(--enc-color-text-primary);
		text-decoration: none;
		transition: background-color var(--enc-motion-duration-tap) var(--enc-motion-easing-out);
	}
	.night:hover {
		background: var(--enc-color-surface-raised);
	}
	.night:active {
		background: var(--enc-color-surface-pressed);
	}
	.art {
		display: block;
		flex: none;
		width: var(--enc-size-art-row);
	}
	.art :global(.art) {
		border-radius: var(--enc-radius-sm);
	}
	.tx {
		display: grid;
		flex: 1;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	b {
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-stretch: condensed;
		font-size: var(--enc-font-size-phone-label);
	}
	small {
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	/* The back arrow mirrored, as C13's rows. */
	.night :global(.chev) {
		flex: none;
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		color: var(--enc-color-text-secondary);
		transform: scaleX(-1);
	}
</style>
