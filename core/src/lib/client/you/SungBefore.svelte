<!-- ENC-NGYOU-003 Sung before (/you/sung, NG-044, F-32): each song you sang in a kept night, the latest first, from
  `GET /api/me/songs`. A row swipes or taps + to add (at its remembered key and guide, NEW-05), pushes its song's page
  (you-song, ENC-NGBE-004: the key and guide edited there; a song the room can't play opens the song sheet, for its
  plate and alternatives), and its ⋯ has Add, Save, Sing with someone and Report a problem. On wide it is a centre page (spot-sung). -->
<script lang="ts">
	import { untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import { SONG_ROW_WORDS } from '$lib/copy/kit';
	import type { MeSongs } from '$lib/party/phone-view';
	import { request } from '$lib/party/api';
	import { party } from '$lib/party/store.svelte';
	import { songViewOf } from '$lib/party/song-view';
	import { Button } from '$lib/components/ui/button';
	import Loading from '$lib/components/enc/loading/Loading.svelte';
	import SongRow from '$lib/components/enc/song-row/SongRow.svelte';
	import EncPopover from '$lib/components/enc/popover/EncPopover.svelte';
	import type { RowMenuItem } from '$lib/components/enc/line-row/RowMenu.svelte';
	import Duet from '$lib/components/enc/icons/Duet.svelte';
	import Heart from '$lib/components/enc/icons/Heart.svelte';
	import Plus from '$lib/components/enc/icons/Plus.svelte';
	import Alert from '$lib/components/enc/icons/Alert.svelte';
	import EncPushPage from '$lib/client/shell/push/EncPushPage.svelte';
	import { openDuetSheet, openReportHere, openSaveSheet, openSongSheet } from '$lib/client/shell/history.svelte';
	import { pushTo } from '$lib/client/shell/push/push';
	import { AddSong } from '$lib/client/songs/add.svelte';
	import { guideName } from '$lib/client/turn/turnState';
	import { inCanvas } from '$lib/components/enc/canvas';

	const canvas = inCanvas();
	type Entry = MeSongs['songs'][number];
	const s = t.you.sung;
	const adder = new AddSong();
	const online = $derived(party.connection === 'online');

	/** `undefined` while on the way, `null` when it failed. */
	let songs = $state<Entry[] | null | undefined>(undefined);
	async function load(): Promise<void> {
		songs = undefined;
		const res = await request<MeSongs>('/api/me/songs');
		songs = res.ok ? res.data.songs : null;
	}
	// Once the phone knows who it is (a cold load waits for the snapshot), and again for another singer.
	$effect(() => {
		if (party.me?.singerId) untrack(() => void load());
	});

	const metaOf = (e: Entry) =>
		s.meta(
			e.song.artist,
			t.turn.key.value(e.keyShift),
			e.guideLevel === null ? null : t.turn.guide[guideName(e.guideLevel)]
		);

	let menu = $state<{ entry: Entry; opener: HTMLElement } | null>(null);
	function itemsOf(e: Entry): RowMenuItem[] {
		const mine = adder.mine.has(e.song.id);
		return [
			{
				label: mine ? t.search.row.inLine : t.search.row.add,
				icon: Plus,
				disabled: mine || e.song.state === 'cant',
				onselect: () => adder.add(e.song)
			},
			{ label: t.turn.yours.save, icon: Heart, onselect: () => openSaveSheet(e.song.id) },
			{ label: t.duet.who.label, icon: Duet, onselect: () => openDuetSheet(e.song.id, true) },
			// The song sheet's Report a problem, now that the row's tap pushes you-song (as Search's ⋯ has it).
			{ label: t.song.page.report, icon: Alert, onselect: () => openReportHere(e.song.id), apart: true }
		];
	}
</script>

<!-- The canvas titles the page in the body face, as r6's spot-sung does; the phone keeps the push page's own. -->
{#snippet head()}<h1 class="title" tabindex="-1">{t.search.sungBefore}</h1>{/snippet}

<EncPushPage title={t.search.sungBefore} parent={resolve('/you')} header={canvas ? head : undefined}>
	<div data-screen="NG-044-sung" class="sung">
		<Loading pending={songs === undefined} label={t.state.loading.generic} shape="rows" count={5}>
			{#if songs === null}
				<div class="error" role="alert">
					<p>{t.state.someDidntLoad}</p>
					<span><Button variant="secondary" size="tap" onclick={() => void load()}>{t.state.tryAgain}</Button></span>
				</div>
			{:else if songs?.length}
				<ul class="rows" data-region="songs">
					{#each songs as e, i (e.song.id)}
						{@const cant = e.song.state === 'cant'}
						<li data-item={e.song.id}>
							<SongRow
								song={songViewOf(e.song)}
								sub={metaOf(e)}
								words={cant ? { ...SONG_ROW_WORDS, banned: '' } : SONG_ROW_WORDS}
								status={cant ? 'banned' : adder.mine.has(e.song.id) ? 'inline' : 'ready'}
								offline={!online}
								peek={i === 0}
								onopen={() =>
									cant
										? openSongSheet(e.song.id)
										: pushTo(resolve('/(client)/you/sung/[mediaId]', { mediaId: e.song.id }))}
								onadd={() => adder.add(e.song)}
								onmore={(opener) => (menu = { entry: e, opener })}
								menuOpen={menu?.entry.song.id === e.song.id}
							/>
						</li>
					{/each}
				</ul>
			{:else if songs}
				<p class="empty" data-region="songs">{s.empty}</p>
			{/if}
		</Loading>
	</div>
</EncPushPage>

{#if menu}
	<EncPopover
		label={t.search.row.menu}
		items={itemsOf(menu.entry)}
		opener={menu.opener}
		onclose={() => (menu = null)}
	/>
{/if}

<style>
	.sung {
		min-width: 0;
	}
	.rows {
		display: grid;
		margin: 0 calc(var(--enc-space-base) * -1);
		padding: 0;
		list-style: none;
	}
	.rows li + li {
		border-top: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	.empty,
	.error p {
		margin: 0;
		color: var(--enc-color-text-secondary);
	}
	.error {
		display: grid;
		gap: var(--enc-space-sm);
		justify-items: start;
	}
	.title {
		margin: 0;
		font-family: inherit;
		font-weight: var(--enc-font-weight-semibold);
		font-stretch: normal;
		font-size: var(--enc-font-size-phone-title);
		overflow-wrap: anywhere;
	}
	/* Wide: the rows stay in the centre column's reading width, their art under Back (spot-sung). */
	@media (width >= 64em) {
		.sung {
			max-width: calc(var(--enc-size-phone) * 1.8);
		}
	}
</style>
