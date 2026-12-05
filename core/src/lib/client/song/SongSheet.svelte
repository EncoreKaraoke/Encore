<!-- G-10 Song sheet: everything about one song and the way to use it, in C9's sheet at the shallow `/song/[mediaId]`.
  The head (art, title, artist · year · length), the tags, then for a song the box can't make its plate and 3 ready
  alternatives; the footer's place line and one primary: Add (the sheet closes, the toast follows), See it in the
  line for your own pick, Add anyway at last call, or a disabled Can't add tonight with its reason. The song follows
  the store live (`song.upsert`). Report a lyrics problem takes the sheet's place. Loaded only when it opens (AR-08).
  In G-21's swap mode the footer says whose place it takes and the primary is Swap it in. Save to playlist opens G-15
  over it; Sing together opens G-28 in its place.
  shortcut: Save as the last-call primary (R4A-11) and G-25's turn swap come with their screens; the centred dialog polish is phase 5. -->
<script lang="ts">
	import { t, mmss } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { etaOf } from '$lib/party/derive';
	import type { ApiError, ApiOk, Song, SongDetail } from '$lib/contract';
	import { Button } from '$lib/components/ui/button';
	import { Alert, AlertDescription, AlertTitle } from '$lib/components/ui/alert';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import Loading from '$lib/components/enc/loading/Loading.svelte';
	import { useDelayed } from '$lib/components/enc/loading/useDelayed.svelte';
	import SongArt from '$lib/components/enc/song-card/SongArt.svelte';
	import SongCard from '$lib/components/enc/song-card/SongCard.svelte';
	import Tag from '$lib/components/enc/tag/Tag.svelte';
	import AlertIcon from '$lib/components/enc/icons/Alert.svelte';
	import Cloud from '$lib/components/enc/icons/Cloud.svelte';
	import Duet from '$lib/components/enc/icons/Duet.svelte';
	import Pause from '$lib/components/enc/icons/Pause.svelte';
	import Plus from '$lib/components/enc/icons/Plus.svelte';
	import { rowViewOf, tagsOf } from '$lib/client/discover/see-all';
	import { AddSong } from '$lib/client/songs/add.svelte';
	import { swapIn, swapping } from '$lib/client/songs/swap.svelte';
	import Restart from '$lib/components/enc/icons/Restart.svelte';
	import {
		openDuetSheet,
		openSaveSheet,
		openSongSheet,
		sheetToDrawer,
		swapSheet
	} from '$lib/client/shell/history.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Heart from '$lib/components/enc/icons/Heart.svelte';
	import { placeLine, primaryOf } from './song';

	let { id, onclose }: { id: string; onclose: () => void } = $props();

	// The detail (D-36): saved-in, and for a song that can't be made its alternatives. `undefined` while on the way.
	let detail = $state<SongDetail | null | undefined>(undefined);
	$effect(() => {
		const asked = id;
		detail = undefined;
		void load(asked);
	});
	async function load(asked: string): Promise<void> {
		try {
			const res = await fetch(`/api/songs/${encodeURIComponent(asked)}`);
			const body = (await res.json()) as ApiOk<SongDetail> | ApiError;
			if (asked === id) detail = body.ok ? body.data : null;
		} catch {
			if (asked === id) detail = null;
		}
	}

	// S-04: the sheet rises once its detail is in, or after 300 ms with its loading row, so a quick detail opens it at its
	// loaded height and it never grows under the finger (#2666). Once up it stays up, an alternative's detail included.
	const late = useDelayed(() => detail === undefined);
	let risen = $state(false);
	$effect(() => {
		if (detail !== undefined || late.current) risen = true;
	});

	// The store's copy wins while it has one (live `song.upsert`, §7); else the detail's.
	$effect(() => party.hold([id]));
	const song = $derived<Song | null>(
		(() => {
			const base = detail?.song ?? null;
			const live = party.songs.get(id);
			return base && live ? { ...base, state: live.state } : base;
		})()
	);
	const view = $derived(song ? rowViewOf(song, 0) : null);
	const tags = $derived(song ? tagsOf(song).slice(0, 3) : []);
	const TAG_ICONS = { cloud: Cloud, alert: AlertIcon, pause: Pause, duet: Duet } as const;

	const adder = new AddSong();
	const myPick = $derived.by(() => {
		const turnId = party.myTurns.find((tid) => party.turns.get(tid)?.songId === id);
		if (!turnId) return null;
		const turn = party.turns.get(turnId);
		return {
			next: party.myTurns[0] === turnId,
			...(turn?.place != null ? { place: turn.place } : {}),
			...(turn?.etaMin != null ? { etaMin: turn.etaMin } : {})
		};
	});
	const singing = $derived(
		!!party.now && [party.now.singer, party.now.partner].some((p) => p?.singerId === party.me?.singerId)
	);
	const facts = $derived(
		song
			? {
					state: song.state,
					pick: myPick,
					busy: party.myTurns.length > 0 || singing,
					lastCall: !!party.room?.lastCall,
					left: party.lineOrder.length + (party.now ? 1 : 0),
					preview: {
						place: party.lineOrder.length + 1,
						// shortcut: the phone's snapshot carries no intro length (its settings say short or full), so the
						// preview counts no intro card; up when the snapshot sends the server's `songIntroMs`.
						etaMin: etaOf(party, party.lineOrder.length, 0)
					}
				}
			: null
	);
	const primary = $derived(facts ? primaryOf(facts) : null);
	// G-21: while a pick is being swapped, a song you could add swaps in instead (not one you already have, nor a cant).
	const swapFor = $derived(primary === 'add' || primary === 'late' ? swapping.at : null);
	const place = $derived(facts ? placeLine(facts) : null);

	/** Add closes the sheet first; the toast follows on the ack (§6). A banned song's stays open: its refusal's popup
	 *  opens over the sheet and closes back to this Add (D-49, G-06 §12). */
	function add(): void {
		if (!view) return;
		adder.add(view);
		if (!song?.banned) onclose();
	}
</script>

<ResponsiveSheet
	open={risen}
	title={song?.title ?? ''}
	subtitle={song ? t.song.sub(song.artist, song.year, mmss(song.durationSec)) : undefined}
	size="half"
	aria-label={song ? t.song.sheetLabel(song.title, song.artist) : undefined}
	data-ui="enc"
	data-region="song-sheet"
	onclose={onclose}
>
	{#snippet lead()}
		{#if view}<span class="art"><SongArt song={view} size="row" /></span>{/if}
	{/snippet}

	<Loading pending={detail === undefined} label={t.state.loading.generic} shape="rows" count={1} sub={false}>
		{#if detail === null}
			<div class="error" role="alert">
				<p>{t.song.error}</p>
				<span><Button variant="secondary" size="tap" onclick={() => void load(id)}>{t.state.tryAgain}</Button></span>
			</div>
		{:else if song}
			{#if tags.length}
				<div class="tags">
					{#each tags as tag (tag.label)}<Tag
							label={tag.label}
							variant={tag.variant}
							icon={tag.icon ? TAG_ICONS[tag.icon as keyof typeof TAG_ICONS] : undefined}
						/>{/each}
				</div>
			{/if}
			{#if song.state === 'cant'}
				<Alert variant="error" data-plate="cant">
					<AlertIcon aria-hidden="true" />
					<AlertTitle>{t.song.cant.title}</AlertTitle>
					<AlertDescription>{t.song.cant.body(detail?.alternativesFrom ?? 'shelf')}</AlertDescription>
				</Alert>
				{#if detail?.alternatives?.length}
					<ul class="rows">
						{#each detail.alternatives.map(rowViewOf) as alt (alt.id)}
							<li>
								<SongCard
									song={alt}
									layout="row"
									showYear
									added={adder.added.has(alt.id)}
									mine={adder.mine.has(alt.id)}
									onopen={() => openSongSheet(alt.id, true)}
									onadd={() => adder.add(alt)}
									onmine={() => adder.dup()}
								/>
							</li>
						{/each}
					</ul>
				{/if}
			{:else}
				<!-- §3: Report sits in the body, quiet and left-aligned; a song that can't be made has no lyrics to report. -->
				<span class="report"
					><Button
						variant="quiet"
						size="tap"
						onclick={() => swapSheet(`/song/${encodeURIComponent(id)}/report`, 'report', id)}
						>{t.song.report.open}</Button
					></span
				>
			{/if}
		{/if}
	</Loading>

	{#snippet footer()}
		{#if swapFor}
			<p class="when">{t.song.when.replaces(swapFor.title)}</p>
		{:else if song && place}
			<p class="when">
				{place.text}{#if place.late}<b>{place.late}</b>{/if}
			</p>
		{/if}
		{#if swapFor && view}
			<!-- G-21 swap mode: this song takes the place of the pick being swapped, and the drawer opens at The line. -->
			<Button variant="primary" size="action" block onclick={() => swapIn(view)}
				><Restart aria-hidden="true" />{t.song.swapIn}</Button
			>
		{:else if primary === 'add'}
			<Button variant="primary" size="action" block onclick={add}><Plus aria-hidden="true" />{t.song.addLabel}</Button>
		{:else if primary === 'seeLine'}
			<Button variant="secondary" size="action" block onclick={() => sheetToDrawer('line')}>{t.song.seeLine}</Button>
		{:else if primary === 'late'}
			<Button variant="secondary" size="tap" block onclick={add}>{t.song.addAnyway}</Button>
		{:else if primary === 'cant'}
			<Button variant="primary" size="action" block disabled disabledReason={t.song.cantReason}>{t.song.cantAdd}</Button
			>
		{/if}
		{#if !swapFor && song}
			<!-- §3's twin row: G-15's Save to playlist ("Saved" once it is in one of your lists, D-36's savedIn), and
			  G-28's Sing together, which takes the sheet's place; no Sing together for a song that can't be made. -->
			<div class="twin">
				{#if detail?.savedIn.length}
					<Button variant="quiet" size="tap" block aria-label={t.song.savedAria} onclick={() => openSaveSheet(id)}
						><Check aria-hidden="true" />{t.song.saved}</Button
					>
				{:else}
					<Button variant="quiet" size="tap" block onclick={() => openSaveSheet(id)}
						><Heart aria-hidden="true" />{t.song.saveTo}</Button
					>
				{/if}
				{#if primary !== 'cant'}
					<Button variant="quiet" size="tap" block onclick={() => openDuetSheet(id)}
						><Duet aria-hidden="true" />{t.song.singTogether}</Button
					>
				{/if}
			</div>
		{/if}
	{/snippet}
</ResponsiveSheet>

<style>
	/* The head's art: the row art at 1.25 (§3). */
	.art {
		display: block;
		width: calc(var(--enc-size-art-row) * 1.25);
		flex: none;
	}
	.art :global(.art) {
		width: 100%;
		height: auto;
		aspect-ratio: 1;
	}
	.report {
		justify-self: start;
	}
	.tags {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-3xs);
	}
	.rows {
		display: grid;
		gap: var(--enc-space-2xs);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.error p {
		margin: 0 0 var(--enc-space-2xs);
	}
	/* The place line (§3): a sunken plate above the primary. */
	.when {
		margin: 0;
		padding: var(--enc-space-sm) var(--enc-space-md);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-surface-sunken);
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.when b {
		color: var(--enc-color-accent-late);
	}
	/* §3's twin row: Save to playlist and Sing together side by side, each half. */
	.twin {
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: minmax(0, 1fr);
		gap: var(--enc-space-xs);
	}
</style>
