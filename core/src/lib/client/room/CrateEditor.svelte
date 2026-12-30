<!-- C-13 Crate (/room/crates/[crateId], D-09, D-42; ENC-NGSET-006 settings-crate): flat rows. Name, edited in its row,
  and Featured, a switch (AT-SET-19: its shelf shows on every phone's Room tab); a warn plate while fewer than 3 songs
  are ready; its songs as C6 rows (move by grip, ⋯ or keyboard; remove by swipe or ⋯; each with Undo), ending in the
  dashed ＋ Add songs, which pushes C-14 (`/room/crates/{id}/add`). Then Show it: Hide from guests and Feature
  automatically at, and Delete crate, which confirms in its row. No sheet, no alert (NG-069). In RoomShell with the
  `crates` control: locked or offline, every control is off (no grips, no ⋯, no swipe). Every op shows at once and
  rolls back on a refusal (AR-22); nothing is queued offline (AR-23). Another phone's edit refetches on `cratesRev`.
  See docs/FRONTEND.md#c-13-crate-editor. -->
<script lang="ts">
	import { tick } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import { LINE_ROW_WORDS } from '$lib/copy/kit';
	import { api } from '$lib/party/api';
	import { party } from '$lib/party/store.svelte';
	import type { Crate, CrateItemsOp, CrateSummary, Phase } from '$lib/party/phone-view';
	import type { Capability } from '$lib/party/types';
	import RoomShell from '$lib/client/room/RoomShell.svelte';
	import LineRow from '$lib/components/enc/line-row/LineRow.svelte';
	import SettingsConfirmRow from '$lib/components/enc/settings/SettingsConfirmRow.svelte';
	import SettingsFieldRow from '$lib/components/enc/settings/SettingsFieldRow.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import Loading from '$lib/components/enc/loading/Loading.svelte';
	import { Alert, AlertDescription } from '$lib/components/ui/alert';
	import { toast } from '$lib/components/enc/toast/toast';
	import Info from '$lib/components/enc/icons/Info.svelte';
	import Plus from '$lib/components/enc/icons/Plus.svelte';
	import Close from '$lib/components/enc/icons/Close.svelte';
	import { openLocked } from '$lib/client/host/locked.svelte';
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
		// Focus goes to the next row's ⋯, else the one before, else Add songs (§6).
		await tick();
		const to =
			next && document.querySelector<HTMLElement>(`[data-item="${CSS.escape(next.item.id)}"] [aria-haspopup="menu"]`);
		(to ?? document.querySelector<HTMLElement>('[data-add-songs]'))?.focus();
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

	/** Name, in its row: trimmed; empty, too long or unchanged saves nothing. A refusal throws, so the row stays open
	 *  with what was typed and says Couldn't save; the saved name stands. */
	async function saveName(typed: string): Promise<void> {
		if (!crate) return;
		const name = nameToSave(typed, crate.name);
		if (!name) return;
		await patch({ name });
	}

	async function setFeatured(on: boolean): Promise<void> {
		if (!crate) return;
		if (!(await featureCrate(on ? crate : null, me))) throw new Error('refused');
	}

	// Delete crate (D-09, D-42): confirmed in its row (NG-069); deleted, the page goes and C-12 takes its place, so
	// Back never returns to it; the toast's Undo restores it, its songs and its featured state.
	// C-13's parity pair (`?state=confirm-delcrate`): the row's question open on load.
	pressOnLoad('confirm-delcrate', '[data-delete-crate] [data-confirm-row]', () => crate);
	async function del(): Promise<void> {
		if (!crate) return;
		if (cap === 'locked') return openLocked('crates');
		const name = crate.name;
		const res = await api.delete<{ undo: string }>(`/api/room/crates/${encodeURIComponent(id)}`);
		if (!res.ok) {
			if (res.code === 'not_found') return void (await gone());
			return failedOp(res.code);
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

	const phases: { value: 'none' | Phase; label: string }[] = [
		{ value: 'none', label: k.never },
		{ value: 'warmup', label: k.warmup },
		{ value: 'peak', label: k.peak },
		{ value: 'late', label: k.late }
	];
</script>

<RoomShell title={k.title} back="/room/crates" control="crates" screen="C-13" ownOffline>
	<Loading pending={!crate && !failed} label={t.state.loading.generic} shape="rows" count={5}>
		{#if failed || !crate}
			<p class="error" role="alert">{t.state.couldntLoad}</p>
		{:else}
			<section data-region="crate-name">
				<SettingsGroup flat>
					<SettingsFieldRow
						label={t.playlist.name.label}
						value={crate.name}
						button={t.you.name.save}
						maxlength={24}
						offline={!online}
						onsave={saveName}
					/>
					<SettingsRow
						label={t.room.crates.featured}
						offline={!online}
						disabledReason={crate.hidden ? k.fewTitle : few ? t.crate.feature.needs3 : undefined}
						control={{ kind: 'toggle', checked: featured, onchange: setFeatured }}
					/>
				</SettingsGroup>
			</section>
			{#if few}
				<Alert variant="warn" data-plate="few">
					<Info aria-hidden="true" />
					<AlertDescription><strong>{k.fewTitle}</strong>{k.fewBody(ready)}</AlertDescription>
				</Alert>
			{/if}
			<section class="songs" data-region="crate-songs" aria-labelledby="crsongs">
				<h2 id="crsongs" class="vh">{t.playlist.page.songs}</h2>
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
				{/if}
				<!-- The row vocabulary's "Add" (SettingsFieldRow's `create`), as a link: it pushes C-14. Locked, C-24 says why. -->
				<a
					class="add"
					href={resolve(`/room/crates/${encodeURIComponent(crate.id)}/add`)}
					data-add-songs
					onclick={(e) => {
						if (cap !== 'locked') return;
						e.preventDefault();
						openLocked('crates');
					}}><span class="plus" aria-hidden="true"><Plus /></span>{t.room.addSongs.add}</a
				>
			</section>
			<section data-region="crate-show">
				<SettingsGroup title={k.showHead} flat>
					<SettingsRow
						label={k.hide}
						offline={!online}
						control={{ kind: 'toggle', checked: crate.hidden, onchange: (v) => patch({ hidden: v }) }}
					/>
					<SettingsRow
						label={k.phase}
						offline={!online}
						control={{
							kind: 'segmented',
							value: crate.phase ?? 'none',
							options: phases,
							onchange: (v) => patch({ phase: v === 'none' ? null : (v as Phase) })
						}}
					/>
				</SettingsGroup>
			</section>
			<section data-delete-crate>
				<SettingsGroup flat>
					<SettingsConfirmRow
						label={t.confirm.delCrate.yes}
						question={t.confirm.delCrate.titleGeneric}
						keep={t.room.screen.keep}
						act={t.confirm.delCrate.yes}
						offline={!online}
						onconfirm={del}
					/>
				</SettingsGroup>
			</section>
		{/if}
	</Loading>
</RoomShell>

<style>
	.songs {
		display: grid;
		gap: var(--enc-space-2xs);
	}
	.vh {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
	.error {
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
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
	/* SettingsFieldRow's `create` row: the dashed ＋ ending the list it adds to. */
	.add {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-tap);
		padding: var(--enc-space-xs) var(--enc-space-base);
		font-size: var(--enc-font-size-phone-body);
		color: var(--enc-color-text-primary);
		text-decoration: none;
	}
	.plus {
		display: inline-grid;
		place-items: center;
		flex: none;
		width: var(--enc-size-tap);
		height: var(--enc-size-tap);
		border-radius: var(--enc-radius-sm);
		border: var(--enc-border-line) dashed var(--enc-color-border-strong);
		color: var(--enc-color-accent-add);
	}
	.plus :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
</style>
