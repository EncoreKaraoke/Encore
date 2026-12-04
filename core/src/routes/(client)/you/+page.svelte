<!-- shortcut: a stand-in for G-29 (DL-BLD-58), so G-19's You tab has a (client) page to land on, and the page the shell
  is tested from now that /search is G-06's real screen; G-29's PR replaces it. It carries G-37's Leave the room with
  its S-06 confirm, the one confirm a (client) page can open today, and two shell controls: a link into a (moment) page
  (AR-09) and the layout's drawer as a shallow entry Back closes (AR-33). -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { t } from '$lib/copy';
	import { api } from '$lib/party/api';
	import { party } from '$lib/party/store.svelte';
	import { finishMoment, openDrawer } from '$lib/client/shell/history.svelte';
	import { lazySheet } from '$lib/client/shell/lazy-sheet.svelte';
	import { Button } from '$lib/components/ui/button';
	import Close from '$lib/components/enc/icons/Close.svelte';

	// AR-34: a confirm has no history entry, so it loads and shows itself (no `openSheet`).
	const sheet = lazySheet('leave', () => import('$lib/components/enc/sheet/Confirm.svelte'));
	const c = t.confirm.leave;
	let open = $state(false);

	async function ask(): Promise<void> {
		// A chunk that didn't load (null) has shown its toast; the confirm stays shut.
		if (await sheet.load()) open = true;
	}

	async function leave(): Promise<void> {
		// D-35 Leave; the old /api/leave is gone.
		const res = await api.post('/api/room/leave');
		if (!res.ok) throw res;
		// AR-30: the room is behind them; Back never reaches /you with it again (the guard sends it to /join).
		await finishMoment('/join');
	}

	// D-32 `?state=confirm-leave` (01 §7.1): the parity pair opens the confirm on load.
	onMount(() => {
		if (page.url.searchParams.get('state')?.split(',').includes('confirm-leave')) void ask();
	});
</script>

<main data-stand-in="you">
	<h1>{t.nav.you}</h1>
	<a href={resolve('/turn')}>{t.nowbar.youreNext}</a>
	<Button variant="secondary" size="tap" onclick={() => openDrawer('line')}>{t.nowbar.lineAndControls}</Button>
	<Button variant="quiet" size="action" onclick={ask} data-open="leave">{t.you.home.leave}</Button>
</main>

{#if sheet.component && open}
	<sheet.component
		bind:open={open}
		title={c.title}
		body={c.body}
		confirmLabel={c.yes}
		icon={Close}
		offline={party.connection !== 'online'}
		onconfirm={leave}
		oncancel={() => {}}
	/>
{/if}
