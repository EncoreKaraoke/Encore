<!-- shortcut: a stand-in for G-06 (DL-BLD-58), the (client) page the shell is tested from until Discover can take
  `/` (G-05's switch PR); G-06's switch PR replaces it. Its controls show the history rules: the drawer is a shallow
  entry Back closes (AR-33), and the Leave confirm loads lazily (AR-08) and is no entry at all (AR-34). -->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { t } from '$lib/copy';
	import { Button } from '$lib/components/ui/button';
	import NowDrawer from '$lib/client/drawer/NowDrawer.svelte';
	import { lazySheet } from '$lib/client/shell/lazy-sheet.svelte';
	import { closeOnBack, closeOverlay, openDrawer } from '$lib/client/shell/history.svelte';

	const leave = lazySheet('leave', () => import('$lib/components/enc/sheet/Confirm.svelte'));
	const c = t.confirm.leave;
	let confirming = $state(false);
	closeOnBack(
		() => confirming,
		() => (confirming = false)
	);
	async function ask() {
		await leave.load();
		confirming = true;
	}
</script>

<main data-stand-in="search">
	<h1>{t.nav.discover}</h1>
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
