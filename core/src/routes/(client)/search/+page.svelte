<!-- shortcut: a stand-in for G-06 (DL-BLD-58), the (client) page the shell is tested from until Discover can take
  `/` (G-05's switch PR); G-06's switch PR replaces it. Its controls show the history rules: the drawer is a shallow
  entry Back closes (AR-33), the Leave confirm loads lazily (AR-08) and is no entry at all (AR-34), and the search
  field hides the Now bar (G-19). -->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { t } from '$lib/copy';
	import { Button } from '$lib/components/ui/button';
	import NowDrawer from '$lib/client/drawer/NowDrawer.svelte';
	import { lazySheet } from '$lib/client/shell/lazy-sheet.svelte';
	import { closeOverlay, openDrawer } from '$lib/client/shell/history.svelte';

	const leave = lazySheet('leave', () => import('$lib/components/enc/sheet/Confirm.svelte'));
	const c = t.confirm.leave;
	let confirming = $state(false);
	async function ask() {
		await leave.load();
		confirming = true;
	}
</script>

<main data-stand-in="search">
	<h1>{t.nav.discover}</h1>
	<!-- The search field raises the keyboard, which hides the Now bar (C-NOW-03, G-19-AT-06). -->
	<input type="search" aria-label={t.search.placeholder} placeholder={t.search.placeholder} />
	<a href={resolve('/turn')}>{t.nowbar.youreNext}</a>
	<Button variant="secondary" size="tap" onclick={() => openDrawer('line')}>{t.nowbar.lineAndControls}</Button>
	<Button variant="secondary" size="tap" onclick={ask}>{c.yes}</Button>
</main>

<NowDrawer open={!!page.state.drawer} at={page.state.drawer ?? 'song'} onclose={closeOverlay}>
	{#snippet card()}<p>{t.drawer.nothingOn}</p>{/snippet}
	{#snippet line()}<p>{t.line.title}</p>{/snippet}
</NowDrawer>

{#if leave.component && confirming}
	<leave.component
		open
		title={c.title}
		body={c.body}
		confirmLabel={c.yes}
		danger
		onconfirm={async () => {
			confirming = false;
		}}
		oncancel={() => (confirming = false)}
	/>
{/if}

<style>
	input {
		box-sizing: border-box;
		max-width: 100%;
	}
</style>
