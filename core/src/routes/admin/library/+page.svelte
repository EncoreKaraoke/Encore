<!-- A-11 Library (#2089): every song on the box, 50 a page from D-46's admin list, found by title or artist on the
  server and filtered by chip; `?q=` and `?show=` live in the URL (replaceState). Each row opens A-12 (its words) or
  A-24 (Log); rename, keep and delete live on A-12. Lyrics reports is the sibling route.
  shortcut: no Same song? (it had no place in A-11's spec); its routes stay for when a screen gives it one. -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { goto, replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { LibraryPage, LibraryRow, SongAdminState } from '$lib/contract/admin-http';
	import { t } from '$lib/copy/en-admin';
	import { SEP } from '$lib/copy/sep';
	import { mmss } from '$lib/copy/format';
	import { adminRequest } from '$lib/admin/api';
	import { adminStore as s } from '$lib/admin/store.svelte';
	import { LIBRARY_CHANGED, STATE_TAG } from '$lib/admin/library';
	import AdminPage from '$lib/admin/parts/AdminPage.svelte';
	import FilterChips from '$lib/components/enc/chips/FilterChips.svelte';
	import LibraryViews from '$lib/admin/parts/LibraryViews.svelte';
	import Search from '$lib/components/enc/icons/Search.svelte';
	import { Input } from '$lib/components/ui/input';
	import SongArt from '$lib/components/enc/song-card/SongArt.svelte';
	import Tag from '$lib/components/enc/tag/Tag.svelte';
	import SkeletonRows from '$lib/components/enc/loading/SkeletonRows.svelte';
	import { toast } from '$lib/components/enc/toast/toast';
	import { Button } from '$lib/components/ui/button';
	import { Spinner } from '$lib/components/ui/spinner';

	const c = t.admin.library;
	const f = t.admin.songFix;
	const HERE = '/admin/library';
	type Show = 'all' | 'problem' | 'making' | 'kept';
	const SHOWS: Show[] = ['all', 'problem', 'making', 'kept'];
	// The href is expiredSignInHref's, built from this same-origin page.
	// eslint-disable-next-line svelte/no-navigation-without-resolve
	const lost = (href: string) => void goto(href, { replaceState: true });
	const call = <T,>(path: string, init: RequestInit = {}) =>
		adminRequest<T>(path, { headers: { 'content-type': 'application/json' }, ...init }, lost, HERE);

	let q = $state(page.url.searchParams.get('q') ?? '');
	let show = $state<Show>(SHOWS.find((x) => x === page.url.searchParams.get('show')) ?? 'all');
	let rows = $state.raw<LibraryRow[] | null>(null);
	let all = $state(0);
	let next = $state<string | undefined>(undefined);
	let failed = $state(false);
	// The read that failed was Show more's, so its Try again asks for that page, not page one (DL-BLD-305).
	let failedMore = $state(false);
	let searching = $state(false);
	let slow = $state(false);

	/** One read at a time: a newer ask makes an older answer moot. `keep` reads again as many rows as Load more has
	 *  shown, a page at a time, and swaps them in at once, so a refresh doesn't drop the admin back to page one (#4946).
	 *  A failed refresh or Show more keeps the rows; a failed new search or filter drops them, as they answer the old
	 *  one (DL-BLD-305). */
	let asked = 0;
	async function load(more = false, keep = false): Promise<void> {
		const mine = ++asked;
		const want = keep ? (rows?.length ?? 0) : 0;
		const read = (cursor?: string) => call<LibraryPage>(`/api/admin/library${query({ q: q.trim(), show, cursor })}`);
		searching = true;
		const timer = setTimeout(() => (slow = true), 300);
		let res = await read(more ? next : undefined);
		let items = res.ok ? res.data.items : [];
		while (res.ok && res.data.next && items.length < want && mine === asked) {
			res = await read(res.data.next);
			if (res.ok) items = [...items, ...res.data.items];
		}
		clearTimeout(timer);
		if (mine !== asked) return;
		searching = slow = false;
		failed = !res.ok;
		failedMore = !res.ok && more;
		if (!res.ok) return void (!more && !keep && (rows = null));
		rows = more ? [...(rows ?? []), ...items] : items;
		all = res.data.all;
		next = res.data.next;
	}

	/** `?a=…&b=…` of the set values, or nothing. */
	const query = (o: Record<string, string | undefined>) => {
		const set = Object.entries(o).filter(([, v]) => v);
		return set.length ? `?${set.map(([k, v]) => `${k}=${encodeURIComponent(v!)}`).join('&')}` : '';
	};
	/** The filters go in the URL without a history entry, so a reload or a sign-in keeps them (§11). */
	function remember(): void {
		const to = `${resolve('/admin/library')}${query({ q: q.trim(), show: show === 'all' ? undefined : show })}`;
		// `to` is resolve()'s path plus the query.
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		replaceState(to, page.state);
	}
	let typing: ReturnType<typeof setTimeout> | undefined;
	function find(text: string): void {
		q = text;
		clearTimeout(typing);
		typing = setTimeout(() => (remember(), void load()), 150);
	}
	function filter(v: string): void {
		show = SHOWS.find((x) => x === v) ?? 'all';
		remember();
		void load();
	}

	onMount(() => {
		void load();
		// §11, ADM-SH-19: a song deleted on A-12 is gone on return, and one put back by its Undo is back; every page
		// shown is read again when the tab shows again.
		const again = () => void load(false, true);
		const seen = () => document.visibilityState === 'visible' && again();
		document.addEventListener('visibilitychange', seen);
		window.addEventListener(LIBRARY_CHANGED, again);
		return () => {
			document.removeEventListener('visibilitychange', seen);
			window.removeEventListener(LIBRARY_CHANGED, again);
			clearTimeout(typing);
		};
	});

	// §7: the list is HTTP, `admin.queue` flips its Being made rows. A song joining or leaving the queue reads the list
	// again, so its row and the Being made filter follow (#4895). Better stems on a ready song is not being made (#6071).
	const making = $derived(
		[
			...new Set(
				[...s.queue.running, ...s.queue.waiting].filter((j) => j.kind !== 'stems-upgrade').map((j) => j.mediaId)
			)
		]
			.sort()
			.join('\n')
	);
	let seen: string | undefined;
	// A batch queued at once is one read, not one per song (#4923 review).
	let settling: ReturnType<typeof setTimeout> | undefined;
	$effect(() => {
		const now = making;
		// The first snapshot is where the queue starts, not a change to it.
		if (!s.ready) return;
		const before = seen;
		seen = now;
		if (before === undefined || before === now) return;
		clearTimeout(settling);
		settling = setTimeout(() => void load(false, true), 500);
	});
	onMount(() => () => clearTimeout(settling));

	let looking = $state(false);
	async function rescan(): Promise<void> {
		looking = true;
		const res = await call<{ found: number; skipped: string[] }>('/api/admin/library/rescan', { method: 'POST' });
		looking = false;
		if (!res.ok) return void toast.fail(c.failed, { durationMs: 4000 });
		toast.info(res.data.found ? c.rescanFound(res.data.found) : c.rescanNone, { durationMs: 4000 });
		// A file the scan couldn't read is named, not left to the core log (#5200).
		if (res.data.skipped.length) toast.fail(c.rescanSkipped(res.data.skipped), { durationMs: 8000 });
		if (res.data.found) void load();
	}

	const tagOf = (state: SongAdminState) => ({ variant: STATE_TAG[state], label: f.state[state] });
	const off = $derived(s.offReason ?? undefined);
</script>

<AdminPage title={c.title} sub={rows ? c.sub(all) : undefined} songsSwitch="library">
	{#snippet headExtra()}
		<a class="bans" href={resolve('/admin/banned-songs')}>{t.admin.shell.rows.bannedSongs} ›</a>
	{/snippet}
	<LibraryViews value="songs" />
	<div class="tools">
		<div class="find">
			<Input
				id="lq"
				type="search"
				variant="enc"
				aria-label={c.find}
				value={q}
				placeholder={c.placeholder}
				oninput={(e) => find(e.currentTarget.value)}
			/>
			{#if slow}<Spinner class="spin" aria-hidden="true" />{/if}
		</div>
		<Button
			variant="secondary"
			size="mini"
			loading={looking}
			loadingLabel={c.rescanning}
			disabled={Boolean(off)}
			disabledReason={off}
			onclick={rescan}><Search aria-hidden="true" />{c.rescan}</Button
		>
	</div>
	<FilterChips
		label={c.filterLabel}
		value={show}
		options={SHOWS.map((v) => ({ value: v, label: c.filter[v] }))}
		onchange={filter}
	/>
	{#if failed && !rows}
		<p role="alert">
			{c.loadError}{SEP}<Button variant="quiet" size="mini" onclick={() => void load()}>{c.retry}</Button>
		</p>
	{:else if !rows}
		<SkeletonRows count={6} />
	{:else if !rows.length}
		<p class="empty">{q.trim() ? c.noMatch(q.trim()) : show !== 'all' ? c.noneFilter : c.empty}</p>
	{:else}
		{#if failed && !failedMore}<p role="alert">
				{c.loadError}{SEP}<Button variant="quiet" size="mini" onclick={() => void load(false, true)}>{c.retry}</Button>
			</p>{/if}
		<ul class="list" class:dim={searching} data-region="library">
			{#each rows as r (r.song.id)}
				<!-- What made it is on the song's own page (A-12's sub, and its Log); chips only for exceptions, so a
				  ready song has no state chip. The row's words open A-12. -->
				<li data-song={r.song.id}>
					<SongArt song={r.song} size="row" />
					<a class="tx" href={resolve('/admin/library/[mediaId]', { mediaId: r.song.id })}>
						<b>{r.song.title}</b>
						<small>{c.meta(r.song.artist, mmss(r.song.durationSec), r.sizeMb)}</small>
						<span class="chips">
							{#if r.state !== 'ready'}<Tag {...tagOf(r.state)} />{/if}
							{#if r.noLyrics}<Tag variant="warn" label={c.noLyrics} />{/if}
							{#if r.kept}<Tag variant="info" label={c.kept} />{/if}
							{#if r.openReports}<Tag variant="warn" label={c.reports(r.openReports)} />{/if}
						</span>
					</a>
					<span class="end">
						<Button variant="quiet" size="mini" href={resolve('/admin/metrics/[mediaId]', { mediaId: r.song.id })}
							>{c.log}</Button
						>
					</span>
				</li>
			{/each}
		</ul>
		{#if failedMore}<p role="alert">
				{c.loadError}{SEP}<Button variant="quiet" size="mini" onclick={() => void load(true)}>{c.retry}</Button>
			</p>
		{:else if next}<Button variant="quiet" size="tap" onclick={() => void load(true)}>{c.more}</Button>{/if}
	{/if}
</AdminPage>

<style>
	.bans {
		display: inline-flex;
		align-items: center;
		min-block-size: var(--enc-size-tap);
		margin-inline-start: auto;
		color: var(--enc-color-accent-add);
		font-weight: var(--enc-font-weight-semibold);
	}
	/* The prototype's `.filters`: the field and Look for new files side by side once both fit (§3). */
	.tools {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, calc(var(--enc-size-tile) * 1.05)), 1fr));
		align-items: end;
		gap: var(--enc-space-sm);
	}
	.tools :global(button) {
		justify-self: start;
	}
	/* The admin's buttons carry the small icon (admin.css's `.btn svg`). */
	.tools :global(button svg) {
		inline-size: var(--enc-size-icon-sm);
		block-size: var(--enc-size-icon-sm);
	}
	.find {
		position: relative;
		display: grid;
		gap: var(--enc-space-2xs);
		min-width: 0;
	}
	/* The admin's `.inp` (admin.css): a tap-high pill on the raised fill, where the phone's C5 field is taller. */
	.find :global(input.encore-field[data-variant]) {
		min-height: var(--enc-size-tap);
		background: var(--enc-color-surface-raised);
	}
	.find :global(.spin) {
		position: absolute;
		inset-inline-end: var(--enc-space-3xl);
		inset-block-end: var(--enc-space-md);
	}
	@media (prefers-reduced-motion: reduce) {
		.find :global(.spin) {
			animation: none;
		}
	}
	.list {
		display: grid;
		margin: 0;
		padding: 0;
		list-style: none;
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-base);
		overflow: hidden;
		transition: opacity var(--enc-motion-duration-dim);
	}
	.list.dim {
		opacity: var(--enc-opacity-muted);
	}
	.list li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-xs) var(--enc-space-md);
		min-height: var(--enc-size-row);
		padding: var(--enc-space-sm) var(--enc-space-base);
	}
	.list li + li {
		border-block-start: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	.tx {
		flex: 1 1 calc(var(--enc-size-tile) * 1.4);
		display: grid;
		gap: var(--enc-space-3xs);
		min-width: 0;
		color: inherit;
		text-decoration: none;
		overflow-wrap: anywhere;
	}
	.tx small {
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-2xs);
	}
	.end {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-xs);
		margin-inline-start: auto;
	}
	.empty {
		margin: 0;
		color: var(--enc-color-text-secondary);
	}
</style>
