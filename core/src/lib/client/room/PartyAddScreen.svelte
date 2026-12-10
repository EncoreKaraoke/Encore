<!-- C-09 on the party: Add a screen, open while the shallow entry says `sheet: 'add-screen'` (AR-32; C-08 opens it with
  `openAddScreen()`, a cold `/room/screens/add` in place). Mounted in the (client) layout, so the sheet sits over the
  whole page; its module loads when first opened (AR-08). It fetches the invite (D-41) once online and again as it
  expires, and a screen that wasn't there when it opened is the success. With `screens` locked it hands over to C-24. -->
<script lang="ts">
	import { untrack } from 'svelte';
	import { page } from '$app/state';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { api } from '$lib/party/api';
	import type { ScreenInvite } from '$lib/contract/screens';
	import { toast } from '$lib/components/enc/toast/toast';
	import { closeOverlay, closeSheetTo } from '$lib/client/shell/history.svelte';
	import { lazySheet } from '$lib/client/shell/lazy-sheet.svelte';
	import { openLocked } from '$lib/client/host/locked.svelte';
	import { baselineOf, joinBad, newScreenOf, refetchInMs, type Baseline } from './add-screen';

	const sheet = lazySheet('add-screen', () => import('./AddScreenSheet.svelte'));
	const open = $derived(page.state.sheet === 'add-screen');
	const online = $derived(party.connection === 'online');
	const locked = $derived(party.me?.capabilities.screens === 'locked');

	let invite = $state<ScreenInvite | null>(null);
	let failed = $state(false);
	// The screens there when the sheet opened, or at the last whole snapshot: any other is the one that joined (§11).
	let before = $state<Baseline | null>(null);
	let refetch: ReturnType<typeof setTimeout> | undefined;

	async function fetchInvite(): Promise<void> {
		const res = await api.post<ScreenInvite>('/api/room/screens/invite', {});
		if (!open) return;
		if (!res.ok) {
			if (res.code === 'locked') openLocked('screens');
			// Each fetch is at the code's expiry (or before there is one), so the old code is dead: drop it for the
			// error and its Try again, not a QR no TV can use (#4938).
			invite = null;
			failed = true;
			return;
		}
		invite = res.data;
		failed = false;
		clearTimeout(refetch);
		refetch = setTimeout(() => void fetchInvite(), refetchInMs(res.data, Date.now()));
	}

	// Over Screens (C-08's button, or a cold `/room/screens/add`), closing lands on Screens, whose entry it is.
	const overScreens = $derived(page.route.id?.startsWith('/(client)/room/screens') ?? false);
	const close = (): void => void (overScreens ? closeSheetTo('/room/screens') : closeOverlay());

	$effect(() => {
		if (!open) return;
		// C-24 instead (§5 Error locked): the sheet never shows.
		if (locked) {
			close();
			openLocked('screens');
			return;
		}
		void sheet.load();
	});
	// Each open starts fresh: a new set of screens to compare with, and a code fetched once online.
	$effect(() => {
		if (!open || locked) {
			clearTimeout(refetch);
			return;
		}
		// Once the room is in: a cold `/room/screens/add` opens before the snapshot, whose screens aren't new, and a later
		// snapshot (a resync, another room) replaces the room rather than adding a screen (#3031).
		const room = party.room;
		const snapshots = party.snapshots;
		if (room)
			before = baselineOf(
				untrack(() => before),
				snapshots,
				untrack(() => room.screens)
			);
		// After a refusal the sheet says so and waits for Try again: a room change doesn't post again (#5021).
		if (online && !invite && !failed) void fetchInvite();
	});
	$effect(() => {
		if (open) return;
		invite = null;
		failed = false;
		before = null;
	});

	const joined = $derived(before && party.room ? newScreenOf(before.ids, party.room.screens) : null);
	const admin = $derived(party.room?.boxAdmin?.firstName);

	async function ask(): Promise<void> {
		const res = await api.post('/api/room/checks/join/ask', {});
		// `stale`: the check is already ready, so there is nothing to ask about, not a failed save (#5036).
		if (!res.ok && res.code === 'stale') return void toast.info(t.toast.check.ready(t.room.check.join.name));
		if (!res.ok) return void toast.fail(t.state.couldntSave);
		toast.info(t.toast.check.asked(t.box.adminWho(admin), admin));
	}
</script>

{#if sheet.component}
	<sheet.component
		open={open && !locked}
		invite={invite}
		failed={failed}
		joined={joined}
		joinBad={joinBad(party.room?.checks ?? [])}
		admin={admin}
		offline={!online}
		onclose={close}
		onretry={() => void fetchInvite()}
		onask={() => void ask()}
	/>
{/if}
