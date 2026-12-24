<!-- C-09 on the party: Add a screen, open while the shallow entry says `sheet: 'add-screen'` (AR-32; People opens it
  with `openAddScreen()`). Mounted in the (client) layout, so the sheet sits over the whole page; its module loads when
  first opened (AR-08). The invite and the joined screen are AddScreenInvite's. With `screens` locked it hands over to
  C-24. Screens adds in its own row (ENC-NGSET-005). -->
<script lang="ts">
	import { page } from '$app/state';
	import { party } from '$lib/party/store.svelte';
	import { closeOverlay } from '$lib/client/shell/history.svelte';
	import { lazySheet } from '$lib/client/shell/lazy-sheet.svelte';
	import { openLocked } from '$lib/client/host/locked.svelte';
	import { AddScreenInvite } from './add-screen-invite.svelte';

	const sheet = lazySheet('add-screen', () => import('./AddScreenSheet.svelte'));
	const open = $derived(page.state.sheet === 'add-screen');
	const locked = $derived(party.me?.capabilities.screens === 'locked');
	const inv = new AddScreenInvite(() => open && !locked);

	$effect(() => {
		if (!open) return;
		// C-24 instead (§5 Error locked): the sheet never shows.
		if (locked) {
			closeOverlay();
			openLocked('screens');
			return;
		}
		void sheet.load();
	});
</script>

{#if sheet.component}
	<sheet.component
		open={open && !locked}
		invite={inv.invite}
		failed={inv.failed}
		joined={inv.joined}
		joinBad={inv.joinBad}
		admin={inv.admin}
		offline={party.connection !== 'online'}
		onclose={closeOverlay}
		onretry={() => void inv.fetch()}
		onask={() => void inv.ask()}
	/>
{/if}
