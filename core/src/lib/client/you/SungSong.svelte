<!-- ENC-NGBE-004 you-song (NG-044, NEW-05): a song you sang, pushed from its Sung before row. Its length and how often
  you sang it, then Your setting: the Key and Guide its next add uses, each change saved at once
  (`PUT /api/me/songs/{mediaId}/prefs`, shown before the answer and put back if it fails), then Add to the line. -->
<script lang="ts">
	import { untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import { mmss } from '$lib/copy/format';
	import type { MeSongs, SongPrefs } from '$lib/party/phone-view';
	import { request } from '$lib/party/api';
	import { party } from '$lib/party/store.svelte';
	import { songViewOf } from '$lib/party/song-view';
	import { Button } from '$lib/components/ui/button';
	import Loading from '$lib/components/enc/loading/Loading.svelte';
	import SongArt from '$lib/components/enc/song-card/SongArt.svelte';
	import { toast } from '$lib/components/enc/toast/toast';
	import EncPushPage from '$lib/client/shell/push/EncPushPage.svelte';
	import { AddSong } from '$lib/client/songs/add.svelte';
	import KeyStepper from '$lib/client/turn/KeyStepper.svelte';
	import GuideSwitch from '$lib/client/turn/GuideSwitch.svelte';
	import { guideName } from '$lib/client/turn/turnState';
	import { GUIDE_LEVEL } from '$lib/client/turn/deck';
	import { lastOn } from './sung';
	import { inCanvas } from '$lib/components/enc/canvas';

	const canvas = inCanvas();
	let { mediaId }: { mediaId: string } = $props();

	type Entry = MeSongs['songs'][number];
	const s = t.you.sung;
	const sound = t.turn.sound;
	const adder = new AddSong();
	const online = $derived(party.connection === 'online');
	const keyId = $props.id();
	const guideId = `${keyId}-guide`;

	/** `undefined` while on the way, `null` when it failed. */
	let entry = $state<Entry | null | undefined>(undefined);
	let missing = $state(false);
	/** What the rows show; `saved` is the server's, put back when a save fails. */
	let shown = $state<SongPrefs>({ keyShift: 0, guideLevel: null });
	let saved: SongPrefs = { keyShift: 0, guideLevel: null };
	let n = 0;
	let savedAt = 0;

	async function load(): Promise<void> {
		entry = undefined;
		const res = await request<MeSongs>('/api/me/songs');
		const found = res.ok ? res.data.songs.find((e) => e.song.id === mediaId) : undefined;
		missing = res.ok && !found;
		entry = res.ok ? (found ?? null) : null;
		if (found) shown = saved = { keyShift: found.keyShift, guideLevel: found.guideLevel };
	}
	$effect(() => {
		if (party.me?.singerId) untrack(() => void load());
	});

	async function save(change: Partial<SongPrefs>): Promise<void> {
		const next = { ...shown, ...change };
		shown = next;
		const mine = ++n;
		const res = await request<SongPrefs>(`/api/me/songs/${encodeURIComponent(mediaId)}/prefs`, {
			method: 'PUT',
			body: JSON.stringify(next)
		});
		// An answer older than the one `saved` holds is stale: a later failure must not put back an older setting.
		if (res.ok && mine > savedAt) {
			saved = res.data;
			savedAt = mine;
		}
		// Only the latest change speaks: an earlier answer arriving late may not move the rows under the thumb.
		if (mine !== n) return;
		shown = saved;
		if (!res.ok) toast.fail(t.state.couldntSaveShort);
	}
</script>

<EncPushPage title={entry?.song.title ?? t.search.sungBefore} parent={resolve('/you/sung')}>
	<!-- The prototype's `[data-meta="song"]` head: the title, the artist under it. The canvas has the title alone, in the
	  body face (spot-you-song). -->
	{#snippet header()}
		<div class="hd" class:canvas={canvas}>
			<h1 tabindex="-1">{entry?.song.title ?? t.search.sungBefore}</h1>
			{#if entry && !canvas}<p class="sub">{entry.song.artist}</p>{/if}
		</div>
	{/snippet}
	<div data-screen="NG-044-song" class="page" class:canvas={canvas}>
		<Loading pending={entry === undefined} label={t.state.loading.generic} shape="rows" count={3}>
			{#if entry}
				{@const e = entry}
				<div class="meta">
					<span class="art"><SongArt song={songViewOf(e.song)} size="tile" /></span>
					<p>{s.times(mmss(e.song.durationSec), e.timesSung, lastOn(e.lastSungAt, Date.now()))}</p>
				</div>
				<h2 class="lab">{s.setting}</h2>
				<div class="ctl">
					<span class="k" id={keyId}>{sound.key}</span>
					<KeyStepper
						bare
						value={shown.keyShift}
						min={-4}
						max={4}
						onchange={(k) => void save({ keyShift: k })}
						offline={!online}
					/>
				</div>
				<div class="ctl">
					<span class="k" id={guideId}>{sound.guideShort}</span>
					<GuideSwitch
						aria-labelledby={guideId}
						value={guideName(shown.guideLevel)}
						onchange={(g) => void save({ guideLevel: GUIDE_LEVEL[g] })}
						level={shown.guideLevel}
						onlevel={(v) => void save({ guideLevel: v })}
						offline={!online}
					/>
				</div>
				{#if e.song.state !== 'cant'}
					<!-- Already yours in the line: Add waits, saying so. Offline it is dimmed, and a tap toasts (S-01 §6). -->
					<Button
						variant="primary"
						size="action"
						block
						disabled={adder.mine.has(e.song.id)}
						disabledReason={t.search.row.inLine}
						offline={!online}
						onclick={() => adder.add(e.song)}>{t.search.row.add}</Button
					>
				{/if}
			{:else if missing}
				<p class="note">{s.notSung}</p>
			{:else}
				<div class="error" role="alert">
					<p>{t.state.someDidntLoad}</p>
					<span><Button variant="secondary" size="tap" onclick={() => void load()}>{t.state.tryAgain}</Button></span>
				</div>
			{/if}
		</Loading>
	</div>
</EncPushPage>

<style>
	.page {
		display: grid;
		gap: var(--enc-space-md);
		min-width: 0;
	}
	.hd {
		flex: 1;
		min-width: 0;
	}
	h1 {
		margin: 0;
		font-size: var(--enc-font-size-phone-title);
		overflow-wrap: anywhere;
	}
	.sub,
	.meta p,
	.note,
	.error p {
		margin: 0;
		color: var(--enc-color-text-secondary);
	}
	/* The prototype's art at 4.5rem beside the line, `md` apart. */
	.meta {
		display: flex;
		align-items: center;
		gap: var(--enc-space-md);
	}
	.art {
		flex: none;
		width: 4.5rem;
	}
	.lab {
		margin: 0;
		font-size: var(--enc-font-size-phone-caps);
		font-weight: var(--enc-font-weight-regular);
		letter-spacing: var(--enc-font-tracking-caps);
		text-transform: uppercase;
		color: var(--enc-color-text-secondary);
	}
	/* `.kgrow`, as Now's: the word in a fixed column, the control beside it. */
	.ctl {
		display: grid;
		grid-template-columns: 4.5rem minmax(0, 1fr);
		align-items: center;
		gap: var(--enc-space-sm);
	}
	.k {
		font-size: var(--enc-font-size-phone-body);
		color: var(--enc-color-text-secondary);
	}
	.error {
		display: grid;
		gap: var(--enc-space-sm);
		justify-items: start;
	}
	/* The canvas (spot-you-song): the title and Your setting in the body face. */
	.canvas h1,
	.canvas .lab {
		font-family: inherit;
		font-stretch: normal;
	}
	.canvas h1 {
		font-weight: var(--enc-font-weight-semibold);
	}
	@media (width >= 64em) {
		.page {
			max-width: calc(var(--enc-size-phone) * 1.8);
		}
	}
</style>
