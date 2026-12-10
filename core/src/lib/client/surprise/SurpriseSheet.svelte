<!-- G-11 Surprise me: one random ready song for a guest with no idea, with Add and Another, in C9's sheet over Discover.
  The pick is the server's (D-36); offline, Another picks from Discover's cached Ready tonight shelf under the same
  rules. Add stays in the sheet, which then offers "Added · see the line". Another keeps focus and the card announces
  the new title. The card opens G-10's sheet in this one's place. Loaded only when it opens (AR-08).
  shortcut: the wide dialog is C9's own (phase 5 polish). -->
<script lang="ts">
	import { page } from '$app/state';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import type { Song } from '$lib/contract';
	import { Button } from '$lib/components/ui/button';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import Loading from '$lib/components/enc/loading/Loading.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Plus from '$lib/components/enc/icons/Plus.svelte';
	import Restart from '$lib/components/enc/icons/Restart.svelte';
	import { songViewOf } from '$lib/party/song-view';
	import { AddSong } from '$lib/client/songs/add.svelte';
	import { openSongSheet, sheetToDrawer } from '$lib/client/shell/history.svelte';
	import SurpriseCard from './SurpriseCard.svelte';
	import { afterAnother, fetchPick, pickOffline, type SurprisePick } from './surprise';

	interface Props {
		open: boolean;
		/** Discover's Ready tonight songs, for an offline Another (§7). */
		cached: Song[];
		/** Songs sung tonight, which an offline pick leaves out too. */
		sung: string[];
		onclose: () => void;
	}
	let { open, cached, sung, onclose }: Props = $props();

	let pick = $state<SurprisePick | null>(null);
	let ctl: AbortController | null = null;
	const shown = $derived(pick && 'song' in pick ? pick.song : null);
	const view = $derived(shown ? songViewOf(shown) : null);
	const adder = new AddSong();
	// Added (§5): the pick is in your songs, or, in a room that was idle, already on stage as yours.
	const isAdded = (id: string) =>
		adder.mine.has(id) ||
		(party.now?.songId === id && [party.now.singer, party.now.partner].some((p) => p?.singerId === party.me?.singerId));

	/** Busy songs for the offline pick: on stage, in the line, yours, sung tonight (F14). */
	function busy(): Set<string> {
		const ids = new Set(sung);
		if (party.now) ids.add(party.now.songId);
		for (const id of party.lineOrder) {
			const s = party.turns.get(id)?.songId;
			if (s) ids.add(s);
		}
		for (const s of adder.mine) ids.add(s);
		return ids;
	}

	/** A new pick, never the one showing; a newer ask replaces an older one still on the way (§11). With no other song
	 *  to offer, the card showing stays (`afterAnother`). */
	async function next(): Promise<void> {
		const not = shown?.id ?? null;
		ctl?.abort();
		if (party.connection !== 'online') {
			const song = pickOffline(cached, busy(), not);
			pick = afterAnother(pick, song ? { song } : { empty: true });
			return;
		}
		const mine = (ctl = new AbortController());
		// The first pick follows the page's `?seed=` (G-11 §6); Another doesn't.
		const got = await fetchPick(not, mine.signal, pick === null ? page.url.searchParams.get('seed') : null);
		if (ctl === mine) pick = afterAnother(pick, got);
	}
	$effect(() => {
		if (open && pick === null) void next();
	});
</script>

<ResponsiveSheet
	open={open}
	title={t.surprise.title}
	size="auto"
	aria-label={t.surprise.label}
	data-region="surprise"
	onclose={onclose}
>
	<Loading pending={pick === null} label={t.state.loading.generic} shape="shelf" count={1} sub={false}>
		{#if pick && 'empty' in pick}
			<p class="line">{t.surprise.empty}</p>
		{:else if pick && 'error' in pick}
			<p class="line" role="alert">{t.surprise.error}</p>
		{:else if view}
			<SurpriseCard song={view} onopen={() => openSongSheet(view.id, true)} />
		{/if}
	</Loading>
	{#snippet footer()}
		{#if pick && 'empty' in pick}
			<Button variant="quiet" size="tap" block onclick={onclose}>{t.browse.empty.back}</Button>
		{:else if pick && 'error' in pick}
			<Button variant="secondary" size="tap" block onclick={() => void next()}>{t.state.tryAgain}</Button>
		{:else if view}
			{#if isAdded(view.id)}
				<Button variant="secondary" size="action" block onclick={() => sheetToDrawer('line')}
					><Check aria-hidden="true" />{t.surprise.added}</Button
				>
			{:else}
				<Button variant="primary" size="action" block onclick={() => adder.add(view)}
					><Plus aria-hidden="true" />{t.surprise.add}</Button
				>
			{/if}
			<Button variant="quiet" size="tap" block onclick={() => void next()}
				><Restart aria-hidden="true" />{t.surprise.another}</Button
			>
		{/if}
	{/snippet}
</ResponsiveSheet>

<style>
	.line {
		margin: 0;
		color: var(--enc-color-text-secondary);
	}
</style>
