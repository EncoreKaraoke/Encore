<!-- ENC-NGSR-003 (search.md `song`, NG-061): the Song page, pushed in the tab you came from with the tab bar and
  mini-player still there; it takes G-10's sheet's place from Search and an artist's list. On the canvas it is a centre
  page (ENC-NGW-008, r6 `spot-song`), the Line and the band still there, its title alone. Back, the title and artist; the art
  with its length and how often it has played here; its tags; for a song the box can't make, the plate and 3 ready
  alternatives; its Range (NEW-02); the place line over one primary (Add to the line, Sing with Jo, Swap it in, See it
  in the line, Add anyway, or Can't add tonight, as the sheet's); then its rows: Save to a playlist (G-15) and Sing it
  with someone (G-28), each a page pushed over this one (AT-SR-09: Back comes here), Go to the artist, and Report a problem (G-10's report, which comes back here). -->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { t, mmss } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { songViewOf } from '$lib/party/song-view';
	import { layout } from '$lib/client/layout.svelte';
	import EncPushPage from '$lib/client/shell/push/EncPushPage.svelte';
	import { pushTo } from '$lib/client/shell/push/push';
	import { openDrawer, openReportHere } from '$lib/client/shell/history.svelte';
	import { swapIn } from '$lib/client/songs/swap.svelte';
	import { lineSpotOf } from '$lib/client/turn/waiting';
	import NowRange from '$lib/client/now/NowRange.svelte';
	import DotLine from '$lib/components/enc/DotLine.svelte';
	import Loading from '$lib/components/enc/loading/Loading.svelte';
	import SongArt from '$lib/components/enc/song-card/SongArt.svelte';
	import SongCard from '$lib/components/enc/song-card/SongCard.svelte';
	import Tag from '$lib/components/enc/tag/Tag.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Alert, AlertDescription, AlertTitle } from '$lib/components/ui/alert';
	import AlertIcon from '$lib/components/enc/icons/Alert.svelte';
	import Clock from '$lib/components/enc/icons/Clock.svelte';
	import Duet from '$lib/components/enc/icons/Duet.svelte';
	import Pause from '$lib/components/enc/icons/Pause.svelte';
	import Plus from '$lib/components/enc/icons/Plus.svelte';
	import Queue from '$lib/components/enc/icons/Queue.svelte';
	import Restart from '$lib/components/enc/icons/Restart.svelte';
	import { SongModel } from './model.svelte';

	let { id }: { id: string } = $props();

	const p = t.song.page;
	const PARENT = resolve('/search');
	const model = new SongModel(() => id);
	const song = $derived(model.song);
	const detail = $derived(model.detail);
	const primary = $derived(model.primary);
	const swapFor = $derived(model.swapFor);
	const place = $derived(model.place);
	const held = $derived(model.held);
	const saved = $derived(!!detail?.savedIn.length);
	const TAG_ICONS = { clock: Clock, alert: AlertIcon, pause: Pause, duet: Duet } as const;
	const cantTitleId = $props.id();
	const songHref = (alt: string) => resolve('/(client)/search/song/[mediaId]', { mediaId: alt });
	// ENC-NGSR-005: the confirmed artist the detail names, whose list it pushes.
	const artist = $derived(detail?.artist);
</script>

<EncPushPage title={song?.title ?? ''} parent={PARENT}>
	{#snippet header()}
		<div class="head">
			<h1 tabindex="-1">{song?.title ?? ''}</h1>
			<!-- On the canvas (r6 `spot-song`) the title stands alone; Go to the artist names them. -->
			{#if song?.artist && !layout.canvas}<p>{song.artist}</p>{/if}
		</div>
	{/snippet}
	<Loading pending={detail === undefined} label={t.state.loading.generic} shape="rows" count={2}>
		{#if detail === null}
			<div class="error" role="alert">
				<p>{t.song.error}</p>
				<span><Button variant="secondary" size="tap" onclick={() => void model.load()}>{t.state.tryAgain}</Button></span
				>
			</div>
		{:else if song && model.view}
			<div class="song" data-region="song-page">
				<span class="art"><SongArt song={model.view} size="tile" /></span>
				<div class="meta">
					<p>{p.meta(mmss(song.durationSec), song.sung)}</p>
					{#if model.tags.length}
						<div class="tags">
							{#each model.tags as tag (tag.label)}<Tag
									label={tag.label}
									variant={tag.variant}
									icon={tag.icon ? TAG_ICONS[tag.icon as keyof typeof TAG_ICONS] : undefined}
									spoken={tag.spoken}
								/>{/each}
						</div>
					{/if}
				</div>
			</div>
			{#if song.state === 'cant'}
				<Alert variant="error" data-plate="cant">
					<AlertIcon aria-hidden="true" />
					<AlertTitle id={cantTitleId}>{t.song.cant.title}</AlertTitle>
					<AlertDescription>{t.song.cant.body}</AlertDescription>
				</Alert>
				{#if detail?.alternatives?.length}
					<ul class="alts">
						{#each detail.alternatives.map(songViewOf) as alt (alt.id)}
							<li>
								<SongCard
									song={alt}
									layout="row"
									added={model.adder.added.has(alt.id)}
									mine={model.adder.mine.has(alt.id)}
									onopen={() => pushTo(songHref(alt.id))}
									onadd={() => model.adder.add(alt)}
									onmine={() => model.adder.dup()}
								/>
							</li>
						{/each}
					</ul>
				{/if}
			{/if}
			<NowRange range={song.range} keyShift={0} />
			<div class="act">
				{#if swapFor}
					<p class="when">{t.song.when.replaces(swapFor.title)}</p>
				{:else if held}
					<p class="when" data-held>
						{t.song.when.has(model.holder, lineSpotOf(party.lineOrder, party.turns, held.id) ?? 1)}
					</p>
				{:else if place}
					<p class="when">
						<DotLine text={place.text + (place.late ?? '')} last={place.late ? lateBold : undefined} />
						{#snippet lateBold()}<b>{place.late}</b>{/snippet}
					</p>
				{/if}
				{#if swapFor}
					<Button variant="primary" size="action" block onclick={() => swapIn(model.view!)}
						><Restart aria-hidden="true" />{t.song.swapIn}</Button
					>
				{:else if held}
					<Button variant="primary" size="action" block onclick={() => model.ask()}
						><Duet aria-hidden="true" />{t.duet.invite.yes(model.holder)}</Button
					>
					<Button variant="secondary" size="action" block onclick={() => model.add()}
						><Plus aria-hidden="true" />{t.song.addMine}</Button
					>
				{:else if primary === 'add'}
					<Button variant="primary" size="action" block onclick={() => model.add()}
						><Plus aria-hidden="true" />{t.search.row.add}</Button
					>
				{:else if primary === 'late'}
					<Button variant="secondary" size="action" block onclick={() => model.add()}
						><Plus aria-hidden="true" />{t.song.addAnyway}</Button
					>
				{:else if primary === 'seeLine'}
					<Button variant="secondary" size="action" block onclick={() => openDrawer('line')}
						><Queue aria-hidden="true" />{t.song.seeLine}</Button
					>
				{:else if primary === 'cant'}
					<!-- eslint-disable-next-line encore-c8/enc-button-props -- R5-21: the plate above is the reason, linked by aria-describedby -->
					<Button variant="primary" size="action" block disabled aria-describedby={cantTitleId}
						><Plus aria-hidden="true" />{t.song.cantAdd}</Button
					>
				{/if}
				{#if model.full}<p class="full" data-box-line="storage">{t.box.storage.phone}</p>{/if}
			</div>
			<div class="rows" data-region="song-page-actions">
				<button
					type="button"
					class="row go"
					aria-label={saved ? t.song.savedAria : undefined}
					onclick={() => pushTo(resolve('/(client)/search/song/[mediaId]/save', { mediaId: id }))}
					>{saved ? t.state.saved : t.turn.yours.save}</button
				>
				{#if !swapFor && primary === 'add' && !held}
					<button
						type="button"
						class="row go"
						onclick={() => pushTo(resolve('/(client)/search/song/[mediaId]/duet', { mediaId: id }))}
						>{t.duet.who.label}</button
					>
				{/if}
				{#if artist}
					<button
						type="button"
						class="row go"
						onclick={() => pushTo(resolve('/(client)/search/artist/[name]', { name: artist }))}
						>{p.artist(artist)}</button
					>
				{/if}
				{#if song.state !== 'cant'}
					<button type="button" class="row go" onclick={() => openReportHere(id)}>{p.report}</button>
				{/if}
			</div>
		{/if}
	</Loading>
</EncPushPage>

<style>
	.head {
		min-width: 0;
	}
	h1 {
		margin: 0;
		font-size: var(--enc-font-size-phone-title);
		overflow-wrap: anywhere;
	}
	.head p,
	.meta p,
	.error p {
		margin: 0;
		color: var(--enc-color-text-secondary);
	}
	/* The prototype's `.shd`: the art 4.5rem beside its length and count, `md` apart. */
	.song {
		display: flex;
		align-items: center;
		gap: var(--enc-space-md);
	}
	.art {
		flex: none;
		width: 4.5rem;
	}
	.meta {
		display: grid;
		gap: var(--enc-space-2xs);
		min-width: 0;
	}
	.tags {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-3xs);
	}
	.alts {
		display: grid;
		gap: var(--enc-space-2xs);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.act {
		display: grid;
		gap: var(--enc-space-xs);
	}
	/* The place line, as the sheet's words, under the primary as the prototype's (`order`, so it is read first); its
	  late part bold in the sign face. */
	.when {
		order: 1;
		margin: 0;
		text-align: center;
		color: var(--enc-color-text-secondary);
		text-wrap: pretty;
	}
	/* #6227: DotLine hides a line's first dot by clipping it at the line's start edge, so centred text would show it.
	  The line is centred as a block, shrunk to its text, and stays start-aligned inside. */
	.when :global(.dl) {
		inline-size: fit-content;
		max-inline-size: 100%;
		margin-inline: auto;
		text-align: start;
	}
	/* #6174's box line, as the sheet's: plain secondary text under the place line. */
	.full {
		order: 2;
		margin: 0;
		text-align: center;
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
		text-wrap: pretty;
	}
	.when b {
		color: var(--enc-color-text-primary);
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-label);
	}
	/* `.rows`: full-bleed rows split by hairlines, each with the chevron of what it opens. */
	.rows {
		display: grid;
		margin-inline: calc(-1 * var(--enc-space-base));
	}
	.row {
		appearance: none;
		display: grid;
		align-content: center;
		min-height: calc(var(--enc-size-tap) + var(--enc-space-md));
		padding: var(--enc-space-sm) calc(var(--enc-space-base) + var(--enc-size-icon-sm)) var(--enc-space-sm)
			var(--enc-space-base);
		border: 0;
		border-block-end: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		background: transparent;
		color: var(--enc-color-text-primary);
		font: inherit;
		font-size: var(--enc-font-size-phone-body);
		text-align: start;
		position: relative;
		cursor: pointer;
	}
	.row:last-child {
		border-block-end: 0;
	}
	.go::after {
		content: '';
		position: absolute;
		inset-inline-end: var(--enc-space-base);
		top: 50%;
		width: 0.5rem;
		height: 0.5rem;
		border-block-start: var(--enc-border-tube-pressed) solid var(--enc-color-text-secondary);
		border-inline-end: var(--enc-border-tube-pressed) solid var(--enc-color-text-secondary);
		transform: translateY(-50%) rotate(45deg);
	}
</style>
