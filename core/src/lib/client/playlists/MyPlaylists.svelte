<!-- G-12 My playlists (D-08): all your saved lists, and New playlist. The heading, the lines (each opens G-13), New
  playlist, then a line saying whether they last (kept with your account, or tonight only) with Keep for next
  time when they don't. Loading shows S-04's rows; a failed read is one line and Try again, or the lists saved on
  this phone. Offline, New playlist waits (a list needs a server id, AR-23c). The lists are yours, never locked.
  New playlist opens G-14's sheet. shortcut: Keep for next time goes to `/you` until G-31's
  `/you/account`; the tablet and wide layouts are phase 5. -->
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
	import { focusPageHeading } from '$lib/client/shell/focus';

	const p = t.playlist.list;
	const online = $derived(party.connection === 'online');
	const kept = $derived(!!party.me?.kept);
	const list = $derived(playlists.list);

	// Read on arrival, and again whenever this phone is someone else (or `me` arrives after the page).
	$effect(() => {
		ownerOf(party.me);
		untrack(() => void playlists.load());
	});
	// Back from a playlist puts focus on the heading, as the tabs do.
	afterNavigate((nav) => {
		if (nav.type !== 'enter' && nav.from && nav.from.url.pathname !== nav.to?.url.pathname) focusPageHeading();
	});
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

<main data-screen="G-12" class="g12">
	<div class="top" data-region="page-header">
		<h1 tabindex="-1">{p.title}</h1>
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
				<div class="empty">
					<span class="icon" aria-hidden="true"><Heart /></span>
					<h3>{p.emptyTitle}</h3>
					<p>{p.emptyBody}</p>
					<Button
						variant="primary"
						size="action"
						disabled={!online}
						disabledReason={online ? undefined : t.state.conn.wait}
						onclick={newPlaylist}><Plus aria-hidden="true" />{p.new}</Button
					>
				</div>
			{:else}
				<ul class="rows">
					{#each list as pl (pl.id)}
						<li><PlaylistLine playlist={pl} href={resolve('/(client)/playlists/[id]', { id: pl.id })} /></li>
					{/each}
				</ul>
				<Button
					variant="secondary"
					size="action"
					block
					disabled={!online}
					disabledReason={online ? undefined : t.state.conn.wait}
					onclick={newPlaylist}><Plus aria-hidden="true" />{p.new}</Button
				>
			{/if}
		</div>
		{#if list !== null}
			<div class="foot" data-region="footnote">
				<p>{!online ? p.offline : kept ? p.kept : p.tonight}</p>
				{#if online && !kept}
					<Button variant="quiet" size="action" block href={resolve('/you')}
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
	/* The empty box (§5): the big heart in the add accent, the line, the one primary. */
	.empty {
		display: grid;
		justify-items: center;
		gap: var(--enc-space-sm);
		padding: var(--enc-space-xl) var(--enc-space-md);
		text-align: center;
	}
	.empty h3,
	.empty p {
		margin: 0;
	}
	.empty p,
	.foot p,
	.error p {
		color: var(--enc-color-text-secondary);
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
	/* 320 and 130 %: the heading steps down (§3). Wide keeps its display title at 130 % too, as the prototype's R2-07
	   rule outranks its step-down there. */
	@media (width <= 22.5em) {
		h1 {
			font-size: var(--enc-font-size-phone-title);
		}
	}
	@media (width < 64em) {
		:global(html[data-text='130']) h1 {
			font-size: var(--enc-font-size-phone-title);
		}
	}
	/* A tablet centres the page two phones wide, and the lists go two-up (app.css `.scr>.bd` and `.rows` over 37.5em). */
	@media (width > 37.5em) {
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
</style>
