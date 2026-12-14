<!-- C-12 Crates (/room/crates): every crate in the room as Browse tiles (C4), the featured one first, then the server's
  order (D-42 `?all=1`, hidden and under-3-ready included). A tile pushes C-13; New crate, or a starter chip on the
  empty state, makes an empty crate and opens it. In RoomShell with the `crates` control: locked, C-24's plate shows,
  and the shell's fieldset turns New crate and the chips off while the tiles stay links; offline the same. The list is
  fetched again when the room's `cratesRev` moves (D-42: there is no per-crate delta).
  shortcut: C-13 (/room/crates/[id]) is its own task, so a tile opens a page that lands with it. -->
<script lang="ts">
	import { tick } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import { t } from '$lib/copy';
	import { api } from '$lib/party/api';
	import { party } from '$lib/party/store.svelte';
	import type { CrateSummary } from '$lib/contract';
	import RoomShell from '$lib/client/room/RoomShell.svelte';
	import BrowseTile from '$lib/components/enc/browse-tile/BrowseTile.svelte';
	import Loading from '$lib/components/enc/loading/Loading.svelte';
	import { Button } from '$lib/components/ui/button';
	import { toast } from '$lib/components/enc/toast/toast';
	import Host from '$lib/components/enc/icons/Host.svelte';
	import Plus from '$lib/components/enc/icons/Plus.svelte';
	import Star from '$lib/components/enc/icons/Star.svelte';
	import { roomCrateCaption, roomCrateOrder, starterNames, TILE_COLOURS } from '$lib/client/room/crates';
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

	// §6: back from C-13, focus that crate's tile (the shell's h1 focus runs first, on the same navigation).
	let returnTo = $state<string | null>(null);
	afterNavigate(({ from }) => {
		returnTo = from?.url.pathname.match(/^\/room\/crates\/([^/]+)$/)?.[1] ?? null;
	});
	$effect(() => {
		if (!returnTo || !shown.some((c) => c.id === returnTo)) return;
		const id = returnTo;
		returnTo = null;
		void tick().then(() =>
			document.querySelector<HTMLElement>(`[data-region="crate-tiles"] [data-crate="${id}"] a`)?.focus()
		);
	});

	async function make(name: string, made: string): Promise<void> {
		if (creating !== null) return;
		creating = name;
		const res = await api.post<CrateSummary>('/api/room/crates', { name });
		if (!res.ok) {
			creating = null;
			const host = party.room?.host ? (party.people.get(party.room.host.by.singerId)?.firstName ?? '') : '';
			toast.fail(res.code === 'locked' ? t.errors.locked(host || t.singer.host) : t.state.couldntSave);
			return;
		}
		toast.info(made);
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- C-13's route lands with its own task.
		await goto(`/room/crates/${res.data.id}`);
		creating = null;
	}
</script>

<RoomShell title={t.host.control.crates.label} back="/room" control="crates" screen="C-12">
	<Loading pending={list === undefined} label={t.state.loading.generic} shape="tiles" count={4}>
		{#if list === null}
			<div class="error" role="alert">
				<p>{k.loadFailed}</p>
				<span><Button variant="secondary" size="tap" onclick={() => void load()}>{t.state.tryAgain}</Button></span>
			</div>
		{:else if shown.length}
			<ul class="tiles" data-region="crate-tiles">
				{#each shown as crate, i (crate.id)}
					<li data-crate={crate.id}>
						<BrowseTile
							href={`/room/crates/${crate.id}`}
							label={crate.name}
							caption={roomCrateCaption(crate)}
							icon={crate.featured ? Star : Host}
							colour={TILE_COLOURS[i % TILE_COLOURS.length]!}
						/>
					</li>
				{/each}
			</ul>
		{:else}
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
							onclick={() => void make(name, k.made(name))}><Plus aria-hidden="true" />{name}</Button
						>
					{/each}
				</div>
			</div>
		{/if}
		{#if list}
			<div data-region="room-actions">
				<Button
					variant="quiet"
					size="action"
					block
					disabled={creating !== null}
					loading={creating === k.defaultName}
					loadingLabel={k.making}
					onclick={() => void make(k.defaultName, k.madeNew)}><Plus aria-hidden="true" />{k.newCrate}</Button
				>
			</div>
		{/if}
	</Loading>
</RoomShell>

<style>
	/* §3: two across at 320 and 390 while a tile keeps its 1.1 rails (rem, so one across at 320 × 130 %), four on a
	   tablet column, filling the page column on wide (auto-fill). */
	.tiles {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, calc(var(--enc-size-tile-rail) * 1.1)), 1fr));
		gap: var(--enc-space-sm);
		/* No margin: the page's own gap sits between the tiles and New crate, as the prototype's `.bd`. */
		margin: 0;
		padding: 0;
		list-style: none;
	}
	@media (width < 20em) {
		.tiles {
			grid-template-columns: 1fr;
		}
	}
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
