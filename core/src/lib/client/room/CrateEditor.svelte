<!-- C-13 Crate editor (/room/crates/[crateId], D-09, D-42): the crate's name, a warn plate while fewer than 3 songs are
  ready, Add songs (C-14), its songs as C6 rows (move by grip, ⋯ or keyboard; remove by swipe or ⋯; each with Undo),
  then Show it: Feature it, Hide from guests and Feature automatically at, and Delete crate. In RoomShell with the `crates`
  control: locked or offline, every control is off (no grips, no ⋯, no swipe). Every op shows at once and rolls back
  on a refusal (AR-22); nothing is queued offline (AR-23). Another phone's edit refetches on `cratesRev`.
  See docs/FRONTEND.md#c-13-crate-editor. -->
<script lang="ts">
	import { tick } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { t } from '$lib/copy';
	import { LINE_ROW_WORDS } from '$lib/copy/kit';
	import { api } from '$lib/party/api';
	import { party } from '$lib/party/store.svelte';
	import type { Crate, CrateItemsOp, CrateSummary, Phase } from '$lib/party/phone-view';
	import type { Capability } from '$lib/party/types';
	import RoomShell from '$lib/client/room/RoomShell.svelte';
	import LineRow from '$lib/components/enc/line-row/LineRow.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import Confirm from '$lib/components/enc/sheet/Confirm.svelte';
	import Loading from '$lib/components/enc/loading/Loading.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Alert, AlertDescription } from '$lib/components/ui/alert';
	import { toast } from '$lib/components/enc/toast/toast';
	import Info from '$lib/components/enc/icons/Info.svelte';
	import Plus from '$lib/components/enc/icons/Plus.svelte';
	import Close from '$lib/components/enc/icons/Close.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import { openLocked } from '$lib/client/host/locked.svelte';
	import { closeSheetTo } from '$lib/client/shell/history.svelte';
	import { lazySheet } from '$lib/client/shell/lazy-sheet.svelte';
	import { pressOnLoad } from '$lib/client/shell/press-on-load.svelte';
	import { featureCrate } from '$lib/client/crate/feature';
	import { applyOp } from '$lib/client/playlists/playlist';
	import { fewReady, nameToSave, readyOf, rowsOf } from './crate';

	let { id, load }: { id: string; load: Promise<Crate | null> } = $props();

	const k = t.room.crateEdit;
	let crate = $state<Crate | null>(null);
	let failed = $state(false);
	// The ops on their way, and the server's items as they were before the first of them or as last answered: a
	// refusal takes out only its own op (#4028).
	const sending = new Set<CrateItemsOp>(); // eslint-disable-line svelte/prefer-svelte-reactivity -- bookkeeping, never rendered
	let server: Crate['items'] = [];
	$effect(() => {
		void load.then((c) => {
			if (!c) return void (failed = true);
			crate = c;
			const dropped = c.items.length - rowsOf(c.items, c.songs).length;
			if (dropped > 0) toast.info(k.libraryRemoved(dropped));
		});
	});

	/** Another phone's edit (D-42 `cratesRev`): read the crate again. An answer that lands while an op of ours is on its
	 *  way is dropped, and read again once the last op is back, so that edit isn't missed. */
	let missed = false;
	async function refetch(): Promise<void> {
		const res = await api.get<Crate>(`/api/room/crates/${encodeURIComponent(id)}?all=1`);
		if (res.ok && sending.size === 0) crate = res.data;
		else if (res.ok) missed = true;
		else if (res.code === 'not_found') await gone();
	}
	let seenRev: number | undefined;
	$effect(() => {
		const rev = party.room?.cratesRev;
		if (rev === undefined) return;
		if (seenRev !== undefined && rev !== seenRev && crate) void refetch();
		seenRev = rev;
	});

	const online = $derived(party.connection === 'online');
	const cap = $derived<Capability>(!online ? 'offline' : party.me?.capabilities.crates === 'locked' ? 'locked' : 'yes');
	// A song.upsert (made ready, re-tagged) re-renders its row and the ready count: the store's copy wins while the
	// page holds it, as on G-08 (#4939).
	$effect(() => party.hold((crate?.songs ?? []).map((s) => s.id)));
	const songs = $derived((crate?.songs ?? []).map((s) => party.songs.get(s.id) ?? s));
	const rows = $derived(crate ? rowsOf(crate.items, songs) : []);
	const ready = $derived(crate ? readyOf(crate.items, songs) : 0);
	const few = $derived(fewReady({ readyCount: ready }));
	const featured = $derived(!!crate && party.room?.featuredCrateId === crate.id);
	const me = $derived((party.me && party.personView(party.me.singerId)?.firstName) || t.state.someone);

	function failedOp(code: string): void {
		if (code === 'locked') openLocked('crates');
		else if (code === 'not_found') void gone();
		else toast.fail(code === 'undo_expired' ? t.errors.undo_expired : t.state.couldntSave);
	}
	/** C-12 in this page's place, so Back never returns to a crate that's gone: Back itself when C-12 is the entry
	 *  under this one, so it isn't in history twice (#4939). */
	let cameFrom: string | null = null;
	afterNavigate(({ from }) => (cameFrom = from?.url.pathname ?? null));
	async function toCrates(): Promise<void> {
		if (cameFrom === resolve('/room/crates')) history.back();
		else await goto(resolve('/room/crates'), { replaceState: true });
	}
	async function gone(): Promise<void> {
		toast.info(k.gone);
		await toCrates();
	}

	// ── Item ops (D-42): shown at once, the server's order after, rolled back on a refusal; the toast's Undo spends
	// the op's token. ──
	async function send(op: CrateItemsOp, toastOf?: () => string): Promise<void> {
		if (!crate) return;
		if (sending.size === 0) server = crate.items;
		crate.items = applyOp(crate.items, op);
		sending.add(op);
		const res = await api.put<{ items: Crate['items']; undo?: string }>(
			// The crate's own id, not the prop: a toast's Undo can run after the page has gone.
			`/api/room/crates/${encodeURIComponent(crate.id)}/items`,
			op
		);
		sending.delete(op);
		if (!crate) return;
		if (missed && sending.size === 0) {
			missed = false;
			void refetch();
		}
		if (!res.ok) {
			crate.items = [...sending].reduce(applyOp, server);
			return failedOp(res.code);
		}
		server = res.data.items;
		crate.items = res.data.items;
		const undo = res.data.undo;
		if (toastOf && undo) toast.undo(toastOf(), { kind: 'local', run: () => void send({ op: 'undo', undo }) });
	}
	const titleOf = (itemId: string) => rows.find((r) => r.item.id === itemId)?.view.song.title ?? '';
	const move = (itemId: string, toIndex: number) => {
		const title = titleOf(itemId);
		void send({ op: 'move', itemId, toIndex }, () => k.moved(title));
	};
	async function remove(itemId: string): Promise<void> {
		const at = rows.findIndex((r) => r.item.id === itemId);
		const next = rows[at + 1] ?? rows[at - 1];
		const title = titleOf(itemId);
		const name = crate?.name ?? '';
		void send({ op: 'remove', itemId }, () => k.removed(title, name));
		// Focus goes to the next row's ⋯, else the one before, else the Songs heading (§6), as G-12's.
		await tick();
		const to =
			next && document.querySelector<HTMLElement>(`[data-item="${CSS.escape(next.item.id)}"] [aria-haspopup="menu"]`);
		(to ?? document.getElementById('crsongs'))?.focus();
	}

	// ── The crate's own fields (D-09 PATCH): a refusal throws, so the row rolls back and says Couldn't save. A name
	// the server won't take (`bad_request`) only goes back to the saved one (§5). ──
	async function patch(p: { name?: string; hidden?: boolean; phase?: Phase | null }): Promise<void> {
		const res = await api.patch<CrateSummary>(`/api/room/crates/${encodeURIComponent(id)}`, p);
		if (!res.ok) {
			if (!(p.name !== undefined && res.code === 'bad_request')) failedOp(res.code);
			throw res;
		}
		if (crate) Object.assign(crate, res.data);
	}

	// Name: saved on change (blur or Enter), trimmed; empty or too long goes back to the name with no request.
	let typed = $state('');
	let nameSaved = $state(false);
	let nameTimer: ReturnType<typeof setTimeout> | undefined;
	// Not reactive: while the field has focus, another phone's edit (a refetch) leaves what's being typed alone.
	let editing = false;
	let savingName = false;
	$effect(() => {
		const name = crate?.name;
		if (name !== undefined && !editing) typed = name;
	});
	$effect(() => () => clearTimeout(nameTimer));
	/** Leaving the field with nothing to save shows the crate's name, which may have moved while it had focus. */
	function leaveName(): void {
		editing = false;
		if (crate && !savingName) typed = crate.name;
	}
	async function saveName(): Promise<void> {
		if (!crate) return;
		const name = nameToSave(typed, crate.name);
		if (!name) return void (typed = crate.name);
		savingName = true;
		try {
			await patch({ name });
			nameSaved = true;
			clearTimeout(nameTimer);
			nameTimer = setTimeout(() => (nameSaved = false), 2000);
		} catch {
			if (crate) typed = crate.name;
		} finally {
			savingName = false;
		}
	}

	async function setFeatured(on: boolean): Promise<void> {
		if (!crate) return;
		if (!(await featureCrate(on ? crate : null, me))) throw new Error('refused');
	}

	// Delete crate (D-09, D-42): a confirm with no history entry (AR-34); deleted, the page goes and C-12 takes its
	// place, so Back never returns to it; the toast's Undo restores it, its songs and its featured state.
	let deleting = $state(false);
	// C-13's parity pair (`?state=confirm-delcrate`): the confirm open on load.
	pressOnLoad('confirm-delcrate', '[data-delete-crate]', () => crate);
	async function del(): Promise<void> {
		if (!crate) return;
		const name = crate.name;
		const res = await api.delete<{ undo: string }>(`/api/room/crates/${encodeURIComponent(id)}`);
		if (!res.ok) {
			if (res.code === 'not_found') return void (await gone());
			throw res;
		}
		const undo = res.data.undo;
		// Read now: once C-12 takes the page's place this component's props are gone.
		const crateId = id;
		await toCrates();
		toast.undo(
			k.deleted(name),
			{ kind: 'local', run: () => void restore(crateId, undo) },
			{ icon: Close, tv: t.notice.crate({ by: me, what: 'delete', name }) }
		);
	}
	async function restore(crateId: string, undo: string): Promise<void> {
		const res = await api.post(`/api/room/crates/${encodeURIComponent(crateId)}/restore`, { undo });
		if (!res.ok) toast.fail(res.code === 'undo_expired' ? t.errors.undo_expired : t.state.couldntSave);
	}

	// C-14 Add songs: a sheet at the shallow `/room/crates/{id}/add` over this page (AR-32), its module loaded on the
	// tap (AR-08); a cold load of that URL opens it in place (`add/+page.svelte`). Closing, and an add, go Back to this
	// page's entry, so Back from here is C-12, never the sheet. Locked, C-24 shows instead.
	const addSheet = lazySheet('add-songs', () => import('./crates/AddSongsSheet.svelte'));
	const addOpen = $derived(page.state.sheet === 'add-songs');
	let closing: Promise<void> = Promise.resolve();
	const closeAdd = (): void => void (closing = closeSheetTo(`/room/crates/${encodeURIComponent(id)}`));
	$effect(() => {
		if (!addOpen) return;
		if (party.me?.capabilities.crates === 'locked') {
			closeAdd();
			openLocked('crates');
		} else void addSheet.load();
	});
	/** The sheet closed on a refusal: C-24 for `locked`, C-12 with the gone toast for a crate deleted meanwhile. */
	const addFailed = (code: 'locked' | 'not_found') =>
		void closing.then(() => (code === 'locked' ? openLocked('crates') : gone()));

	const phases: { value: 'none' | Phase; label: string }[] = [
		{ value: 'none', label: k.never },
		{ value: 'warmup', label: k.warmup },
		{ value: 'peak', label: k.peak },
		{ value: 'late', label: k.late }
	];
</script>

<RoomShell title={crate?.name ?? t.crates.title} back="/room/crates" control="crates" screen="C-13">
	<Loading pending={!crate && !failed} label={t.state.loading.generic} shape="rows" count={5}>
		{#if failed || !crate}
			<p class="error" role="alert">{t.state.couldntLoad}</p>
		{:else}
			<div class="name" data-region="crate-name">
				<label for="crname">{t.playlist.name.label}</label>
				<input
					id="crname"
					maxlength={24}
					autocomplete="off"
					bind:value={typed}
					onfocus={() => (editing = true)}
					onblur={leaveName}
					onchange={() => void saveName()}
					onkeydown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
				/>
				{#if nameSaved}<p class="saved" role="status"><Check aria-hidden="true" />{t.state.saved}</p>{/if}
			</div>
			{#if few}
				<Alert variant="warn" data-plate="few">
					<Info aria-hidden="true" />
					<AlertDescription><strong>{k.fewTitle}</strong>{k.fewBody(ready)}</AlertDescription>
				</Alert>
			{/if}
			<Button
				variant="primary"
				size="action"
				block
				onclick={() => void addSheet.open(`/room/crates/${encodeURIComponent(id)}/add`)}
				data-add-songs><Plus aria-hidden="true" />{t.room.addSongs.add}</Button
			>
			<section class="songs" data-region="crate-songs" aria-labelledby="crsongs">
				<div class="lbl">
					<h3 id="crsongs" tabindex="-1">{t.playlist.page.songs}</h3>
				</div>
				{#if rows.length}
					<ul class="qlist">
						{#each rows as row, i (row.item.id)}
							<li data-item={row.item.id}>
								<LineRow
									words={LINE_ROW_WORDS}
									turn={row.view}
									context="crate"
									can={{ reorder: cap, remove: cap, playNext: 'none', removePerson: 'none' }}
									index={i}
									count={rows.length}
									listName={crate.name}
									onmove={(itemId, toIndex) => move(itemId, toIndex)}
									onremove={(itemId) => void remove(itemId)}
								/>
							</li>
						{/each}
					</ul>
				{:else}
					<p class="empty">{t.line.mineEmpty}</p>
				{/if}
			</section>
			<section data-region="crate-show">
				<SettingsGroup title={k.showHead}>
					<SettingsRow
						label={k.feature}
						disabledReason={crate.hidden ? k.fewTitle : few ? t.crate.feature.needs3 : undefined}
						control={{ kind: 'toggle', checked: featured, onchange: setFeatured }}
					/>
					<SettingsRow
						label={k.hide}
						control={{ kind: 'toggle', checked: crate.hidden, onchange: (v) => patch({ hidden: v }) }}
					/>
					<SettingsRow
						label={k.phase}
						control={{
							kind: 'segmented',
							value: crate.phase ?? 'none',
							options: phases,
							onchange: (v) => patch({ phase: v === 'none' ? null : (v as Phase) })
						}}
					/>
				</SettingsGroup>
			</section>
			<Button variant="danger" size="action" block onclick={() => (deleting = true)} data-delete-crate
				><Close aria-hidden="true" />{t.confirm.delCrate.yes}</Button
			>
			<Confirm
				open={deleting}
				title={t.confirm.delCrate.titleGeneric}
				body={t.confirm.delCrate.body}
				confirmLabel={t.confirm.delCrate.yes}
				danger
				icon={Close}
				offline={!online}
				locked={cap === 'locked'}
				onlocked={() => openLocked('crates')}
				onconfirm={del}
				oncancel={() => (deleting = false)}
			/>
		{/if}
	</Loading>
</RoomShell>

{#if addSheet.component && addOpen && crate && party.me?.capabilities.crates !== 'locked'}
	<addSheet.component
		crate={{ id: crate.id, name: crate.name, songIds: crate.items.map((i) => i.songId) }}
		offline={!online}
		onclose={closeAdd}
		onadded={() => void refetch()}
		onfail={addFailed}
	/>
{/if}

<style>
	.name {
		display: grid;
		gap: var(--enc-space-2xs);
	}
	label {
		font-weight: var(--enc-font-weight-semibold);
	}
	/* The prototype's `.inp`, as NameColour's and PlaylistNameSheet's name fields. */
	input {
		box-sizing: border-box;
		width: 100%;
		min-height: var(--enc-size-action);
		padding-inline: var(--enc-space-base);
		border: var(--enc-border-line) solid var(--enc-color-border-control);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-base);
		color: var(--enc-color-text-primary);
		font: inherit;
		font-size: var(--enc-font-size-phone-title);
		font-weight: var(--enc-font-weight-semibold);
	}
	input:focus-visible {
		outline: var(--enc-border-tube-pressed) solid var(--enc-color-accent-focus-halo);
		border-color: var(--enc-color-accent-focus);
	}
	.saved {
		display: flex;
		align-items: center;
		gap: var(--enc-space-2xs);
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-status-ok-fg);
	}
	.saved :global(svg) {
		inline-size: var(--enc-size-icon-sm);
		block-size: var(--enc-size-icon-sm);
	}
	.songs {
		display: grid;
		gap: var(--enc-space-xs);
	}
	.lbl {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--enc-space-xs);
	}
	/* The prototype's `.lbl h3`: Songs at the title size, in the primary ink. */
	h3 {
		margin: 0;
		font-size: var(--enc-font-size-phone-title);
		outline: none;
	}
	.empty,
	.error {
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.empty {
		padding: var(--enc-space-lg) var(--enc-space-md);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-base);
		text-align: center;
	}
	.qlist {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--enc-space-2xs);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	/* Wider than a phone, song lists go two-up (WIDE.md, ENC-WIDE-004), as the prototype's `.rows`. */
	@media (width >= 37.5em) {
		.qlist {
			grid-template-columns: repeat(auto-fill, minmax(min(100%, calc(var(--enc-size-phone) * 0.9)), 1fr));
			gap: var(--enc-space-2xs) var(--enc-space-md);
			min-width: 0;
		}
	}
</style>
