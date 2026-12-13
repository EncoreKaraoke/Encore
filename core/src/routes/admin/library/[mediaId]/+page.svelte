<!-- A-12 Song fix (#2090): the song's state and what made it, a banner per open lyrics report, the lyrics fix (Which
  lyrics, Timing, Fix the words and one Save, LyricsFix), then Make it again and This song (rename, keep, its log,
  delete with Undo), the prototype's two columns on a laptop. -->
<script lang="ts">
	import { untrack } from 'svelte';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { songDisplay, type Media } from '$lib/contract';
	import type { LibraryDeleteAnswer, LibraryDetail, RemakeAnswer } from '$lib/contract/admin-http';
	import { auditMedia, LIBRARY_CHANGED, madeWithLine, STATE_TAG } from '$lib/admin/library';
	import { t } from '$lib/copy/en-admin';
	import { t as phone } from '$lib/copy';
	import { mmss } from '$lib/copy/format';
	import { adminRequest, expiredSignInHref } from '$lib/admin/api';
	import { LyricsSaves, type LyricsEdit } from '$lib/admin/lyrics';
	import { adminStore } from '$lib/admin/store.svelte';
	import { agoText } from '$lib/admin/parts/ago';
	import { ticking } from '$lib/admin/parts/clock.svelte';
	import AdminPage from '$lib/admin/parts/AdminPage.svelte';
	import LyricsFix from '$lib/admin/song-fix/LyricsFix.svelte';
	import Tag from '$lib/components/enc/tag/Tag.svelte';
	import Alert from '$lib/components/enc/icons/Alert.svelte';
	import Clock from '$lib/components/enc/icons/Clock.svelte';
	import Close from '$lib/components/enc/icons/Close.svelte';
	import Restart from '$lib/components/enc/icons/Restart.svelte';
	import Settings from '$lib/components/enc/icons/Settings.svelte';
	import Star from '$lib/components/enc/icons/Star.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import { toast } from '$lib/components/enc/toast/toast';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { NativeSelect } from '$lib/components/ui/native-select';
	import { Skeleton } from '$lib/components/ui/skeleton';

	const f = t.admin.songFix;
	const mediaId = $derived(page.params.mediaId ?? '');
	const here = $derived(`/admin/library/${mediaId}`);
	const api = $derived(`/api/admin/library/${encodeURIComponent(mediaId)}`);
	// The href is expiredSignInHref's, built from this same-origin page.
	// eslint-disable-next-line svelte/no-navigation-without-resolve
	const lost = (href: string) => void goto(href, { replaceState: true });
	const call = <T,>(path: string, init: RequestInit = {}) =>
		adminRequest<T>(path, { headers: { 'content-type': 'application/json' }, ...init }, lost, here);

	/** The admin's view of the song (D-46): its state, size, Keep, what made it, reports and remake options. */
	let detail = $state.raw<LibraryDetail | null>(null);
	/** Every line, once Fix the words' Show all asked for more than the server's first ones. */
	let allLines = $state(false);
	/** Why the detail isn't there (#4895): `gone` is its 404 (deleted, in its Undo window, hidden), S-03 like an unknown
	 *  song; `failed` is anything else, said with Try again. A failed re-read keeps the detail already shown. */
	let detailMiss = $state<'gone' | 'failed' | null>(null);
	// Only the latest read lands: a re-read after a save that answers after Show all's must not cut the lines back (#5030).
	let detailSeq = 0;
	async function loadDetail(id: string): Promise<void> {
		const mine = ++detailSeq;
		const res = await call<LibraryDetail>(
			`/api/admin/library/${encodeURIComponent(id)}${allLines ? '?lines=all' : ''}`
		);
		if (id !== mediaId || mine !== detailSeq) return;
		if (res.ok) return void ((detail = res.data), (detailMiss = null));
		if (res.code === 'not_found') detail = null;
		detailMiss = res.code === 'not_found' ? 'gone' : 'failed';
	}

	let media = $state<Media | null | undefined>(undefined);
	let failed = $state(false);
	/** Why the last save was refused, from `LyricsSaves`' `onRefusal`, said under the Save row. */
	let refusal = $state<string | null>(null);
	/** The refusal was §7's `409 stale`: it offers Reload. */
	let stale = $state(false);
	/** ADM-SH-21, A-12 §5 Offline: every write is off, with the reason. */
	const off = $derived(adminStore.offReason);
	/** Its draft is dropped, not asked about, when the song is deleted. */
	let fix = $state<LyricsFix>();
	// A re-time the save started holds the controls until its job leaves the admin queue (the admin channel).
	const working = $derived(
		[...adminStore.queue.running, ...adminStore.queue.waiting].some((j) => j.mediaId === mediaId)
	);

	// A save with the session gone leaves for A-04; LyricsFix has the draft stashed under `here` (ADM-SH-13).
	const lyrics = new LyricsSaves(
		(message, reason) => ((refusal = message), (stale = reason === 'stale')),
		() => lost(expiredSignInHref(here))
	);

	// #4947: only the song re-runs this; the reads' own state (Show all's `allLines`) would undo what it asked for.
	$effect(() => {
		const id = mediaId;
		untrack(() => {
			detail = null;
			detailMiss = null;
			allLines = false;
			void load(id);
			void loadDetail(id);
		});
	});

	/** `quiet` is the re-read after our own write: it keeps the page up. */
	async function load(id: string, quiet = false): Promise<void> {
		if (!quiet) {
			media = undefined;
			failed = false;
		}
		const got = await auditMedia(id);
		if (id !== mediaId) return;
		if (got !== 'failed') media = got;
		else if (!quiet) failed = true;
	}

	/** A landed save re-reads the song: a lyrics save closes its open reports (D-29), so their banners go too. */
	const reread = () => Promise.all([load(mediaId, true), loadDetail(mediaId)]);
	async function saveLyrics(edit: LyricsEdit): Promise<boolean> {
		refusal = null;
		stale = false;
		const id = mediaId;
		const ok = await lyrics.save(id, edit);
		if (!ok) return false;
		await reread();
		// What is left of the server's window once the re-read is in.
		const undoMs = lyrics.undoMs(id);
		if (!undoMs) toast.info(f.saved, { durationMs: 3000 });
		else
			toast.action(f.saved, {
				durationMs: undoMs,
				label: t.admin.library.undo,
				onaction: async () => {
					if (!(await lyrics.undo(id))) toast.fail(t.admin.common.undoFailed, { durationMs: 4000 });
					else if (id === mediaId) await reread();
				}
			});
		return true;
	}

	const display = $derived(songDisplay(media ?? undefined));
	let renamedTo = $state<string | null>(null);
	$effect(() => {
		void mediaId;
		renamedTo = null;
	});
	/** §5 Not found: no such song, or one the admin routes don't have (its 404). */
	const missing = $derived(media === null || detailMiss === 'gone');
	// Not found is "Song fix" whichever way: a song in its delete Undo window still has an audit row (#5074).
	const title = $derived(missing ? f.title : (renamedTo ?? (display.title || media?.title || '')));

	const madeWith = $derived(detail ? madeWithLine(detail) : '');
	const sub = $derived(
		detail ? f.sub(display.artist ?? detail.song.artist, mmss(detail.song.durationSec), madeWith) : undefined
	);
	const REPORT_KIND = {
		timing: phone.song.report.reason.timing,
		words: phone.song.report.reason.words,
		'wrong-song': phone.song.report.reason.version,
		other: phone.song.report.reason.other
	};
	const clock = ticking();
	const now = $derived(clock.now);

	// Make it again (D-15 B9): the remake options are the online workers', so none but the profile means no worker.
	let using = $state('default');
	const noWorker = $derived(!!detail && !detail.remakeOptions.some((o) => o.id !== 'default'));
	async function remake(what: 'sound' | 'lyrics'): Promise<void> {
		const pick = using === 'default' || using === 'best' ? using : { workerId: using };
		const res = await call<RemakeAnswer>(`${api}/remake`, {
			method: 'POST',
			body: JSON.stringify({ what, using: pick })
		});
		if (!res.ok) return void toast.fail(f.failed, { durationMs: 4000 });
		toast.info(res.data.held ? f.remake.queuedHeld : f.remake.queued, { durationMs: 4000 });
	}

	let renaming = $state(false);
	let draft = $state('');
	const draftOk = $derived(draft.trim().length > 0 && draft.trim().length <= 120);
	/** Save waits on its answer, and a second tap meanwhile sends nothing (#4868). */
	let renameBusy = $state(false);
	async function rename(to: string, undoable = true): Promise<void> {
		if (undoable) renameBusy = true;
		const res = await call<{ title: string; was: string }>(api, {
			method: 'PATCH',
			body: JSON.stringify({ title: to })
		});
		if (undoable) renameBusy = false;
		if (!res.ok) return void toast.fail(undoable ? f.failed : t.admin.common.undoFailed, { durationMs: 4000 });
		renamedTo = res.data.title;
		renaming = false;
		if (undoable)
			toast.action(f.renamed, {
				durationMs: UNDO_MS,
				label: t.admin.library.undo,
				onaction: () => void rename(res.data.was, false)
			});
	}

	async function keep(kept: boolean): Promise<void> {
		const res = await call<{ kept: boolean }>(`${api}/keep`, { method: 'PUT', body: JSON.stringify({ kept }) });
		if (!res.ok) throw new Error(f.failed);
		if (detail) detail = { ...detail, kept: res.data.kept };
		toast.info(res.data.kept ? f.kept : f.notKept, { durationMs: 3000 });
	}

	async function remove(): Promise<void> {
		const gone = title;
		const id = mediaId;
		const res = await call<LibraryDeleteAnswer>(api, { method: 'DELETE' });
		if (!res.ok) {
			// A kept song, or one in tonight's line, is refused with its reason (#4994): say it, not Try again.
			const why = res.code === 'stale' && 'detail' in res ? res.detail?.reason : undefined;
			const line = why === 'kept' ? f.del.kept : why === 'queued' ? f.del.queued : f.failed;
			return void toast.fail(line, { durationMs: 4000 });
		}
		const { undo, undoMs } = res.data;
		fix?.forget();
		await goto(resolve('/admin/library'), { replaceState: true });
		toast.action(f.del.done(gone), {
			durationMs: undoMs,
			label: t.admin.library.undo,
			onaction: () =>
				void call(`/api/admin/library/${encodeURIComponent(id)}/restore`, {
					method: 'POST',
					body: JSON.stringify({ undo })
				}).then((back) => {
					if (back.ok) window.dispatchEvent(new Event(LIBRARY_CHANGED));
					else toast.fail(t.admin.common.undoFailed, { durationMs: 4000 });
				})
		});
	}
	/** DL-BLD-301: Rename's Undo is 5 s; a lyrics save's and a delete's last the server's own window. */
	const UNDO_MS = 5000;
</script>

<AdminPage title={title} sub={missing ? f.gone : sub} back={{ href: resolve('/admin/library'), label: f.back }}>
	{#snippet headExtra()}
		{#if detail}<Tag variant={STATE_TAG[detail.state]} label={f.state[detail.state]} />{/if}
	{/snippet}
	{#if failed || (media && !detail && detailMiss === 'failed')}
		<div role="alert">
			<p>{f.loadError}</p>
			<Button variant="quiet" size="mini" onclick={() => void (failed ? load(mediaId) : loadDetail(mediaId))}
				>{f.retry}</Button
			>
		</div>
	{:else if media === undefined || (media && !detail && !detailMiss)}
		<!-- §5 Loading: six fields, Which lyrics to the words, until the song and its detail are in. -->
		<div class="loading" aria-busy="true">
			{#each [0, 1, 2, 3, 4, 5] as i (i)}<Skeleton class="h-tap w-full" />{/each}
		</div>
	{:else if media && !missing}
		{#each detail?.reports ?? [] as r (r.id)}
			<div class="banner" role="status">
				<Alert aria-hidden="true" />
				<div>
					<b>{f.report.title(r.by.name, REPORT_KIND[r.kind])}</b>
					<p>{f.report.line(r.line, r.note, agoText(r.at, now))}</p>
				</div>
			</div>
		{/each}
		<div class="cols">
			<div class="sect">
				{#if detail}
					<LyricsFix
						bind:this={fix}
						lyrics={detail.lyrics}
						route={here}
						busy={working}
						refusal={refusal}
						onreload={stale ? () => void ((refusal = null), (stale = false), loadDetail(mediaId)) : undefined}
						off={off}
						onsave={saveLyrics}
						onall={() => void ((allLines = true), loadDetail(mediaId))}
						ondiscard={() => ((refusal = null), (stale = false))}
					/>
				{/if}
			</div>
			{#if detail}
				<div class="sect">
					<SettingsGroup title={f.remake.title} level={2}>
						<div class="using">
							<label for="sf-using"><b>{f.remake.using}</b></label>
							<NativeSelect
								id="sf-using"
								value={using}
								onchange={(e: Event) => (using = (e.currentTarget as HTMLSelectElement).value)}
							>
								{#each detail.remakeOptions as o (o.id)}<option value={o.id}>{o.label}</option>{/each}
							</NativeSelect>
						</div>
						<SettingsRow
							icon={Restart}
							label={f.remake.sound}
							disabledReason={off ?? (noWorker ? f.remake.noWorker : undefined)}
							control={{ kind: 'action', onselect: () => remake('sound') }}
						/>
						<SettingsRow
							icon={Restart}
							label={f.remake.lyrics}
							disabledReason={off ?? (noWorker ? f.remake.noWorker : undefined)}
							control={{ kind: 'action', onselect: () => remake('lyrics') }}
						/>
					</SettingsGroup>
					<SettingsGroup title={f.song.title} level={2}>
						<SettingsRow
							icon={Settings}
							label={f.song.rename}
							disabledReason={off}
							control={{ kind: 'action', onselect: async () => void ((draft = title), (renaming = true)) }}
						/>
						<SettingsRow
							icon={Star}
							label={f.song.keep}
							helper={f.song.keepHelp}
							disabledReason={off}
							control={{ kind: 'toggle', checked: detail.kept, onchange: keep }}
						/>
						<SettingsRow
							icon={Clock}
							label={f.song.log}
							control={{ kind: 'navigate', href: resolve('/admin/metrics/[mediaId]', { mediaId }) }}
						/>
						<SettingsRow
							icon={Close}
							label={f.song.delete}
							disabledReason={off}
							control={{
								kind: 'destructive',
								confirm: {
									title: f.del.title(title),
									body: f.del.body,
									confirmLabel: f.del.yes,
									offline: Boolean(off),
									onconfirm: remove
								}
							}}
						/>
					</SettingsGroup>
				</div>
			{/if}
		</div>
	{/if}
</AdminPage>

<ResponsiveSheet open={renaming} title={f.renameSheet.title} onclose={() => (renaming = false)}>
	<form
		class="rename"
		onsubmit={(e) => {
			e.preventDefault();
			if (draftOk && !off && !renameBusy) void rename(draft.trim());
		}}
	>
		<label for="sf-title">{f.renameSheet.label}</label>
		<Input id="sf-title" bind:value={draft} maxlength={120} required />
		<Button type="submit" loading={renameBusy} disabled={!draftOk || Boolean(off)} disabledReason={off}
			>{f.renameSheet.save}</Button
		>
	</form>
</ResponsiveSheet>

<style>
	.loading {
		display: grid;
		gap: var(--enc-space-md);
	}
	/* The prototype's `.banner.warn`, as A-08's: the icon, then the title over its line; too narrow for both (320 at
	   130 %), the text wraps under the icon, full width. */
	.banner {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		gap: var(--enc-space-sm);
		padding: var(--enc-space-sm) var(--enc-space-md);
		border: var(--enc-border-line) solid var(--enc-color-status-warn-fg);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-status-warn-plate);
	}
	.banner > :global(svg) {
		flex: none;
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		margin-top: var(--enc-space-3xs);
		color: var(--enc-color-status-warn-fg);
	}
	.banner > div {
		display: grid;
		flex: 1 1 calc(var(--enc-size-tile) * 1.3);
		gap: var(--enc-space-3xs);
		min-width: 0;
	}
	.banner p {
		margin: 0;
	}
	/* The prototype's `.grid2` of two `.sect` columns, as A-08's: side by side once each fits a wide phone. */
	.cols {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, calc(var(--enc-size-phone) * 1.05)), 1fr));
		align-items: start;
		gap: var(--enc-space-xl);
	}
	.sect {
		display: grid;
		gap: var(--enc-space-sm);
		min-width: 0;
	}
	/* "Using" stacks its label over a native select at every size (PHONE.md A-12), spaced as the prototype's
	   `.setr.stack` row. */
	.using {
		display: grid;
		gap: var(--enc-space-2xs);
		padding: var(--enc-space-xs) var(--enc-space-base);
	}
	.using label {
		display: grid;
	}
	/* The admin's `.sel` (admin.css): the `.inp` pill on the raised fill. */
	.using :global(select.encore-field) {
		min-height: var(--enc-size-tap);
		padding-inline: var(--enc-space-base);
		border-radius: var(--enc-radius-pill);
		border: var(--enc-border-line) solid var(--enc-color-border-strong);
		background: var(--enc-color-surface-raised);
		color: var(--enc-color-text-primary);
	}
	.rename {
		display: grid;
		gap: var(--enc-space-xs);
	}
</style>
