<!-- G-12 My playlists (D-08): all your saved lists, and New playlist. The heading, the lines (each opens G-13), New
  playlist, then a line saying whether they last (kept with your account, or tonight only) with Keep for next
  time when they don't. Loading shows S-04's rows; a failed read is one line and Try again, or the lists saved on
  this phone. Offline, New playlist dims and a tap says why (a list
  needs a server id, AR-23c). The lists are yours, never locked.
  New playlist opens G-14's sheet; Keep for next time opens G-31's `/you/account`. -->
<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { afterNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { Button } from '$lib/components/ui/button';
	import Loading from '$lib/components/enc/loading/Loading.svelte';
	import Heart from '$lib/components/enc/icons/Heart.svelte';
	import Plus from '$lib/components/enc/icons/Plus.svelte';
	import Star from '$lib/components/enc/icons/Star.svelte';
	import PlaylistLine from './PlaylistLine.svelte';
	import { playlists } from './playlists.svelte';
	import { ownerOf } from './cache';
	import { openPlaylistName } from '$lib/client/shell/history.svelte';
	import ScreenBanner from '$lib/client/shell/ScreenBanner.svelte';
	import DiscoverBack from '$lib/client/wide/DiscoverBack.svelte';
	import { here } from '$lib/client/wide/here';
	import { focusOnArrival } from '$lib/client/shell/focus';
	import { layout } from '$lib/client/layout.svelte';

	// #6047 (spot-playlists): the canvas's page is flat rows under a compact header.
	const flat = $derived(layout.canvas);
	const p = t.playlist.list;
	const bold = t.song.saveTo;
	const online = $derived(party.connection === 'online');
	const kept = $derived(!!party.me?.kept);
	const list = $derived(playlists.list);

	// Read on arrival, and again whenever this phone is someone else (or `me` arrives after the page).
	$effect(() => {
		ownerOf(party.me);
		untrack(() => void playlists.load());
	});
	afterNavigate(focusOnArrival);
	onMount(() => {
		// No push channel for your own lists (AR-42): read again when the page shows again.
		const onVisible = () => document.visibilityState === 'visible' && void playlists.load();
		document.addEventListener('visibilitychange', onVisible);
		return () => document.removeEventListener('visibilitychange', onVisible);
	});
	// And after a reconnect.
	let wasOnline = true;
	$effect(() => {
		const now = online;
		if (now && !wasOnline) void playlists.load();
		wasOnline = now;
	});

	// G-14's sheet, on this page's own URL.
	const newPlaylist = () => openPlaylistName();
</script>

<main data-screen="G-12" class="g12" class:flat={flat}>
	<div class="top" data-region="page-header">
		<DiscoverBack />
		<h1 tabindex="-1">{t.nav.playlists}</h1>
	</div>
	<ScreenBanner />

	<Loading pending={list === null && !playlists.failed} label={t.state.loading.generic} shape="rows" count={3}>
		<div data-region="playlists">
			{#if list === null}
				<div class="error" role="alert">
					<p>{p.loadFailed}</p>
					<span
						><Button variant="secondary" size="tap" onclick={() => void playlists.load()}>{t.state.tryAgain}</Button
						></span
					>
				</div>
			{:else if list.length === 0}
				{@const [lead, end] = p.emptyBody.split(bold)}
				<div class="empty">
					<span class="icon" aria-hidden="true"><Heart /></span>
					<h2>{p.emptyTitle}</h2>
					<p>{lead}<span class="unit"><b>{bold}</b>{end}</span></p>
					<Button variant="primary" size="action" offline={!online} onclick={newPlaylist}
						><Plus aria-hidden="true" />{p.new}</Button
					>
				</div>
			{:else}
				<!-- ENC-NGYOU-002 (playlists): "+ New playlist ›" heads the list, then the lists. -->
				<Button variant="quiet" size="action" block offline={!online} onclick={newPlaylist} class="new"
					><Plus aria-hidden="true" /><span class="grow">{p.new}</span><span class="go" aria-hidden="true">›</span
					></Button
				>
				<ul class="rows">
					{#each list as pl (pl.id)}
						<li>
							<PlaylistLine playlist={pl} flat={flat} href={resolve('/(client)/playlists/[id]', { id: pl.id })} />
						</li>
					{/each}
				</ul>
			{/if}
		</div>
		{#if list !== null}
			<div class="foot" data-region="footnote">
				<p>{!online ? here(t.line.offlineMine) : kept ? p.kept : p.tonight}</p>
				{#if online && !kept}
					<Button variant="quiet" size="action" block href={resolve('/you/account')}
						><Star aria-hidden="true" />{p.keepCta}</Button
					>
				{/if}
			</div>
		{/if}
	</Loading>
</main>

<style>
	.g12 {
		display: flex;
		flex-direction: column;
		gap: var(--enc-space-lg);
		padding: var(--enc-space-xs) var(--enc-space-base) var(--enc-space-xl);
		min-width: 0;
	}
	.top {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-tap);
	}
	h1 {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-stretch: condensed;
		font-size: var(--enc-font-size-phone-page);
		line-height: var(--enc-font-line-height-tight);
		outline: none;
	}
	[data-region='playlists'] {
		display: grid;
		gap: var(--enc-space-lg);
	}
	.rows {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--enc-space-2xs);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	/* A row, not a centred button: the label from the start, the › at the end. */
	[data-region='playlists'] :global(.new > span) {
		width: 100%;
		justify-items: stretch;
	}
	[data-region='playlists'] :global(.new > span > span) {
		display: flex;
	}
	.grow {
		flex: 1;
		text-align: start;
	}
	.go {
		color: var(--enc-color-text-secondary);
	}
	/* The empty box (§5): the big heart in the add accent, the line, the one primary. */
	.empty {
		display: grid;
		justify-items: center;
		gap: var(--enc-space-sm);
		padding: var(--enc-space-xl) var(--enc-space-md);
		text-align: center;
	}
	.empty h2,
	.empty p {
		margin: 0;
	}
	/* An h2 under the page's h1, drawn as the h3 it was: phone.css tracks h2 tight, h3 not. */
	.empty h2 {
		letter-spacing: normal;
	}
	.empty p,
	.foot p,
	.error p {
		color: var(--enc-color-text-secondary);
	}
	.empty .unit {
		display: inline-block;
		max-width: 100%;
	}
	.icon {
		display: grid;
		color: var(--enc-color-accent-add);
	}
	.icon :global(svg) {
		width: var(--enc-size-avatar-lg);
		height: var(--enc-size-avatar-lg);
	}
	/* The prototype's line and button are the page's own blocks, so the page's gap sits between them. */
	.foot {
		display: grid;
		gap: var(--enc-space-lg);
	}
	.foot p {
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
	}
	.error p {
		margin: 0 0 var(--enc-space-2xs);
	}
	/* 320: the heading steps down (§3). */
	@media (width <= 22.5em) {
		h1 {
			font-size: var(--enc-font-size-phone-title);
		}
	}
	/* A tablet centres the page two phones wide, and the lists go two-up (app.css `.scr>.bd` and `.rows` over 37.5em). */
	@media (width >= 37.5em) {
		.g12 {
			padding-inline: max(var(--enc-space-xl), (100% - var(--enc-size-phone) * 2) / 2);
		}
		.rows {
			grid-template-columns: repeat(auto-fill, minmax(min(100%, var(--enc-size-phone) * 0.9), 1fr));
			gap: var(--enc-space-2xs) var(--enc-space-md);
		}
	}
	/* Wide (R2-07, R2-08): the title a step up, the page in the content column from its left edge. */
	@media (width >= 64em) {
		.g12 {
			--lead: max(var(--enc-space-xl), (100% - var(--enc-size-content)) / 2);
			padding-left: var(--lead);
			padding-right: max(var(--enc-space-xl), 100% - var(--lead) - var(--enc-size-content));
		}
		h1 {
			font-size: var(--enc-font-size-phone-display);
		}
	}
	/* The canvas (#6047, spot-playlists): the title in the body face beside Back, then one column of ruled rows, New
	   playlist the first of them. */
	.g12.flat {
		gap: var(--enc-space-md);
	}
	.flat h1 {
		font-family: inherit;
		font-weight: var(--enc-font-weight-semibold);
		font-stretch: normal;
		font-size: var(--enc-font-size-phone-title);
	}
	.flat [data-region='playlists'] {
		gap: 0;
	}
	.flat .go {
		font-size: var(--enc-font-size-phone-title);
	}
	.flat .rows {
		grid-template-columns: minmax(0, 1fr);
		gap: 0;
	}
	.flat [data-region='playlists'] :global(.new) {
		min-height: var(--enc-size-row);
		padding-inline: 0;
		border: 0;
		border-radius: 0;
		border-bottom: 1px solid var(--enc-color-border-subtle);
		background: none;
		font-family: inherit;
		font-weight: var(--enc-font-weight-regular);
		font-stretch: normal;
	}
</style>
