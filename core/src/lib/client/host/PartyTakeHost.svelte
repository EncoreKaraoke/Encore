<!-- C-22 on the party: Take host, opened by the Room sheet's host row in that sheet's place (C-22 §1), on the same
  shallow entry over the drawer. Mounted in the (client) layout, outside the drawer, so the sheet sits over the whole
  page; its module loads when first opened (AR-08). Not now goes back to the drawer, as the Room sheet does.
  shortcut: /room and /room/host are H-04's and C-23's screens (#2050, #2066); until they land those routes 404. -->
<script lang="ts">
	import { page } from '$app/state';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { closeRoomSheet, leaveDrawer } from '$lib/client/shell/history.svelte';
	import { lazySheet } from '$lib/client/shell/lazy-sheet.svelte';

	const sheet = lazySheet('take-host', () => import('./TakeHostSheet.svelte'));
	const open = $derived(page.state.sheet === 'take-host');
	$effect(() => {
		if (open) void sheet.load();
	});
	const HOST_CONTROLS = '/room/host';
</script>

{#if sheet.component}
	<sheet.component
		open={open}
		host={party.room?.host ?? null}
		meId={party.me?.singerId ?? null}
		nameOf={(id) => party.people.get(id)?.firstName ?? t.state.someone}
		graceMinutes={party.room?.settings.presenceGraceMinutes ?? 5}
		offline={party.connection !== 'online'}
		onclose={closeRoomSheet}
		ontook={() => void leaveDrawer(HOST_CONTROLS)}
		onopencontrols={() => void leaveDrawer(HOST_CONTROLS)}
		onundone={() => void leaveDrawer('/room')}
	/>
{/if}
