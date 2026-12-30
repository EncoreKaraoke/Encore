<!-- ENC-NGRM-002, ENC-NGSET-012 (AT-SET-28, F-12, F-78): one shelf's options, pushed from its cog on the phone's Room
  tab and titled with the shelf (the lead crate's own name). Its rows are Home shelves' (AT-W-30): Show on home, this
  phone's own (the device store, AR-43), and on a crate shelf the host's Feature on every phone. On the lead crate
  shelf that is the crate's own switch (H-10 §6, AT-RM-05): the shelf ⋯'s Feature and Stop featuring, its lock (C-24)
  and its 3-ready and offline reasons. More crates holds several, so its row opens Crates (C-12), as Home shelves'
  does. The built-in shelves have no Feature row: the room can only feature a crate (#6231). -->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import type { CrateSummary, ShelfId } from '$lib/party/phone-view';
	import { party } from '$lib/party/store.svelte';
	import { device } from '$lib/client/device.svelte';
	import { featureCrate } from '$lib/client/crate/feature';
	import { openLocked } from '$lib/client/host/locked.svelte';
	import { lockViewOf } from '$lib/client/host/lock';
	import EncPushPage from '$lib/client/shell/push/EncPushPage.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import { featurable, shelfTitleOf } from './discover';
	import { shelfItemOff } from './shelf-menu';

	let { shelf, crate }: { shelf: ShelfId; crate: CrateSummary | null } = $props();

	const s = t.wide.shelves;
	const offline = $derived(party.connection !== 'online');
	const featured = $derived(!!crate && party.room?.featuredCrateId === crate.id);
	// Under 3 ready, the row says why (#2782); offline is the row's own soft tap.
	const reason = $derived(crate ? shelfItemOff(crate, featured, false).reason : undefined);
	const lock = $derived(
		party.me?.capabilities.crates === 'locked'
			? lockViewOf(party.room?.host ?? null, (id) => party.personView(id), party.serverNow())
			: null
	);
	const me = $derived(party.me ? party.personView(party.me.singerId) : null);
	async function feature(on: boolean): Promise<void> {
		if (!crate) return;
		if (!(await featureCrate(on ? { id: crate.id, name: crate.name } : null, me?.firstName || t.state.someone)))
			throw new Error('refused');
	}
</script>

<EncPushPage title={crate?.name ?? shelfTitleOf(shelf)} parent={resolve('/')}>
	<div class="rows" data-screen="shelf-options" data-shelf={shelf}>
		<SettingsRow
			label={s.show}
			helper={s.justHere}
			control={{
				kind: 'toggle',
				checked: !device.hiddenShelves.has(shelf),
				onchange: async (v) => device.setShelfShown(shelf, v)
			}}
		/>
		{#if shelf === 'featured-crate' && crate}
			<SettingsRow
				label={s.feature}
				helper={t.singer.host}
				control={{ kind: 'toggle', checked: featured, onchange: feature }}
				lock={lock}
				onlocked={() => openLocked('crates')}
				disabledReason={reason}
				offline={offline}
			/>
		{:else if featurable(shelf)}
			<SettingsRow
				label={s.feature}
				helper={t.singer.host}
				control={{ kind: 'navigate', href: resolve('/room/crates') }}
			/>
		{/if}
	</div>
</EncPushPage>

<style>
	.rows {
		display: flex;
		flex-direction: column;
	}
</style>
