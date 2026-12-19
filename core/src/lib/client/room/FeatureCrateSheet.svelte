<!-- H-10 §3 (b): Feature a crate, a sheet over /room (a shallow entry, AR-32). Every crate someone allowed may feature
  (`GET /api/room/crates?for=feature`), as tiles: the featured one pressed, one under 3 ready songs disabled. A tile
  features its crate and the sheet stays; Stop featuring clears it. The pressed tile follows the room's live state.
  With none, Make a crate goes to C-12, whose empty state is the four starters. -->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import { api } from '$lib/party/api';
	import { party } from '$lib/party/store.svelte';
	import type { CrateSummary } from '$lib/party/phone-view';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import SheetActions from '$lib/components/enc/sheet/SheetActions.svelte';
	import BrowseTile from '$lib/components/enc/browse-tile/BrowseTile.svelte';
	import Loading from '$lib/components/enc/loading/Loading.svelte';
	import { Button } from '$lib/components/ui/button';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Host from '$lib/components/enc/icons/Host.svelte';
	import Plus from '$lib/components/enc/icons/Plus.svelte';
	import Settings from '$lib/components/enc/icons/Settings.svelte';
	import { featureCrate } from '$lib/client/crate/feature';
	import { goToPlace } from '$lib/client/shell/history.svelte';
	import { crateName } from './crate-count';

	let { open, onclose }: { open: boolean; onclose: () => void } = $props();

	// The TV line's name: yours.
	const me = $derived((party.me && party.people.get(party.me.singerId)?.firstName) || t.state.someone);

	const f = t.crate.feature;
	const COLOURS = ['cheer', 'primary', 'add', 'late'] as const;
	/** D-09: a crate needs 3 ready songs to be featured. */
	const MIN_READY = 3;

	let crates = $state<CrateSummary[] | null>(null);
	let failed = $state(false);
	const featuredId = $derived(party.room?.featuredCrateId ?? null);
	const featured = $derived(crates?.find((c) => c.id === featuredId) ?? null);
	// §5: the room's own featured crate, before the list is in or when it failed to load (#5089).
	const featuredName = $derived(featured?.name ?? (featuredId ? $crateName(featuredId) : undefined));
	const offline = $derived(party.connection !== 'online');

	async function load(): Promise<void> {
		failed = false;
		const res = await api.get<CrateSummary[]>('/api/room/crates?for=feature');
		if (res.ok) crates = res.data;
		else failed = true;
	}
	// Read on each open, so C-13's edits show their ready counts (§7).
	$effect(() => {
		if (open) void load();
	});

	async function pick(crate: CrateSummary | null): Promise<void> {
		if (crate?.id === featuredId) return;
		const ok = await featureCrate(crate && { id: crate.id, name: crate.name }, me);
		if (!ok) void load();
	}
	/** §6: the sheet's shallow entry is replaced, so Back from C-13 returns to `/room` without the sheet (AT-09). */
	function toCrates(e: MouseEvent): void {
		// A new-tab click (Ctrl, Cmd, Shift, middle) is the browser's own (#5026).
		if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
		e.preventDefault();
		void goToPlace(resolve('/room/crates'));
	}
	// §10: a featured crate under 3 ready songs stays pressed and says so (#5089). "N ready" counts the songs ready
	// now, as Discover's tile does (#3926, #5806); the 3-song gate counts the ones that can still be made (D-09).
	const captionOf = (c: CrateSummary) =>
		c.readyCount < MIN_READY ? f.needs3 : c.id === featuredId ? f.onEveryPhone : f.ready(c.readyNow);
	const offlineId = $props.id();
</script>

<ResponsiveSheet
	open={open}
	title={f.title}
	subtitle={featuredName ? f.now(featuredName) : f.none}
	onclose={onclose}
	data-region="feature-sheet"
>
	<Loading pending={crates === null && !failed} label={t.state.loading.generic} shape="rows" count={4}>
		{#if failed}
			<p class="note" role="alert">
				{f.loadFailed}
				<Button variant="quiet" size="tap" onclick={() => void load()}>{t.state.tryAgain}</Button>
			</p>
		{:else if crates && !crates.length}
			<div class="empty">
				<h3>{t.crates.empty.title}</h3>
				<Button variant="primary" size="action" block href={resolve('/room/crates')} onclick={toCrates}
					><Plus aria-hidden="true" />{f.make}</Button
				>
			</div>
		{:else if crates}
			<ul class="tiles">
				{#each crates as crate, i (crate.id)}
					<li>
						<BrowseTile
							label={crate.name}
							caption={captionOf(crate)}
							icon={crate.id === featuredId ? Check : Host}
							colour={COLOURS[i % COLOURS.length]!}
							pressed={crate.id === featuredId}
							disabled={offline || crate.readyCount < MIN_READY}
							describedby={offline ? offlineId : undefined}
							onclick={() => void pick(crate)}
						/>
					</li>
				{/each}
			</ul>
			{#if featured && featured.readyCount < MIN_READY}<p class="note" data-thin>{f.thin(featured.name)}</p>{/if}
			{#if offline}<p class="note" id={offlineId}>{t.state.offlineLine}</p>{/if}
		{/if}
	</Loading>
	{#snippet footer()}
		<SheetActions
			primary={{ variant: 'quiet', label: f.edit, icon: Settings, href: resolve('/room/crates'), onclick: toCrates }}
			secondary={featuredId ? { label: f.stop, offline, onclick: () => void pick(null) } : undefined}
		/>
	{/snippet}
</ResponsiveSheet>

<style>
	.tiles {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, calc(var(--enc-size-tile-rail) * 1.1)), 1fr));
		gap: var(--enc-space-sm);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.note {
		margin: var(--enc-space-sm) 0 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	/* The prototype's sheet body spaces its blocks `base` apart. */
	.note {
		margin-top: var(--enc-space-base);
	}
	.empty {
		display: grid;
		gap: var(--enc-space-sm);
	}
	.empty h3 {
		margin: 0;
	}
</style>
