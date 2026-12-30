<!-- ENC-NGSET-008 Who can do what (/room/host; settings.md §1 host, NG-073), pushed from Room settings' Who can do
  what row, the host's only. Seven Anyone / Host rows over the ten room controls (WHO_ROWS; Change settings holds four),
  then Stop being host asked in its row. Lock everything lives on Room settings: under it every row reads Host, and a
  row set to Anyone turns it off (AT-SET-22). The rows are optimistic (C-SET-01); Stop is not, and nothing is sent
  offline. Anyone else who reaches it by URL sees who the host is (Ask), or that nobody is (Take host). A Room settings
  page: the body sits in RoomShell (head, offline fieldset). No sheet or alert opens here but C-22's Take host.
  See docs/FRONTEND.md#c-23-host-controls. -->
<script lang="ts">
	import { untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import RoomShell from '$lib/client/room/RoomShell.svelte';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import type { HostState } from '$lib/party/phone-view';
	import { openSheet } from '$lib/client/shell/history.svelte';
	import { pressOnLoad } from '$lib/client/shell/press-on-load.svelte';
	import { toast } from '$lib/components/enc/toast/toast';
	import { Button } from '$lib/components/ui/button';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import SettingsConfirmRow from '$lib/components/enc/settings/SettingsConfirmRow.svelte';
	import Host from '$lib/components/enc/icons/Host.svelte';
	import LockPlate from '$lib/client/host/LockPlate.svelte';
	import StatusPlate from '$lib/client/host/StatusPlate.svelte';
	import { askHost, takeHostView } from '$lib/client/host/take-host';
	import { WHO_ROWS, putLocks, restoreHost, rowLock, stopHost } from '$lib/client/host/host-controls';

	type Row = (typeof WHO_ROWS)[number];

	const k = t.host.ctl;
	const host = $derived(party.room?.host ?? null);
	const meId = $derived(party.me?.singerId ?? null);
	const view = $derived(takeHostView(host, meId));
	const offline = $derived(party.connection !== 'online');
	const nameOf = (id: string) => party.people.get(id)?.firstName ?? t.state.someone;
	const me = $derived(nameOf(meId ?? ''));
	const hostName = $derived(nameOf(host?.by.singerId ?? ''));
	// Nothing here is queued, so the short line (#5127).
	const offlineReason = $derived(offline ? t.state.conn.chip : undefined);
	const fail = () => toast.fail(t.state.couldntSave);

	// Each tap sends the whole state built on the last one sent, so quick taps on two rows both count before the
	// room.patch comes back (C-23 §11); a save's answer stands in for the room until its room.patch lands (#2676).
	let sent = $state<Pick<HostState, 'locks' | 'all'> | null>(null);
	let seq = 0;
	let inFlight = 0;
	let announce = $state('');
	$effect(() => {
		void host?.locks;
		void host?.all;
		untrack(() => {
			if (inFlight === 0) sent = null;
		});
	});
	const now = $derived(sent ?? host);
	const label = (r: Row) => k.whoLabel(r.id) ?? t.host.control[r.id].label;
	const isHost = (r: Row) => !!now && (now.all || r.controls.some((c) => now.locks.includes(c)));
	async function setRow(r: Row, on: boolean): Promise<void> {
		if (!now) return;
		const mine = ++seq;
		const next = rowLock(now, r.controls, on);
		sent = next;
		inFlight++;
		try {
			const saved = await putLocks(next.locks, next.all);
			if (mine === seq) sent = { locks: saved.locks, all: saved.all };
			announce = on ? k.announceLocked(label(r)) : k.announceUnlocked(label(r));
		} catch (e) {
			if (mine === seq) sent = null;
			throw e;
		} finally {
			inFlight--;
		}
	}

	// Stop being host: asked in its row, then /room in this entry's place, so Back never reopens the page as the host
	// (C-23 §6). Its Undo puts back the same locks within 5 s (D-40).
	async function stop(): Promise<void> {
		if (!host || offline) return;
		const restore = await stopHost(host);
		if (!restore) return fail();
		toast.undo(t.toast.host.stopped, {
			kind: 'local',
			run: () => void restoreHost(restore).then((ok) => ok || fail())
		});
		await goto(resolve('/room'), { replaceState: true });
	}

	async function ask(): Promise<void> {
		const asked = await askHost();
		if (asked === 'busy') return;
		if (asked === 'failed') return fail();
		toast.info(t.toast.host.asked(hostName, me, t.host.take.beingHost));
	}

	// The parity pairs' `?state=confirm-stophost` asks Stop being host on load, once this phone is host.
	pressOnLoad('confirm-stophost', '[data-region="host-actions"] [data-confirm-row]', () => view === 'you');
</script>

<RoomShell title={t.room.hub.who} back="/room" control={null} screen="C-23" ownOffline>
	{#if view === 'you' && host}
		<section data-region="host-locks">
			<SettingsGroup flat>
				{#each WHO_ROWS as r (r.id)}
					<SettingsRow
						label={label(r)}
						control={{
							kind: 'segmented',
							value: isHost(r) ? 'host' : 'anyone',
							options: [
								{ value: 'anyone', label: t.room.areas.skipAnyone },
								{ value: 'host', label: t.singer.host }
							],
							onchange: (v) => setRow(r, v === 'host')
						}}
						disabledReason={offlineReason}
					/>
				{/each}
			</SettingsGroup>
			<p class="vh" role="status">{announce}</p>
		</section>

		<section data-region="host-actions">
			<SettingsGroup flat>
				<SettingsConfirmRow
					label={t.confirm.stopHost.yes}
					question={t.confirm.stopHost.title}
					keep={t.state.cancel}
					act={t.confirm.inRow.stopAct}
					offline={offline}
					onconfirm={stop}
				/>
			</SettingsGroup>
		</section>
	{:else if view === 'other'}
		<section class="col" data-region="host-status">
			<!-- Ask {host} is the plate's own button, as the prototype's (app.js:1208) and C-01's host card. -->
			<LockPlate lock={null} title={t.host.take.otherTitle(hostName)} body="">
				{#snippet action()}
					<Button variant="quiet" size="mini" disabled={offline} onclick={ask} data-ask>{t.host.ask(hostName)}</Button>
				{/snippet}
			</LockPlate>
		</section>
	{:else}
		<section class="col" data-region="host-status">
			<StatusPlate tone="hint" icon={Host} lead={k.nobody} text="" />
			<Button
				variant="primary"
				size="action"
				block
				disabled={offline}
				disabledReason={offlineReason}
				onclick={() => openSheet('', 'take-host')}
				data-take
			>
				<Host aria-hidden="true" />{t.host.take.yes}
			</Button>
		</section>
	{/if}
</RoomShell>

<style>
	.col {
		display: grid;
		gap: var(--enc-space-lg);
	}
	/* r6 spot-hostctl (#6350): on the canvas each Anyone | Host bar sits at its row's end, at least 8rem wide. */
	:global(.enc-canvas) [data-region='host-locks'] :global(.setr.stack) {
		flex-wrap: nowrap;
	}
	:global(.enc-canvas) [data-region='host-locks'] :global(.setr.stack > .end) {
		flex: none;
		min-width: 8rem;
		margin-left: auto;
	}
</style>
