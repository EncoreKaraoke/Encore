<!-- AT-W-21 (ENC-NGW-006, r6 spot-surprise): on the canvas, Surprise me's pick sits in place under the search row, not
  in a sheet: the art, title and artist, then Another one and Queue it. Queue it adds it (the shared toast) and the
  pick goes; the title opens the song. G-11's pick and rules, shared with the phone's sheet (SurprisePicker). -->
<script lang="ts">
	import { t } from '$lib/copy';
	import type { Song } from '$lib/party/phone-view';
	import { Button } from '$lib/components/ui/button';
	import SongArt from '$lib/components/enc/song-card/SongArt.svelte';
	import { openSongSheet } from '$lib/client/shell/history.svelte';
	import { SurprisePicker } from '$lib/client/surprise/picker.svelte';

	let { cached, sung, onclose }: { cached: Song[]; sung: string[]; onclose: () => void } = $props();

	const picker = new SurprisePicker(
		() => cached,
		() => sung
	);
	const pick = $derived(picker.pick);
	const view = $derived(picker.view);
	$effect(() => picker.askIfDue());

	function queue(): void {
		if (!view) return;
		if (!picker.isAdded(view.id)) picker.adder.add(view);
		onclose();
	}
</script>

<section class="surp" data-region="surprise" aria-label={t.surprise.label}>
	{#if pick && 'empty' in pick}
		<p class="line">{t.surprise.empty}</p>
	{:else if pick && 'error' in pick}
		<p class="line" role="alert">{t.surprise.error}</p>
		<Button variant="secondary" size="tap" onclick={() => void picker.next()}>{t.state.tryAgain}</Button>
	{:else if view}
		<button type="button" class="song" aria-live="polite" onclick={() => openSongSheet(view.id)}>
			<SongArt song={view} size="row" />
			<span class="txt"><b data-song-meta>{view.title}</b><span class="ar">{view.artist}</span></span>
		</button>
		<span class="acts">
			<Button variant="secondary" size="tap" onclick={() => void picker.next()}>{t.wide.anotherOne}</Button>
			<Button size="tap" onclick={queue}>{t.wide.queueIt}</Button>
		</span>
	{:else}
		<p class="line">{t.state.loading.generic}</p>
	{/if}
</section>

<style>
	.surp {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-sm) var(--enc-space-md);
		min-height: var(--enc-size-action);
	}
	.song {
		appearance: none;
		flex: 1 1 auto;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: var(--enc-space-md);
		padding: 0;
		border: 0;
		background: transparent;
		color: var(--enc-color-text-primary);
		text-align: left;
		cursor: pointer;
	}
	.song > :global(.art) {
		flex: none;
	}
	.txt {
		display: grid;
		min-width: 0;
	}
	.txt b,
	.ar {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.ar,
	.line {
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
	}
	.line {
		flex: 1;
		margin: 0;
	}
	.acts {
		display: inline-flex;
		flex-wrap: wrap;
		gap: var(--enc-space-sm);
		margin-inline-start: auto;
	}
</style>
