<!-- ENC-NGYOU-002 wide (spot-playlist-menu, wide.md §4 Centre pages): the playlist's header ⋯ as a pushed page in the
  centre column. Rename ›, Edit order ›, then Delete playlist in tomato, which asks in place (ConfirmPair) and then
  takes you to Playlists with the Undo toast, as the phone's alert does (AT-YOU-05). -->
<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import ConfirmPair from '$lib/components/enc/confirm/ConfirmPair.svelte';
	import EncPushPage from '$lib/client/shell/push/EncPushPage.svelte';
	import { openPlaylistName } from '$lib/client/shell/history.svelte';
	import { ops } from '$lib/client/shell/session';
	import { OnePlaylist } from './playlist.svelte';
	import { backOne, deletePlaylist } from './delete';

	let { id }: { id: string } = $props();
	const p = t.playlist;
	// svelte-ignore state_referenced_locally
	const one = new OnePlaylist(id, fetch, ops);
	$effect(() => void one.load());
	const pl = $derived(one.pl);
	const online = $derived(party.connection === 'online');
	// svelte-ignore state_referenced_locally
	const home = resolve('/(client)/playlists/[id]', { id });
	let asking = $state(false);

	// Back onto the playlist's own entry first, so Edit order doesn't leave the playlist in history twice.
	async function editOrder() {
		await backOne();
		await goto(`${home}?edit`, { replaceState: true });
	}
	// #6047 (spot-playlist-name): Rename's page goes over the playlist, not over this one, so Save and Back return there.
	async function rename() {
		await backOne();
		openPlaylistName(id);
	}
</script>

<EncPushPage title={p.page.menu} parent={home}>
	<ul class="rows" data-screen="G-13-menu">
		<li>
			<button type="button" class="row" disabled={!pl} onclick={() => void rename()}
				><span>{p.page.rename}</span><span class="go" aria-hidden="true">›</span></button
			>
		</li>
		<li>
			<button type="button" class="row" disabled={!pl} onclick={() => void editOrder()}
				><span>{p.page.editOrder}</span><span class="go" aria-hidden="true">›</span></button
			>
		</li>
		<li>
			{#if asking && pl}
				<ConfirmPair
					question={p.delete.title(pl.name)}
					confirmLabel={p.delete.yes}
					offline={!online}
					onconfirm={() => deletePlaylist(id, pl.name, backOne)}
					oncancel={() => (asking = false)}
				/>
			{:else}
				<button type="button" class="row danger" disabled={!pl} data-delete-playlist onclick={() => (asking = true)}
					>{p.page.delete}</button
				>
			{/if}
		</li>
	</ul>
</EncPushPage>

<style>
	.rows {
		display: grid;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.rows li + li {
		border-top: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	.row {
		appearance: none;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--enc-space-sm);
		width: 100%;
		min-height: var(--enc-size-tap);
		padding: var(--enc-space-xs) 0;
		border: 0;
		background: none;
		color: var(--enc-color-text-primary);
		font: inherit;
		text-align: start;
		cursor: pointer;
	}
	.row:disabled {
		color: var(--enc-color-text-dim);
		cursor: default;
	}
	.go {
		color: var(--enc-color-text-secondary);
	}
	.danger {
		color: var(--enc-color-status-error-text);
	}
</style>
