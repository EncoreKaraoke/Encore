<!-- A-11 Lyrics reports (D-29): the guests' open "Report a lyrics problem"s, newest first. Fix the lyrics opens A-12;
  Not a problem closes one with a 10 s Undo (D-46). The count on the view chip is the admin channel's. -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import type { LibraryPage, LyricsReportRow } from '$lib/contract/admin-http';
	import type { PersonView } from '$lib/party/types';
	import { t } from '$lib/copy/en-admin';
	import { t as phone } from '$lib/copy';
	import { adminRequest } from '$lib/admin/api';
	import { adminStore as s } from '$lib/admin/store.svelte';
	import { agoText } from '$lib/admin/parts/ago';
	import AdminPage from '$lib/admin/parts/AdminPage.svelte';
	import LibraryViews from '$lib/admin/parts/LibraryViews.svelte';
	import SongArt from '$lib/components/enc/song-card/SongArt.svelte';
	import SingerChip from '$lib/components/enc/singer/SingerChip.svelte';
	import Tag from '$lib/components/enc/tag/Tag.svelte';
	import SkeletonRows from '$lib/components/enc/loading/SkeletonRows.svelte';
	import { toast } from '$lib/components/enc/toast/toast';
	import { Button } from '$lib/components/ui/button';

	const c = t.admin.library;
	const HERE = '/admin/library/reports';
	// The href is expiredSignInHref's, built from this same-origin page.
	// eslint-disable-next-line svelte/no-navigation-without-resolve
	const lost = (href: string) => void goto(href, { replaceState: true });
	const call = <T,>(path: string, init: RequestInit = {}) =>
		adminRequest<T>(path, { headers: { 'content-type': 'application/json' }, ...init }, lost, HERE);
	const at = (id: string, what: 'close' | 'reopen') => `/api/admin/library/reports/${encodeURIComponent(id)}/${what}`;
	/** The guest's own words for what they reported (the phone's report sheet). */
	const KIND = {
		timing: phone.song.report.reason.timing,
		words: phone.song.report.reason.words,
		'wrong-song': phone.song.report.reason.version,
		other: phone.song.report.reason.other
	};

	let items = $state.raw<LyricsReportRow[] | null>(null);
	let failed = $state(false);
	let now = $state(Date.now());
	/** The Library's sub, which both views share. shortcut: a library page read for its total; a count in the admin
	 *  snapshot if this read ever shows. */
	let songs = $state<number | null>(null);
	async function load(): Promise<void> {
		void call<LibraryPage>('/api/admin/library').then((r) => r.ok && (songs = r.data.total));
		const res = await call<{ items: LyricsReportRow[] }>('/api/admin/library/reports');
		failed = !res.ok;
		if (!res.ok) return;
		now = Date.now();
		items = res.data.items;
	}
	onMount(() => {
		void load();
		const focus = () => void load();
		window.addEventListener('focus', focus);
		return () => window.removeEventListener('focus', focus);
	});

	const personOf = (r: LyricsReportRow): PersonView => ({
		id: r.by.personId ?? r.by.singerId,
		name: r.by.name,
		firstName: r.by.name,
		slot: r.by.slot ?? 1,
		here: false,
		away: false,
		isHost: false,
		joinedAt: r.at,
		sungTonight: 0
	});

	async function dismiss(r: LyricsReportRow): Promise<void> {
		const res = await call(at(r.id, 'close'), { method: 'POST', body: JSON.stringify({ reason: 'not-a-problem' }) });
		if (!res.ok) return void toast.fail(c.failed, { durationMs: 4000 });
		items = (items ?? []).filter((x) => x.id !== r.id);
		toast.action(c.report.closed, {
			durationMs: 5000,
			label: c.undo,
			onaction: () =>
				void call(at(r.id, 'reopen'), { method: 'POST' }).then((back) =>
					back.ok ? load() : toast.fail(c.failed, { durationMs: 4000 })
				)
		});
	}
	const off = $derived(s.offReason ?? undefined);
</script>

<AdminPage title={c.title} sub={songs === null ? undefined : c.sub(songs)} songsSwitch="library">
	{#snippet headExtra()}
		<a class="bans" href={resolve('/admin/banned-songs')}>{t.admin.shell.rows.bannedSongs} ›</a>
	{/snippet}
	<LibraryViews value="reports" />
	<p class="note">{c.reportsNote[0]}<b>{c.reportsNote[1]}</b>{c.reportsNote[2]}</p>
	{#if failed && !items}
		<p role="alert">
			{c.loadError} · <Button variant="quiet" size="mini" onclick={() => void load()}>{c.retry}</Button>
		</p>
	{:else if !items}
		<SkeletonRows count={3} />
	{:else if !items.length}
		<p class="none"><Tag variant="ok" label={c.reportsNone} /></p>
	{:else}
		<ul class="list" data-region="reports">
			{#each items as r (r.id)}
				<li data-report={r.id}>
					<SongArt song={{ id: r.mediaId, signColour: 'pink' }} size="row" />
					<span class="tx">
						<b>{c.report.title(r.title, KIND[r.kind])}</b>
						{#if r.line}<small>{c.report.line(r.line)}</small>{/if}
						{#if r.note}<small>{r.note}</small>{/if}
						<span class="who"><SingerChip person={personOf(r)} size="md" /><small>{agoText(r.at, now)}</small></span>
					</span>
					<span class="end">
						<Button variant="primary" size="mini" href={resolve('/admin/library/[mediaId]', { mediaId: r.mediaId })}
							>{c.report.fix}</Button
						>
						<Button
							variant="quiet"
							size="mini"
							disabled={Boolean(off)}
							disabledReason={off}
							onclick={() => void dismiss(r)}>{c.report.dismiss}</Button
						>
					</span>
				</li>
			{/each}
		</ul>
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
	.note,
	.none {
		margin: 0;
		color: var(--enc-color-text-secondary);
	}
	/* The prototype's `.note` (admin.css): small type. */
	.note {
		font-size: var(--enc-font-size-phone-small);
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
	}
	.list li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-md);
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
		overflow-wrap: anywhere;
	}
	.tx small {
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
	}
	.who {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-xs);
	}
	.end {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-xs);
		margin-inline-start: auto;
	}
</style>
