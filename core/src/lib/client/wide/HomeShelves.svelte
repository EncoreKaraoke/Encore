<!-- AT-W-30 (F-12) Home shelves (/profile/shelves): the canvas's shelf options, pushed from Profile's row, since the
  canvas's home has no cog. Each shelf has Show on home, this phone's own (the device store, AR-43), and a crate shelf
  has Feature on every phone, the host's: it opens Crates (C-12), where featuring and its lock live. The built-in
  shelves have no Feature row: the room can only feature a crate.
  See docs/FRONTEND.md#home-shelves-at-w-30. -->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import type { ShelfId } from '$lib/party/phone-view';
	import { device } from '$lib/client/device.svelte';
	import { HOME_SHELVES, featurable } from '$lib/client/discover/discover';
	import EncPushPage from '$lib/client/shell/push/EncPushPage.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';

	const s = t.wide.shelves;
	const shelfCopy = t.shelf as Partial<Record<ShelfId, { title: string }>>;
	const titleOf = (id: ShelfId): string =>
		id === 'featured-crate'
			? t.room.crates.featured
			: id === 'crates'
				? t.discover.moreCratesNone
				: id === 'your-playlists'
					? t.playlist.list.title
					: (shelfCopy[id]?.title ?? id);
</script>

<EncPushPage title={s.title} parent={resolve('/profile')}>
	<div class="shelves" data-screen="home-shelves">
		{#each HOME_SHELVES as id (id)}
			<div data-shelf={id}>
				<SettingsGroup title={titleOf(id)} level={2}>
					<SettingsRow
						label={s.show}
						helper={s.justHere}
						control={{
							kind: 'toggle',
							checked: !device.hiddenShelves.has(id),
							onchange: async (v) => device.setShelfShown(id, v)
						}}
					/>
					{#if featurable(id)}
						<SettingsRow
							label={s.feature}
							helper={t.singer.host}
							control={{ kind: 'navigate', href: resolve('/room/crates') }}
						/>
					{/if}
				</SettingsGroup>
			</div>
		{/each}
	</div>
</EncPushPage>

<style>
	.shelves {
		display: flex;
		flex-direction: column;
		gap: var(--enc-space-lg);
	}
</style>
