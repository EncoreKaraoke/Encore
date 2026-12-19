<!-- A-26 Banned songs (#2282): the songs nobody can queue on this box and the lines a refused phone shows (D-49).
  Fetched, not live (ADM-SH-19): the page re-reads after each of its own writes. -->
<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { onMount } from 'svelte';
	import { t } from '$lib/copy/en-admin';
	import { t as phone } from '$lib/copy';
	import { SEP } from '$lib/copy/sep';
	import type { BannedSong, BannedSongsAdmin, SearchLibraryResult, Song } from '$lib/contract';
	import { SHAME_PHRASE_MAX, banKey } from '$lib/contract';
	import { adminRequest } from '$lib/admin/api';
	import { adminStore as s } from '$lib/admin/store.svelte';
	import { banEnd, markBanned, withLine } from '$lib/admin/banned';
	import AdminPage from '$lib/admin/parts/AdminPage.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import EmptyCard from '$lib/components/enc/empty/EmptyCard.svelte';
	import SearchField from '$lib/components/enc/search/SearchField.svelte';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import ConfirmSheet from '$lib/components/enc/sheet/Confirm.svelte';
	import SongArt from '$lib/components/enc/song-card/SongArt.svelte';
	import Tag from '$lib/components/enc/tag/Tag.svelte';
	import Lock from '$lib/components/enc/icons/Lock.svelte';
	import Minus from '$lib/components/enc/icons/Minus.svelte';
	import Plus from '$lib/components/enc/icons/Plus.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Switch } from '$lib/components/ui/switch';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { toast } from '$lib/components/enc/toast/toast';
	import { tapReason } from '$lib/components/enc/disclosure/reason';
	import { useDelayed } from '$lib/components/enc/loading/useDelayed.svelte';

	const b = t.admin.banned;
	// DL-BLD-301: each Undo writes the other way, with no server window, so it is the 5 s one.
	const UNDO_MS = 5_000;
	const here = '/admin/banned-songs';
	// The href is expiredSignInHref's, built from this same-origin page.
	// eslint-disable-next-line svelte/no-navigation-without-resolve
	const lost = (href: string) => void goto(href, { replaceState: true });
	const call = <T,>(path: string, init: RequestInit = {}) =>
		adminRequest<T>(path, { headers: { 'content-type': 'application/json' }, ...init }, lost, here);
	const keyPath = (key: string) => `/api/admin/banned-songs/${encodeURIComponent(key)}`;
	const off = $derived(s.offReason ?? undefined);

	let info = $state<BannedSongsAdmin | null>(null);
	// S-04, DL-BLD-312: the skeleton shows only once the read has taken 300 ms.
	const slow = useDelayed(() => !info);
	let failed = $state(false);
	async function load() {
		const res = await call<BannedSongsAdmin>('/api/admin/banned-songs');
		failed = !res.ok;
		if (res.ok) info = res.data;
	}
	onMount(() => void load());

	const saveFailed = () => toast.fail(b.failed, { durationMs: 6000 });

	/** Ban one library song, or (Undo) a title and artist; `duplicate` when it already was, null when refused. */
	async function ban(
		body: { mediaId: string } | { title: string; artist: string }
	): Promise<BannedSong | 'duplicate' | null> {
		const res = await call<{ song: BannedSong }>('/api/admin/banned-songs', {
			method: 'POST',
			body: JSON.stringify(body)
		});
		if (!res.ok) {
			// `duplicate` is done already (§7); the 200th ban says so.
			if (res.code === 'duplicate') return (await load(), 'duplicate');
			if (res.code === 'bad_request' && res.detail?.max !== undefined) toast.fail(b.full, { durationMs: 6000 });
			else saveFailed();
			return null;
		}
		await load();
		return res.data.song;
	}

	async function unban(song: BannedSong): Promise<boolean> {
		const res = await call<{ song: BannedSong }>(keyPath(song.key), { method: 'DELETE' });
		if (!res.ok) return (saveFailed(), false);
		await load();
		return true;
	}

	let addButton = $state<HTMLElement | null>(null);
	async function remove(song: BannedSong, i: number) {
		if (!(await unban(song))) return;
		// Focus to the next row's Remove, else Add a song (§6).
		const next = document.querySelectorAll<HTMLElement>('[data-remove]')[i] ?? addButton;
		next?.focus();
		toast.action(b.toast.allowed(song.title), {
			durationMs: UNDO_MS,
			label: t.admin.library.undo,
			onaction: () => void ban({ title: song.title, artist: song.artist })
		});
	}

	// Add a song: the library search (D-36), each result's end picked by its D-49 flags.
	let sheet = $state(false);
	let q = $state('');
	let hits = $state<Song[] | null>(null);
	let timer: ReturnType<typeof setTimeout> | undefined;
	let asked = 0;
	function search(text: string) {
		q = text;
		clearTimeout(timer);
		const v = text.trim();
		// Bumped for an empty field too, so a search still on its way draws nothing under it.
		const mine = ++asked;
		if (!v) return void (hits = null);
		timer = setTimeout(async () => {
			const res = await call<SearchLibraryResult>(`/api/songs/search?q=${encodeURIComponent(v)}&part=library`);
			if (mine === asked && res.ok) hits = [...res.data.ready, ...res.data.cant];
		}, 200);
	}
	async function banHit(song: Song) {
		const done = await ban({ mediaId: song.id });
		if (!done) return;
		hits = hits && markBanned(hits, done === 'duplicate' ? banKey(song.title, song.artist) : done.key);
		// Already banned: done, with nothing to undo (§7).
		if (done === 'duplicate') return;
		// Banning the built-in song, let through, turns its switch back off; Undo turns it on again.
		toast.action(b.toast.banned(song.title), {
			durationMs: UNDO_MS,
			label: t.admin.library.undo,
			onaction: () => void (done.builtin ? allowBuiltin(true) : unban(done))
		});
	}

	// #3583: the built-in song's switch. Off (the default) is banned; on lets it be searched and queued.
	let builtinBusy = $state(false);
	async function allowBuiltin(allowed: boolean) {
		builtinBusy = true;
		// The switch moves at once, and stays held until the reload lands: a refusal's reload puts it back (#5030).
		if (info) info = { ...info, builtinAllowed: allowed };
		const res = await call<{ allowed: boolean }>('/api/admin/banned-songs/builtin', {
			method: 'PUT',
			body: JSON.stringify({ allowed })
		});
		if (!res.ok) {
			if (info) info = { ...info, builtinAllowed: !allowed };
			saveFailed();
		}
		await load();
		builtinBusy = false;
	}

	// What the phone says: each change is the whole list, PUT; the reset is its own endpoint.
	let typed = $state('');
	let lineField = $state<HTMLInputElement>();
	async function putLines(lines: string[]): Promise<boolean> {
		const res = await call<{ phrases: string[] }>('/api/admin/shame-phrases', {
			method: 'PUT',
			body: JSON.stringify({ phrases: lines })
		});
		if (!res.ok) {
			if (res.code === 'bad_request')
				toast.fail(res.detail?.max !== undefined ? b.linesFull : b.lineBad, { durationMs: 6000 });
			else saveFailed();
			return false;
		}
		if (info) info = { ...info, phrases: res.data.phrases };
		return true;
	}
	const undoLines = (said: string, before: string[]) =>
		toast.action(said, { durationMs: UNDO_MS, label: t.admin.library.undo, onaction: () => void putLines(before) });
	async function addLine(e: SubmitEvent) {
		e.preventDefault();
		if (!info) return;
		const next = withLine(info.phrases, typed);
		if (!next) return;
		if (!(await putLines(next))) return;
		typed = '';
		// §6: focus goes back to the field for the next line.
		lineField?.focus();
		toast.info(b.lines.toast.added, { durationMs: 4000 });
	}
	async function removeLine(line: string) {
		if (!info) return;
		const before = info.phrases;
		if (await putLines(before.filter((l) => l !== line))) undoLines(b.lines.toast.removed, before);
	}
	let resetting = $state(false);
	async function resetLines() {
		const before = info?.phrases ?? [];
		const res = await call<{ phrases: string[] }>('/api/admin/shame-phrases/reset', { method: 'POST' });
		if (!res.ok) {
			saveFailed();
			throw new Error('refused');
		}
		if (info) info = { ...info, phrases: res.data.phrases };
		undoLines(b.lines.toast.reset, before);
	}
</script>

<AdminPage title={b.title} sub={b.sub} back={{ href: resolve('/admin/library'), label: t.admin.library.title }}>
	{#if failed}
		<p role="alert">
			{b.loadFailed}{SEP}<Button variant="quiet" size="mini" onclick={() => void load()}>{b.retry}</Button>
		</p>
	{:else if !info}
		{#if slow.current}
			{#each [0, 1] as i (i)}<div class="skel" aria-busy="true"><Skeleton class="h-row w-full" /></div>{/each}
		{/if}
	{:else}
		<SettingsGroup title={b.group} level={2}>
			<ul class="list">
				<li data-ban="builtin">
					<SongArt song={{ id: info.builtin.key, signColour: 'orange' }} lit={!info.builtinAllowed} />
					<span class="tx">
						<b>{info.builtin.title}{SEP}{info.builtin.artist}</b>
						<small>{info.builtinAllowed ? b.builtinAllowedSub : b.builtinSub}</small>
					</span>
					<!-- A-26 §4 (#3881): the built-in row says so, with the lock, as the sheet's Built in does. -->
					<Tag icon={Lock} label={b.builtin} />
					<label class="allow">
						<span>{b.allow}</span>
						<!-- Bound through the box's value, so a refused PUT shows it again: a one-way `checked` into the
						  `$bindable` Switch kept the flip, since the reload brought back the same value. -->
						<!-- A-26 §5 (DL-BLD-312): offline, a tap on the switch toasts the reason (S-01) and moves nothing. -->
						<Switch
							bind:checked={() => info!.builtinAllowed, (on) => void (off ? tapReason(off) : allowBuiltin(on))}
							aria-label={b.allowLabel(info.builtin.title)}
							aria-disabled={Boolean(off)}
							disabled={builtinBusy}
						/>
					</label>
				</li>
				{#each info.songs as song, i (song.key)}
					<li data-ban={song.key}>
						<SongArt song={{ id: song.key, signColour: 'orange' }} />
						<span class="tx"><b>{song.title}</b><small>{song.artist}</small></span>
						<Button
							variant="quiet"
							size="tap"
							data-remove
							aria-label={b.remove(song.title, song.artist)}
							disabled={Boolean(off)}
							disabledReason={off}
							onclick={() => void remove(song, i)}><Minus />{b.removeWord}</Button
						>
					</li>
				{/each}
			</ul>
			{#if info.songs.length === 0}<div class="pad"><EmptyCard title={b.empty} /></div>{/if}
			<p class="rule">{b.rule}</p>
			<div class="pad">
				<Button
					bind:ref={addButton}
					variant="secondary"
					size="tap"
					disabled={Boolean(off)}
					disabledReason={off}
					onclick={() => ((sheet = true), search(''))}><Plus />{b.add}</Button
				>
			</div>
		</SettingsGroup>

		<SettingsGroup title={b.lines.group} level={2}>
			<p class="rule">{b.lines.helper}</p>
			<ul class="list">
				{#each info.phrases as line (line)}
					{@const last = info.phrases.length === 1}
					<li>
						<span class="tx"><span>{line}</span></span>
						<Button
							variant="quiet"
							size="tap"
							aria-label={b.lines.removeLine(line)}
							disabled={Boolean(off) || last}
							disabledReason={off ?? (last ? b.lines.lastOne : undefined)}
							onclick={() => void removeLine(line)}><Minus />{b.removeWord}</Button
						>
					</li>
				{/each}
			</ul>
			<form class="addline pad" onsubmit={addLine}>
				<label class="vh" for="newline">{b.lines.label}</label>
				<input
					id="newline"
					bind:this={lineField}
					class="inp"
					bind:value={typed}
					maxlength={SHAME_PHRASE_MAX}
					autocomplete="off"
					placeholder={b.lines.placeholder}
					disabled={Boolean(off)}
				/>
				<Button type="submit" variant="secondary" size="tap" disabled={Boolean(off)} disabledReason={off}
					><Plus />{b.lines.add}</Button
				>
			</form>
			<div class="pad">
				<button
					type="button"
					class="lnk"
					aria-disabled={Boolean(off)}
					onclick={() => (off ? tapReason(off) : (resetting = true))}>{b.lines.reset}</button
				>
			</div>
		</SettingsGroup>
	{/if}
</AdminPage>

<ResponsiveSheet bind:open={sheet} title={b.add} size="tall">
	<SearchField
		value={q}
		mode="field"
		placeholder={b.search.placeholder}
		clearLabel={phone.search.clear}
		ariaLabel={b.search.placeholder}
		oninput={search}
		onclear={() => search('')}
	/>
	{#if q.trim() && hits && hits.length === 0}
		<p class="rule">{b.search.noMatch(q.trim())}</p>
	{:else if hits}
		<ul class="list">
			{#each hits as song (song.id)}
				{@const end = banEnd(song)}
				<li>
					<SongArt song={{ id: song.id, signColour: 'orange' }} lit={false} />
					<span class="tx">
						<b>{song.title}</b><small>{song.year ? `${song.artist}${SEP}${song.year}` : song.artist}</small>
					</span>
					{#if end === 'builtin'}
						<Tag icon={Lock} label={b.builtin} />
					{:else if end === 'banned'}
						<Tag label={b.banned} />
					{:else}
						<Button
							variant="secondary"
							size="tap"
							aria-label={b.banLabel(song.title, song.artist)}
							disabled={Boolean(off)}
							disabledReason={off}
							onclick={() => void banHit(song)}>{b.ban}</Button
						>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
</ResponsiveSheet>

{#if resetting}
	<ConfirmSheet
		open
		title={b.lines.resetConfirm.title}
		body={b.lines.resetConfirm.body}
		confirmLabel={b.lines.resetConfirm.yes}
		offline={Boolean(off)}
		oncancel={() => (resetting = false)}
		onconfirm={async () => {
			resetting = false;
			await resetLines().catch(() => {});
		}}
	/>
{/if}

<style>
	.skel {
		margin-block-end: var(--enc-space-md);
	}
	.list {
		display: grid;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.list li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-xs) var(--enc-space-md);
		min-height: var(--enc-size-row);
		padding: var(--enc-space-xs) var(--enc-space-base);
		border-block-start: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	.list li:first-child {
		border-block-start: none;
	}
	.tx {
		/* The end sits at the row's right until the row is narrower than about 22em, then wraps under the text (§3). */
		flex: 1 1 10em;
		display: grid;
		gap: var(--enc-space-3xs);
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.tx small {
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
	}
	.allow {
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-xs);
		min-height: var(--enc-size-tap);
		font-size: var(--enc-font-size-phone-small);
		cursor: pointer;
	}
	.rule {
		margin: 0;
		padding: var(--enc-space-xs) var(--enc-space-base);
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
	}
	.pad {
		padding: var(--enc-space-xs) var(--enc-space-base) var(--enc-space-sm);
	}
	.addline {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-xs);
	}
	.inp {
		flex: 1 1 10em;
		min-width: 0;
		min-height: var(--enc-size-tap);
		padding-inline: var(--enc-space-sm);
		border-radius: var(--enc-radius-md);
		border: var(--enc-border-hairline) solid var(--enc-color-border-strong);
		background: var(--enc-color-surface-sunken);
		color: var(--enc-color-text-primary);
		font: inherit;
	}
	.lnk {
		min-block-size: var(--enc-size-tap);
		padding: 0;
		border: 0;
		background: none;
		color: var(--enc-color-accent-add);
		font: inherit;
		text-decoration: underline;
		cursor: pointer;
	}
	.lnk[aria-disabled='true'] {
		color: var(--enc-color-text-dim);
		cursor: default;
	}
	.vh {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
</style>
