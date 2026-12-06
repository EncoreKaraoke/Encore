<!-- A-12 Song fix (#2090): the song's state and what made it, a banner per open lyrics report, Which lyrics and Timing
  (the seed's, #2822, from the audit row), then Make it again and This song (rename, keep, its log, delete with Undo),
  the prototype's two columns on a laptop.
  shortcut: no Fix the words card, its Save / Discard row or the dirty-leave guard yet; A-12's next PR adds them. -->
<script lang="ts">
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { chosenCandidate, hasNewerCandidateThanOverride, songDisplay, type Media } from '$lib/contract';
	import type { LibraryDetail, RemakeAnswer, SongAdminState } from '$lib/contract/admin-http';
	import { SEPARATOR_ENGINES } from '$lib/contract/lyrics/separators';
	import { t } from '$lib/copy/en-admin';
	import { t as phone } from '$lib/copy';
	import { mmss } from '$lib/copy/format';
	import { adminRequest } from '$lib/admin/api';
	import { LyricsSaves } from '$lib/admin/lyrics';
	import { adminStore } from '$lib/admin/store.svelte';
	import { agoText } from '$lib/admin/parts/ago';
	import AdminPage from '$lib/admin/parts/AdminPage.svelte';
	import LyricsReselect from '$lib/components/LyricsReselect.svelte';
	import LyricsNudge from '$lib/components/LyricsNudge.svelte';
	import Tag, { type TagVariant } from '$lib/components/enc/tag/Tag.svelte';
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
	async function loadDetail(id: string): Promise<void> {
		const res = await call<LibraryDetail>(`/api/admin/library/${encodeURIComponent(id)}`);
		if (id === mediaId) detail = res.ok ? res.data : null;
	}

	let media = $state<Media | null | undefined>(undefined);
	let failed = $state(false);
	let undoable = $state(false);
	/** Why the song has no lyrics, when the worker said (LYRICS_NOTES). */
	let lyricsNote = $state<string | null>(null);
	/** Why the last save was refused, from `LyricsSaves`' `onRefusal`, said on the page. */
	let refusal = $state<string | null>(null);
	let saving = $state(false);
	// A re-time the save started holds the controls until its job leaves the admin queue (the admin channel).
	const working = $derived(
		[...adminStore.queue.running, ...adminStore.queue.waiting].some((j) => j.mediaId === mediaId)
	);

	const lyrics = new LyricsSaves((message) => (refusal = message));

	$effect(() => {
		detail = null;
		void load(mediaId);
		void loadDetail(mediaId);
	});

	/** `quiet` is the re-read after our own write: it keeps the page (and LyricsReselect's open state) up. */
	async function load(id: string, quiet = false): Promise<void> {
		if (!quiet) {
			media = undefined;
			failed = false;
		}
		try {
			const res = await fetch(`/api/audit/${encodeURIComponent(id)}`);
			if (res.status === 404) {
				if (id === mediaId) media = null;
				return;
			}
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			const body = await res.json();
			if (id !== mediaId) return;
			media = body.media ?? null;
			lyricsNote = typeof body.lyricsNote === 'string' ? body.lyricsNote : null;
			undoable = lyrics.canUndo(id);
		} catch {
			if (id === mediaId && !quiet) failed = true;
		}
	}

	/** One save at a time; a landed one re-reads the row. */
	async function save(run: () => Promise<boolean>): Promise<boolean> {
		refusal = null;
		saving = true;
		const ok = await run();
		// A lyrics save closes the song's open reports (D-29), so their banners go with the re-read.
		if (ok) await Promise.all([load(mediaId, true), loadDetail(mediaId)]);
		saving = false;
		return ok;
	}

	const candidates = $derived(
		(media?.lyricsCandidates ?? []).filter((c) => c.textSource !== 'manual' || c.ref === media?.lyricsRef)
	);
	const noLyricsNote = $derived(
		media?.lyricsStatus === 'ready' && !media.lyricsRef && !candidates.length
			? lyricsNote === 'asr-offline'
				? "The karaoke maker is offline and hasn't downloaded its speech model, so it couldn't listen for the words. Pasted lyrics are timed to the song."
				: lyricsNote === 'asr-babble'
					? "The karaoke maker listened but couldn't make out the words, so it showed none rather than wrong ones. Pasted lyrics are timed to the song."
					: 'None were found for this song. Pasted lyrics are timed to the song.'
			: undefined
	);
	const display = $derived(songDisplay(media ?? undefined));
	let renamedTo = $state<string | null>(null);
	$effect(() => {
		void mediaId;
		renamedTo = null;
	});
	const title = $derived(
		renamedTo ?? (display.title || media?.title || (media === null ? t.admin.common.notFound : ''))
	);

	/** A-11 §5: the state tag, the phones' state with a queued song split by why it isn't ready. */
	const STATE_TAG: Record<SongAdminState, TagVariant> = {
		ready: 'ok',
		prep: 'warn',
		cant: 'no',
		making: 'info',
		waiting: 'info',
		held: 'no'
	};
	const stemsLabel = (id: string) => SEPARATOR_ENGINES.flatMap((e) => e.models).find((m) => m.id === id)?.label ?? id;
	const madeWith = $derived.by(() => {
		if (!detail) return '';
		const m = detail.madeWith;
		if (m?.stemsModel && m.stemsWorker)
			return (
				f.madeWith.done(stemsLabel(m.stemsModel), m.stemsWorker) +
				(m.alignWorker ? f.madeWith.align(m.alignWorker) : '')
			);
		return detail.state === 'prep' ? f.madeWith.prep : detail.state === 'cant' ? f.madeWith.cant : f.madeWith.unknown;
	});
	const sub = $derived(
		detail ? f.sub(display.artist ?? detail.song.artist, mmss(detail.song.durationSec), madeWith) : undefined
	);
	const REPORT_KIND = {
		timing: phone.song.report.reason.timing,
		words: phone.song.report.reason.words,
		'wrong-song': phone.song.report.reason.version,
		other: phone.song.report.reason.other
	};
	const now = $derived(Date.now());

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
	async function rename(to: string, undoable = true): Promise<void> {
		const res = await call<{ title: string; was: string }>(api, {
			method: 'PATCH',
			body: JSON.stringify({ title: to })
		});
		if (!res.ok) return void toast.fail(f.failed, { durationMs: 4000 });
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
		const res = await call<{ undo: string }>(api, { method: 'DELETE' });
		if (!res.ok) return void toast.fail(f.failed, { durationMs: 4000 });
		const { undo } = res.data;
		await goto(resolve('/admin/library'), { replaceState: true });
		toast.action(f.del.done(gone), {
			durationMs: UNDO_MS,
			label: t.admin.library.undo,
			onaction: () =>
				void call(`/api/admin/library/${encodeURIComponent(id)}/restore`, {
					method: 'POST',
					body: JSON.stringify({ undo })
				})
		});
	}
	/** §6: the toast's 5 s; the server keeps the window open 10 s. */
	const UNDO_MS = 5000;
</script>

<AdminPage title={title} sub={media === null ? f.gone : sub} back={{ href: resolve('/admin/library'), label: f.back }}>
	{#snippet headExtra()}
		{#if detail}<Tag variant={STATE_TAG[detail.state]} label={f.state[detail.state]} />{/if}
	{/snippet}
	{#if failed}
		<div role="alert">
			<p>{f.loadError}</p>
			<Button variant="link" onclick={() => void load(mediaId)}>{f.retry}</Button>
		</div>
	{:else if media === null}
		<Button variant="secondary" href={resolve('/admin/library')}>{f.backToLibrary}</Button>
	{:else if media}
		{@const songId = media.id}
		{#each detail?.reports ?? [] as r (r.id)}
			<div class="banner" role="status">
				<Alert aria-hidden="true" />
				<div>
					<b>{f.report.title(r.by.name, REPORT_KIND[r.kind])}</b>
					<p>{f.report.line(r.line, r.note, agoText(r.at, now))}</p>
				</div>
			</div>
		{/each}
		{#if refusal}<p class="refusal" role="alert">{refusal}</p>{/if}
		<div class="cols">
			<div class="sect">
				{#if candidates.length || noLyricsNote}
					<!-- No heading: LyricsReselect's own "Lyrics" row says it (less text). -->
					<section aria-label={t.admin.songFix.lyrics}>
						<LyricsReselect
							candidates={candidates}
							chosenRef={chosenCandidate(media)?.ref}
							overrideRef={media.lyricsOverrideRef}
							newerExists={hasNewerCandidateThanOverride(media.lyricsCandidates, media.lyricsOverrideRef)}
							pending={saving || working}
							onpick={(ref) => {
								// D-46 picks by where the words came from, not by the stored file.
								const source = media?.lyricsCandidates?.find((c) => c.ref === ref)?.textSource;
								void save(() => lyrics.reselect(songId, { source, rev: media?.lyricsEditRev ?? 0 }));
							}}
							onpaste={(text) => save(() => lyrics.reselect(songId, { text, rev: media?.lyricsEditRev ?? 0 }))}
							undoable={undoable}
							changed={!!media.lyricsOverrideRef}
							onundo={() => void save(() => lyrics.undo(songId))}
							onauto={() => void save(() => lyrics.auto(songId, media?.lyricsEditRev ?? 0))}
							emptyNote={noLyricsNote}
						/>
					</section>
				{/if}
				{#if media.lyricsRef}
					<section aria-label={f.timing}>
						<h2>{f.timing}</h2>
						<LyricsNudge offsetMs={media.lyricsOffsetMs ?? 0} send={(offsetMs) => lyrics.nudge(songId, offsetMs)} />
					</section>
				{/if}
			</div>
			{#if detail}
				<div class="sect">
					<SettingsGroup title={f.remake.title}>
						<div class="using">
							<label for="sf-using"><b>{f.remake.using}</b><small>{f.remake.usingHelp}</small></label>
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
							helper={f.remake.soundHelp}
							disabledReason={noWorker ? f.remake.noWorker : undefined}
							control={{ kind: 'action', onselect: () => remake('sound') }}
						/>
						<SettingsRow
							icon={Restart}
							label={f.remake.lyrics}
							helper={f.remake.lyricsHelp}
							disabledReason={noWorker ? f.remake.noWorker : undefined}
							control={{ kind: 'action', onselect: () => remake('lyrics') }}
						/>
					</SettingsGroup>
					<SettingsGroup title={f.song.title}>
						<SettingsRow
							icon={Settings}
							label={f.song.rename}
							helper={title}
							control={{ kind: 'action', onselect: async () => void ((draft = title), (renaming = true)) }}
						/>
						<SettingsRow
							icon={Star}
							label={f.song.keep}
							helper={f.song.keepHelp}
							control={{ kind: 'toggle', checked: detail.kept, onchange: keep }}
						/>
						<SettingsRow
							icon={Clock}
							label={f.song.log}
							helper={f.song.logHelp}
							control={{ kind: 'navigate', href: resolve('/admin/metrics/[mediaId]', { mediaId }) }}
						/>
						<SettingsRow
							icon={Close}
							label={f.song.delete}
							helper={f.song.deleteHelp}
							control={{
								kind: 'destructive',
								confirm: { title: f.del.title(title), body: f.del.body, confirmLabel: f.del.yes, onconfirm: remove }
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
			if (draftOk) void rename(draft.trim());
		}}
	>
		<label for="sf-title">{f.renameSheet.label}</label>
		<Input id="sf-title" bind:value={draft} maxlength={120} required />
		<Button type="submit" disabled={!draftOk}>{f.renameSheet.save}</Button>
	</form>
</ResponsiveSheet>

<style>
	h2 {
		margin: 0 0 var(--enc-space-xs);
		font-size: var(--enc-font-size-phone-body);
		font-weight: var(--enc-font-weight-semibold);
	}
	.refusal {
		margin: 0;
		color: var(--enc-color-text-error);
	}
	/* The prototype's `.banner.warn`, as A-08's: the icon, then the title over its line. */
	.banner {
		display: flex;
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
	/* "Using" stacks its label over a native select at every size (PHONE.md A-12). */
	.using {
		display: grid;
		gap: var(--enc-space-xs);
		padding: var(--enc-space-sm) var(--enc-space-base);
	}
	.using label {
		display: grid;
	}
	.using small {
		color: var(--enc-color-text-secondary);
	}
	.rename {
		display: grid;
		gap: var(--enc-space-xs);
	}
</style>
