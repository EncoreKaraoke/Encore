<!-- H-05 §3-§6: the drawer's Room › row and the Room sheet over the drawer, wired to the party store. The sheet is a
  shallow `/now` entry (`page.state.sheet === 'room'`); its rows leave for /room and /room/host, replacing the
  drawer's entry; End the night is H-09's confirm and its 1-minute Undo. The host row, when you're not the host,
  puts C-22 Take host in the sheet's place on its entry (C-22 §1); `PartyTakeHost` in the layout shows it.
  shortcut: /room and /room/host are H-04's and C-22/C-23's screens; until they land the rows lead nowhere new. -->
<script lang="ts">
	import { page } from '$app/state';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { api } from '$lib/party/api';
	import type { EndNightNow } from '$lib/contract/night';
	import { toast } from '$lib/components/enc/toast/toast';
	import { closeRoomSheet, leaveDrawer, openRoomSheet, roomSheetTo } from '$lib/client/shell/history.svelte';
	import { toFixOf } from '$lib/client/nowbar/from-party';
	import { hostStateOf } from './controls';
	import RoomRow from './RoomRow.svelte';
	import RoomSheet from './RoomSheet.svelte';

	const meId = $derived(party.me?.singerId);
	const host = $derived(party.room?.host ?? null);
	const hostName = $derived((host && party.people.get(host.by.singerId)?.firstName) || t.singer.host);
	const who = $derived(hostStateOf(host, meId, () => hostName));
	const warnCount = $derived(toFixOf(party.room));
	const locks = $derived(host ? host.locks.length : 0);
	const endLock = $derived.by(() => {
		if (party.me?.capabilities.night !== 'locked' || !host) return null;
		const by = party.personView(host.by.singerId);
		return by ? { by } : null;
	});
	const open = $derived(page.state.sheet === 'room');

	async function endNight(): Promise<void> {
		const res = await api.post<EndNightNow>('/api/room/night/end', { when: 'now' });
		if (!res.ok) throw { code: res.code };
		const myName = (meId && party.people.get(meId)?.firstName) || t.state.someone;
		toast.undo(
			t.toast.endNight,
			{ kind: 'local', run: () => void api.delete('/api/room/night/end') },
			{ tv: t.notice.endNight({ by: myName }), durationMs: Date.parse(res.data.undoUntil) - Date.now() }
		);
	}
	function navigate(e: MouseEvent): void {
		const href = (e.currentTarget as HTMLAnchorElement | null)?.getAttribute('href');
		if (!href) return;
		e.preventDefault();
		void leaveDrawer(href);
	}
</script>

<div data-region="room-row">
	<RoomRow isHost={who.kind === 'me'} warnCount={warnCount} onopen={openRoomSheet} />
</div>

<RoomSheet
	open={open}
	host={who}
	locks={locks}
	warnCount={warnCount}
	endLock={endLock}
	waiting={party.lineOrder.length}
	onback={closeRoomSheet}
	onclose={closeRoomSheet}
	onendnight={endNight}
	onlocked={() => toast.fail(t.host.locked.body(hostName))}
	onnavigate={navigate}
	ontakehost={() => roomSheetTo('take-host')}
/>
