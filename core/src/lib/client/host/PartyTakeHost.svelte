<!-- C-22 on the party: Take host, opened by the Room sheet's host row in that sheet's place (C-22 §1), on the same
  shallow entry over the drawer. Mounted in the (client) layout, outside the drawer, so the sheet sits over the whole
  page; its module loads when first opened (AR-08). Not now goes back to the drawer, as the Room sheet does; opened
  from C-23's Nobody is the host (no drawer under it), it closes its own entry.
  shortcut: /room is H-04's screen (#2050); until it lands that route 404s. -->
<script module lang="ts">
	// vite.config.ts `define`: true in dev and fixture builds only.
	declare const __ENCORE_FIXTURES__: boolean | undefined;
</script>

<script lang="ts">
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { closeOverlay, closeRoomSheet, goToPlace, leaveDrawer, openSheet } from '$lib/client/shell/history.svelte';
	import { lazySheet } from '$lib/client/shell/lazy-sheet.svelte';

	// D-32 `?state=take-host` (#2840): a fixture build opens the sheet over the page on load, for C-22's parity pairs.
	// A shallow state can't be written during hydration, which the first afterNavigate still runs inside: one task on.
	let asked = typeof __ENCORE_FIXTURES__ !== 'undefined' && __ENCORE_FIXTURES__;
	afterNavigate(() => {
		if (!asked) return;
		asked = false;
		if (page.url.searchParams.get('state')?.split(',').includes('take-host'))
			setTimeout(() => openSheet('', 'take-host'));
	});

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
		onclose={() => (page.state.drawer ? closeRoomSheet() : closeOverlay())}
		ontook={() => void leaveDrawer(HOST_CONTROLS)}
		onopencontrols={() => void leaveDrawer(HOST_CONTROLS)}
		onundone={() => void goToPlace('/room')}
	/>
{/if}
