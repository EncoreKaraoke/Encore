<!-- H-05 §3-§6: the drawer's Room › row and the Room sheet over the drawer, wired to the party store. The sheet is a
  shallow `/now` entry (`page.state.sheet === 'room'`); its rows leave for /room and /room/host, replacing the
  drawer's entry; End the night is H-09's confirm and its 1-minute Undo. The host row, when you're not the host,
  puts C-22 Take host in the sheet's place on its entry (C-22 §1); `PartyTakeHost` in the layout shows it.
  shortcut: /room and /room/host are H-04's and C-22/C-23's screens; until they land the rows lead nowhere new. -->
<script lang="ts">
	import { page } from '$app/state';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { openLocked } from '$lib/client/host/locked.svelte';
	import { endNight, lastSong } from '$lib/client/room/end-night';
	import { closeRoomSheet, leaveDrawer, onNowPage, openRoomSheet, roomSheetTo } from '$lib/client/shell/history.svelte';
	import { toFixOf } from '$lib/client/nowbar/from-party';
	import { device } from '$lib/client/device.svelte';
	import { hostStateOf } from './controls';
	import { liveHost } from '$lib/client/room/host-now.svelte';
	import { lazySheet } from '$lib/client/shell/lazy-sheet.svelte';
	import RoomRow from './RoomRow.svelte';

	/** `false`: the sheet alone, which the layout draws over the page while the wide panel is closed. */
	let { row = true }: { row?: boolean } = $props();

	// AR-08: the sheet's module loads the first time it opens, so the layout's chunk doesn't carry it.
	const roomSheet = lazySheet('room', () => import('./RoomSheet.svelte'));

	const meId = $derived(party.me?.singerId);
	const host = $derived(party.room?.host ?? null);
	const hostName = $derived((host && party.people.get(host.by.singerId)?.firstName) || t.singer.host);
	// The host row reads the host as it stands now: a quiet host's locks lift at `opensAt` (#5018).
	const hostLive = liveHost();
	const who = $derived(hostStateOf(hostLive.current, meId, () => hostName));
	const warnCount = $derived(toFixOf(party.room, device.hiddenOn(party.room?.nightId)));
	const locks = $derived(hostLive.current?.locks.length ?? 0);
	const endLock = $derived.by(() => {
		if (party.me?.capabilities.night !== 'locked' || !host) return null;
		const by = party.personView(host.by.singerId);
		return by ? { by } : null;
	});
	const open = $derived(page.state.sheet === 'room');
	$effect(() => {
		if (open) void roomSheet.load();
	});

	function navigate(e: MouseEvent): void {
		const href = (e.currentTarget as HTMLAnchorElement | null)?.getAttribute('href');
		if (!href) return;
		e.preventDefault();
		void leaveDrawer(href);
	}
</script>

{#if row}
	<div data-region="room-row">
		<RoomRow isHost={who.kind === 'me'} warnCount={warnCount} onopen={openRoomSheet} />
	</div>
{/if}

{#if roomSheet.component}
	<roomSheet.component
		open={open}
		host={who}
		locks={locks}
		warnCount={warnCount}
		endLock={endLock}
		waiting={party.lineOrder.length}
		offline={party.connection !== 'online'}
		onback={closeRoomSheet}
		backLabel={row && (page.state.drawer || !onNowPage()) ? t.room.sheet.back : t.state.close}
		onclose={closeRoomSheet}
		onendnight={endNight}
		onlastsong={lastSong}
		onlocked={() => openLocked('night')}
		onnavigate={navigate}
		ontakehost={() => roomSheetTo('take-host')}
	/>
{/if}
