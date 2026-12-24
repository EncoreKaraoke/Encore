<!-- C-12 Crates (/room/crates, ENC-NGSET-006 settings-crates): every crate in the room as a flat row, its name and
  its value ("Featured · 12", "30"), the featured one first, then the server's order (D-42 `?all=1`, hidden and
  under-3-ready included). A row pushes C-13. The list ends with the dashed ＋ New crate, which opens in its row to a
  Name field and Make: made, the crate is listed in place (AT-SET-18). A refusal keeps the row open with the
  name typed. With no crates the starters card offers them as chips; one makes that crate and opens it. In RoomShell with the `crates` control: locked, C-24's plate shows,
  and the shell's fieldset turns New crate and the chips off while the rows stay links; offline the same. The list
  is fetched again when the room's `cratesRev` moves (D-42: there is no per-crate delta). No sheet (NG-069). -->
<script lang="ts">
	import { tick } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import { t } from '$lib/copy';
	import { api } from '$lib/party/api';
	import { party } from '$lib/party/store.svelte';
	import type { CrateSummary } from '$lib/party/phone-view';
	import RoomShell from '$lib/client/room/RoomShell.svelte';
	import Loading from '$lib/components/enc/loading/Loading.svelte';
	import SettingsFieldRow from '$lib/components/enc/settings/SettingsFieldRow.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import { Button } from '$lib/components/ui/button';
	import { toast } from '$lib/components/enc/toast/toast';
	import Plus from '$lib/components/enc/icons/Plus.svelte';
	import { crateRowValue, roomCrateOrder, starterNames } from '$lib/client/room/crates';
	import { crateCountSeen, revOf } from '$lib/client/room/crate-count';

	const k = t.room.crates;

	// undefined while on the way, null when it failed.
	let list = $state<CrateSummary[] | null | undefined>(undefined);
	// The fallback names until GET /suggestions answers, so the starters card never shows with no chips.
	let starters = $state<string[]>(starterNames(null));
	let creating = $state<string | null>(null);

	// Loads can overlap (a `cratesRev` bump under Try again, or two bumps close together): only the newest one's answer
	// is shown, so a slower, older one never paints over it.
	let latest = 0;
	async function load(): Promise<void> {
		const mine = ++latest;
		const rev = revOf(party.room);
		const res = await api.get<CrateSummary[]>('/api/room/crates?all=1');
		if (mine !== latest) return;
		list = res.ok ? res.data : null;
		// The same list is the area list's Crates count (#3528).
		if (res.ok) crateCountSeen(rev, res.data);
		if (res.ok && !res.data.length) {
			const s = await api.get<{ name: string }[]>('/api/room/crates/suggestions');
			if (mine === latest) starters = starterNames(s.ok ? s.data : null);
		}
	}

	// The first load, then again each time the room's crate revision moves, but never under our own create (§7).
	// `null` until the first load, so a room that hasn't sent a `cratesRev` (yet) still loads.
	let seenRev: number | undefined | null = null;
	$effect(() => {
		const rev = party.room?.cratesRev;
		if (creating !== null || rev === seenRev) return;
		seenRev = rev;
		void load();
	});

	const shown = $derived(list ? roomCrateOrder(list, party.room?.featuredCrateId) : []);

	// §6: back from C-13, focus that crate's row (the shell's h1 focus runs first, on the same navigation).
	let returnTo = $state<string | null>(null);
	afterNavigate(({ from }) => {
		returnTo = from?.url.pathname.match(/^\/room\/crates\/([^/]+)$/)?.[1] ?? null;
	});
	$effect(() => {
		if (!returnTo || !shown.some((c) => c.id === returnTo)) return;
		const id = returnTo;
		returnTo = null;
		void tick().then(() =>
			document.querySelector<HTMLElement>(`[data-region="crate-rows"] [data-crate="${CSS.escape(id)}"] a`)?.focus()
		);
	});

	/** POST the crate; the made crate, or null with the toast saying why. */
	async function post(name: string): Promise<CrateSummary | null> {
		const res = await api.post<CrateSummary>('/api/room/crates', { name });
		if (res.ok) return res.data;
		const host = party.room?.host ? (party.people.get(party.room.host.by.singerId)?.firstName ?? '') : '';
		toast.fail(res.code === 'locked' ? t.errors.locked(host || t.singer.host) : t.state.couldntSave);
		return null;
	}

	/** AT-SET-18: Make lists the crate in place, under the others; the room's `cratesRev` reads the list again after.
	 *  A refusal throws, so the row stays open with the name (AR-22). */
	async function make(name: string): Promise<void> {
		if (creating !== null) return;
		creating = name;
		const made = await post(name);
		if (made && list) list = [...list, made];
		creating = null;
		if (!made) throw new Error('refused');
	}

	/** A starter chip (the empty state) makes the crate and opens it, to add its songs. */
	async function start(name: string): Promise<void> {
		if (creating !== null) return;
		creating = name;
		const made = await post(name);
		if (made) {
			toast.info(k.made(name));
			await goto(`/room/crates/${encodeURIComponent(made.id)}`);
		}
		creating = null;
	}
</script>

<RoomShell title={t.host.control.crates.label} back="/room" control="crates" screen="C-12">
	<Loading pending={list === undefined} label={t.state.loading.generic} shape="rows" count={4}>
		{#if list === null}
			<div class="error" role="alert">
				<p>{k.loadFailed}</p>
				<span><Button variant="secondary" size="tap" onclick={() => void load()}>{t.state.tryAgain}</Button></span>
			</div>
		{:else}
			{#if !shown.length}
				<div class="empty" data-region="crate-starters">
					<h3>{k.startTitle}</h3>
					<p>{k.startBody}</p>
					<div class="chips">
						{#each starters as name (name)}
							<Button
								variant="quiet"
								size="tap"
								disabled={creating !== null}
								loading={creating === name}
								loadingLabel={k.making}
								onclick={() => void start(name)}><Plus aria-hidden="true" />{name}</Button
							>
						{/each}
					</div>
				</div>
			{/if}
			<div data-region="crate-rows">
				<SettingsGroup flat>
					{#each shown as crate (crate.id)}
						<div data-crate={crate.id}>
							<SettingsRow
								label={crate.name}
								control={{
									kind: 'navigate',
									href: `/room/crates/${encodeURIComponent(crate.id)}`,
									value: crateRowValue(crate)
								}}
							/>
						</div>
					{/each}
					<div data-region="new-crate">
						<SettingsFieldRow
							label={t.playlist.name.label}
							create={k.newCrate}
							placeholder={k.namePlaceholder}
							button={k.make}
							maxlength={24}
							onsave={make}
						/>
					</div>
				</SettingsGroup>
			</div>
		{/if}
	</Loading>
</RoomShell>

<style>
	.empty {
		margin: 0;
		padding: var(--enc-space-xl);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-sunken);
	}
	.empty h3 {
		margin: 0 0 var(--enc-space-2xs);
		font-size: var(--enc-font-size-phone-title);
	}
	.empty p {
		margin: 0 0 var(--enc-space-md);
		color: var(--enc-color-text-secondary);
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-xs);
	}
	.chips :global(button) {
		border-radius: var(--enc-radius-pill);
	}
	.error p {
		margin: 0 0 var(--enc-space-2xs);
	}
</style>
