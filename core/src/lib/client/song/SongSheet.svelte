<!-- G-10 Song sheet: everything about one song and the way to use it, in C9's sheet at the shallow `/song/[mediaId]`.
  The head (art, title, artist · year · length), the tags, then for a song the box can't make its plate and 3 ready
  alternatives; the footer's place line and one primary: Add (the sheet closes, the toast follows), See it in the
  line for your own pick, Add anyway at last call, or a disabled Can't add tonight with its reason. The song follows
  the store live (`song.upsert`). Report a lyrics problem takes the sheet's place. Loaded only when it opens (AR-08).
  In G-21's swap mode the footer says whose place it takes and the primary is Swap it in. Save to playlist opens G-15
  over it; Sing together opens G-28 in its place. A song already someone else's turn says "Jo has it · 2nd", and its
  primary is Sing with Jo (`duet.ask`, #4515), with Add mine beside Save.
  shortcut: G-25's turn swap comes with its screen. -->
<script lang="ts">
	import { t, mmss } from '$lib/copy';
	import DotLine from '$lib/components/enc/DotLine.svelte';
	import { party } from '$lib/party/store.svelte';
	import type { Song, SongDetail } from '$lib/party/phone-view';
	import { Button } from '$lib/components/ui/button';
	import { Alert, AlertDescription, AlertTitle } from '$lib/components/ui/alert';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import Loading from '$lib/components/enc/loading/Loading.svelte';
	import { useDelayed } from '$lib/components/enc/loading/useDelayed.svelte';
	import SongArt from '$lib/components/enc/song-card/SongArt.svelte';
	import SongCard from '$lib/components/enc/song-card/SongCard.svelte';
	import Tag from '$lib/components/enc/tag/Tag.svelte';
	import AlertIcon from '$lib/components/enc/icons/Alert.svelte';
	import Clock from '$lib/components/enc/icons/Clock.svelte';
	import Duet from '$lib/components/enc/icons/Duet.svelte';
	import Pause from '$lib/components/enc/icons/Pause.svelte';
	import More from '$lib/components/enc/icons/More.svelte';
	import Plus from '$lib/components/enc/icons/Plus.svelte';
	import RowMenu from '$lib/components/enc/line-row/RowMenu.svelte';
	import { songViewOf, tagsOf } from '$lib/party/song-view';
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
	import Queue from '$lib/components/enc/icons/Queue.svelte';
	import { playheadSec } from '$lib/playhead';
	import { fullLineShown, placeLine, previewOf, primaryOf } from './song';
	import { songDetail } from './detail';
	import { SAVED_CHANGED } from '$lib/client/playlists/save';
	import { askableTurn } from '$lib/client/duet/duet';
	import { lineSpotOf } from '$lib/client/turn/waiting';
	import { ops } from '$lib/client/shell/session';

	let { id, onclose }: { id: string; onclose: () => void } = $props();

	// The detail (D-36): saved-in, and for a song that can't be made its alternatives. `undefined` while on the way.
	let detail = $state<SongDetail | null | undefined>(undefined);
	$effect(() => {
		const asked = id;
		detail = undefined;
		void load(asked);
	});
	async function load(asked: string): Promise<void> {
		const res = await songDetail(asked);
		if (asked === id) detail = res.ok ? res.data : null;
	}
	// G-15's Undo tapped after Done changes which lists hold the song: "Saved" reads again (G-15 §7).
	$effect(() => {
		const again = (e: Event) => (e as CustomEvent<string>).detail === id && void load(id);
		addEventListener(SAVED_CHANGED, again);
		return () => removeEventListener(SAVED_CHANGED, again);
	});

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
	const view = $derived(song ? songViewOf(song) : null);
	// R5-19: the cant plate says it, so the sheet draws no "Can't make tonight" tag above it.
	const tags = $derived(
		song
			? tagsOf(song)
					.filter((g) => g.label !== t.song.tag.cant)
					.slice(0, 3)
			: []
	);
	const TAG_ICONS = { clock: Clock, alert: AlertIcon, pause: Pause, duet: Duet } as const;
	// R5-18: Report a lyrics problem waits in the head's ⋯ menu (C6 RowMenu), not in the body.
	let menuOpen = $state(false);
	let moreBtn = $state<HTMLButtonElement | null>(null);
	const cantTitleId = $props.id();
	function closeMenu(): void {
		menuOpen = false;
		moreBtn?.focus();
	}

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
	const lineOf = (p: typeof party) => ({ lineOrder: p.lineOrder, turns: p.turns, songs: p.songs });
	const nowAt = () => party.now && { ...party.now, positionSec: playheadSec(party.now, party.serverNow()) };
	const facts = $derived(
		song
			? {
					state: song.state,
					pick: myPick,
					busy: party.myTurns.length > 0 || singing,
					lastCall: !!party.room?.lastCall,
					left: party.lineOrder.length + (party.now ? 1 : 0),
					preview: previewOf({ ...lineOf(party), now: nowAt() })
				}
			: null
	);
	const primary = $derived(facts ? primaryOf(facts) : null);
	// G-21: while a pick is being swapped, a song you could add swaps in instead (not one you already have, nor a cant).
	const swapFor = $derived(primary === 'add' || primary === 'late' ? swapping.at : null);
	const place = $derived(facts ? placeLine(facts) : null);
	// #4515: the song is already someone else's turn in the line, so Sing with them comes first and Add mine after. Not
	// while you sing (core refuses the ask), nor in swap mode or at last call.
	const held = $derived(
		primary === 'add' && !swapFor && !singing
			? askableTurn(party.lineOrder, party.turns, id, party.me?.singerId, (s) => !!party.people.get(s)?.here, party.now)
			: null
	);
	// #6174 (the TV's Between no longer says it, #6161): a song Add would make, while the box is nearly full. Sing with
	// joins a turn already in the line, so it doesn't show there.
	const full = $derived(!!song && !held && !!primary && fullLineShown(song.state, primary, party.room?.boxWarnings));
	const holder = $derived(held ? (party.personView(held.singer.singerId)?.firstName ?? t.state.someone) : '');

	/** Sing with: asks to join their turn (`duet.ask`), and the sheet closes on it; their yes or no comes as a toast. */
	function ask(): void {
		if (!held) return;
		const name = holder;
		ops()?.run({ op: 'duet.ask', turnId: held.id }, { message: t.toast.duet.asked(name) });
		onclose();
	}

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
	wideLead
	aria-label={song ? t.song.sheetLabel(song.title, song.artist) : undefined}
	data-region="song-sheet"
	onclose={onclose}
>
	{#snippet lead()}
		{#if view}<span class="art"><SongArt song={view} size="row" /></span>{/if}
	{/snippet}
	{#snippet more()}
		{#if song && song.state !== 'cant'}
			<button
				type="button"
				class="x"
				bind:this={moreBtn}
				aria-label={t.song.more(song.title)}
				aria-haspopup="menu"
				aria-expanded={menuOpen}
				onclick={() => (menuOpen ? closeMenu() : (menuOpen = true))}><More aria-hidden="true" /></button
			>
		{/if}
	{/snippet}

	<Loading pending={detail === undefined} label={t.state.loading.generic} shape="rows" count={1}>
		{#if detail === null}
			<div class="error" role="alert">
				<p>{t.song.error}</p>
				<span><Button variant="secondary" size="tap" onclick={() => void load(id)}>{t.state.tryAgain}</Button></span>
			</div>
		{:else if song}
			<div class="stack">
				{#if menuOpen && song.state !== 'cant'}
					<div class="menu">
						<RowMenu
							label={song.title}
							items={[
								{
									label: t.song.report.open,
									icon: AlertIcon,
									onselect: () => swapSheet(`/song/${encodeURIComponent(id)}/report`, 'report', id)
								}
							]}
							onclose={closeMenu}
						/>
					</div>
				{/if}
				<!-- The tags row stays with none in it, as app.js `OV.sheet` draws it. -->
				<div class="tags">
					{#each tags as tag (tag.label)}<Tag
							label={tag.label}
							variant={tag.variant}
							icon={tag.icon ? TAG_ICONS[tag.icon as keyof typeof TAG_ICONS] : undefined}
							spoken={tag.spoken}
						/>{/each}
				</div>
				<!-- DL-OWN-20 (#5415): the plate is the disabled Can't add tonight's reason, and leads to the alternatives. -->
				{#if song.state === 'cant'}
					<Alert variant="error" data-plate="cant">
						<AlertIcon aria-hidden="true" />
						<AlertTitle id={cantTitleId}>{t.song.cant.title}</AlertTitle>
						<AlertDescription>{t.song.cant.body}</AlertDescription>
					</Alert>
					{#if detail?.alternatives?.length}
						<ul class="rows">
							{#each detail.alternatives.map(songViewOf) as alt (alt.id)}
								<li>
									<SongCard
										song={alt}
										layout="row"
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
				{/if}
			</div>
		{/if}
	</Loading>

	{#snippet footer()}
		{#if swapFor}
			<p class="when">{t.song.when.replaces(swapFor.title)}</p>
		{:else if held}
			<p class="when" data-held>
				{t.song.when.has(holder, lineSpotOf(party.lineOrder, party.turns, held.id) ?? 1)}
			</p>
		{:else if song && place}
			<p class="when">
				<DotLine text={place.text + (place.late ?? '')} last={place.late ? lateBold : undefined} />
				{#snippet lateBold()}<b>{place.late}</b>{/snippet}
			</p>
		{/if}
		{#if swapFor && view}
			<!-- G-21 swap mode: this song takes the place of the pick being swapped, and the drawer opens at The line. -->
			<Button variant="primary" size="action" block onclick={() => swapIn(view)}
				><Restart aria-hidden="true" />{t.song.swapIn}</Button
			>
		{:else if held}
			<Button variant="primary" size="action" block onclick={ask}
				><Duet aria-hidden="true" />{t.duet.invite.yes(holder)}</Button
			>
		{:else if primary === 'add'}
			<Button variant="primary" size="action" block onclick={add}><Plus aria-hidden="true" />{t.song.addLabel}</Button>
		{:else if primary === 'seeLine'}
			<Button variant="secondary" size="action" block onclick={() => sheetToDrawer('line')}
				><Queue aria-hidden="true" />{t.song.seeLine}</Button
			>
		{:else if primary === 'cant'}
			<!-- eslint-disable-next-line encore-c8/enc-button-props -- R5-21: the plate above is the reason, linked by aria-describedby -->
			<Button variant="primary" size="action" block disabled aria-describedby={cantTitleId}
				><Plus aria-hidden="true" />{t.song.cantAdd}</Button
			>
		{:else if detail === undefined}
			<!-- S-04 §3 (#4990): while the song loads, its Add waits in place. -->
			<Button variant="primary" size="action" block disabled disabledReason={t.state.loading.generic}
				><Plus aria-hidden="true" />{t.song.addLabel}</Button
			>
		{/if}
		{#if full && primary === 'add'}<p class="full" data-box-line="storage">{t.box.storage.phone}</p>{/if}
		{#if song}
			<!-- §3's twin row: G-15's Save to playlist ("Saved" once it is in one of your lists, D-36's savedIn), and G-28's
			  Sing together, which takes the sheet's place, for a song you could add. At last call with a turn already
			  yours (R4A-11), Save is the primary and Add anyway sits beside it. In swap mode (G-21) Save stays alone:
			  §5 drops Sing together, and Swap in is the one primary. -->
			<div class="twin">
				<!-- DL-BLD-80: once saved, "Saved" is a done state, so at last call nothing on the sheet is primary. -->
				<Button
					variant={!swapFor && primary === 'late' && !detail?.savedIn.length ? 'primary' : 'secondary'}
					size="mini"
					aria-label={detail?.savedIn.length ? t.song.savedAria : undefined}
					onclick={() => openSaveSheet(id)}
				>
					{#if detail?.savedIn.length}<Check aria-hidden="true" />{t.state.saved}{:else}<Heart aria-hidden="true" />{t
							.song.saveTo}{/if}
				</Button>
				{#if !swapFor && primary === 'late'}
					<Button variant="secondary" size="mini" onclick={add}><Plus aria-hidden="true" />{t.song.addAnyway}</Button>
				{:else if held}
					<!-- #4515: Add mine adds it as today, a second turn of the same song. -->
					<Button variant="secondary" size="mini" onclick={add}><Plus aria-hidden="true" />{t.song.addMine}</Button>
				{:else if !swapFor && primary === 'add'}
					<!-- `.sfoot .btn-quiet`: a quiet footer button is a full tap high, in `mini`'s small type. -->
					<Button
						variant="quiet"
						size="tap"
						class="py-[0]! text-[length:var(--enc-font-size-phone-small)] leading-(--enc-font-line-height-sign)"
						onclick={() => openDuetSheet(id)}><Duet aria-hidden="true" />{t.song.singTogether}</Button
					>
				{/if}
			</div>
			<!-- At last call Add anyway sits in the twin row, so the line goes under it there. -->
			{#if full && primary === 'late'}<p class="full" data-box-line="storage">{t.box.storage.phone}</p>{/if}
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
	/* The body's column (app.css `.sbody`): `gap-base` between its parts, each the body's width. */
	.stack {
		display: flex;
		flex-direction: column;
		gap: var(--enc-space-base);
	}
	/* The cant plate as app.css `.errplate` sets it: the title runs straight into the body, both in body leading. */
	.stack :global([data-plate='cant']) {
		row-gap: 0;
	}
	.stack :global([data-plate='cant'] > *) {
		line-height: var(--enc-font-line-height-body);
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
	/* The place line (§3, app.css `.when`): a sunken plate above the primary, in body type; its late part bold in the
	  sign face. */
	.when {
		margin: 0;
		padding: var(--enc-space-sm) var(--enc-space-md);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-surface-sunken);
		color: var(--enc-color-text-secondary);
		/* As the prototype's every `p` wraps (app.css `p`): no word left alone on its last line. */
		text-wrap: pretty;
	}
	/* G-10-AT-14: in the wide dialog the place line is plain text, no plate (app.css `.layer .when`). */
	:global([data-enc-sheet='wide']) .when {
		padding: 0;
		border: 0;
		background: transparent;
	}
	.when b {
		color: var(--enc-color-text-primary);
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-label);
	}
	/* #6174's box line: plain secondary text, no plate, icon or alarm colour. */
	.full {
		margin: 0;
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
		text-wrap: pretty;
	}
	/* The prototype's `.menu` in the body, pushed to the right edge under ⋯ (`margin-left: auto`). */
	.menu {
		display: flex;
		justify-content: flex-end;
	}
	.menu :global(.menu) {
		margin: 0;
	}
	/* §3's twin row (app.css `.twin`): side by side, one per row once their one-line labels don't fit (DL-BLD-79). */
	.twin {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-xs);
	}
	.twin > :global(*) {
		flex: 1 1 calc(var(--enc-size-tile-rail) * 1.05);
		white-space: nowrap;
	}
</style>
