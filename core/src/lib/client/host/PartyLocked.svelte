<!-- C-24 on the party: the one locked sheet, mounted in the (client) layout and opened by `openLocked(control)` from
  any locked control or a refused op. Its module loads when first opened (AR-08). Ask {host} sends D-40's ask for
  this control; a second ask inside 2 min is a 429 cooldown, shown as the same toast. -->
<script module lang="ts">
	// vite.config.ts `define`: true in dev and fixture builds only.
	declare const __ENCORE_FIXTURES__: boolean | undefined;
</script>

<script lang="ts">
	import type { RoomControl } from '$lib/contract';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { api } from '$lib/party/api';
	import { toast } from '$lib/components/enc/toast/toast';
	import { lazySheet } from '$lib/client/shell/lazy-sheet.svelte';
	import { lockViewOf } from './lock';
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { lockedSheet, openLocked } from './locked.svelte';

	// D-32 `?state=locked-skip|host-quiet`: a fixture build opens Skip's sheet on load, for C-24's parity pairs.
	let asked = typeof __ENCORE_FIXTURES__ !== 'undefined' && __ENCORE_FIXTURES__;
	afterNavigate(() => {
		if (!asked) return;
		asked = false;
		const states = page.url.searchParams.get('state')?.split(',') ?? [];
		if (states.includes('locked-skip') || states.includes('host-quiet')) setTimeout(() => openLocked('skip'));
	});

	const sheet = lazySheet('locked', () => import('./LockedSheet.svelte'));
	const control = $derived(lockedSheet.control);
	$effect(() => {
		if (control) void sheet.load();
	});

	// The quiet host's minutes, re-read every 15 s while the sheet shows (C-24 §7), on core's clock: `opensAt` is core's,
	// so a phone whose own clock is off reads the Now card's number here too (#3903).
	let nowMs = $state(party.serverNow());
	$effect(() => {
		if (!control) return;
		nowMs = party.serverNow();
		const id = setInterval(() => (nowMs = party.serverNow()), 15_000);
		return () => clearInterval(id);
	});
	const lock = $derived(lockViewOf(party.room?.host ?? null, (id) => party.personView(id), nowMs));
	// The last control stays rendered while the sheet closes, so it can hand focus back to its opener (C-SHT-02).
	let last = $state<RoomControl | null>(null);
	$effect(() => {
		if (control) last = control;
	});
	// C-24 §5 Refused (#4942): a refusal can beat its `me.patch` here, so the sheet stays locked until the live
	// capability is locked too; from then on it follows it (the host unlocking shows the open view).
	const live = $derived(!!last && party.me?.capabilities[last] === 'locked');
	$effect(() => {
		if (live) lockedSheet.told = false;
	});
	const locked = $derived(live || (!!last && lockedSheet.told));

	const close = () => (lockedSheet.control = null);
	async function ask(): Promise<void> {
		const c = control;
		if (!c || !lock) return;
		close();
		const res = await api.post('/api/room/host/ask', { control: c });
		if (!res.ok && res.code !== 'cooldown') return void toast.fail(t.state.couldntSave);
		const me = (party.me && party.people.get(party.me.singerId)?.firstName) || t.state.someone;
		toast.info(t.toast.host.asked(lock.by.firstName, me, t.room.hostCard.what(c)));
	}
</script>

{#if sheet.component && last}
	<sheet.component
		open={!!control}
		control={last}
		lock={lock}
		locked={locked}
		onask={() => void ask()}
		onclose={close}
	/>
{/if}
