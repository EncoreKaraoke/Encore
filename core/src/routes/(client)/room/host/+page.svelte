<!-- C-23 Host controls (/room/host): your host status, Hand over host, Stop being host, Lock everything and the nine
  room-control switches, and a row into the line. Anyone else who reaches it sees who the host is (Ask), or that
  nobody is (Take host). Renders from the party store; switches are optimistic (C-SET-01), hand over and stop are not,
  and nothing is sent offline. A Room settings page: the body sits in RoomShell (head, split view, offline fieldset).
  See docs/FRONTEND.md#c-23-host-controls.
  shortcut: the split view's area list has no Host row until C-01 (#2050) adds it, so it lights Ready for tonight. -->
<script lang="ts">
	import { untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import RoomShell from '$lib/client/room/RoomShell.svelte';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import type { RoomControl } from '$lib/party/phone-view';
	import { closeOverlay, openDrawer, openSheet } from '$lib/client/shell/history.svelte';
	import { pressOnLoad } from '$lib/client/shell/press-on-load.svelte';
	import { toast } from '$lib/components/enc/toast/toast';
	import { Button } from '$lib/components/ui/button';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import Clock from '$lib/components/enc/icons/Clock.svelte';
	import Close from '$lib/components/enc/icons/Close.svelte';
	import Host from '$lib/components/enc/icons/Host.svelte';
	import People from '$lib/components/enc/icons/People.svelte';
	import Queue from '$lib/components/enc/icons/Queue.svelte';
	import LockPlate from '$lib/client/host/LockPlate.svelte';
	import PersonPick from '$lib/client/host/PersonPick.svelte';
	import StatusPlate from '$lib/client/host/StatusPlate.svelte';
	import { HAND_OVER_SHEET } from '$lib/client/host/invite-answer';
	import { askHost, lockCount, sinceTime, takeHostView } from '$lib/client/host/take-host';
	import {
		LOCK_ORDER,
		cancelInvite,
		handOver,
		putLocks,
		restoreHost,
		stopHost,
		withLock
	} from '$lib/client/host/host-controls';

	const k = t.host.ctl;
	const host = $derived(party.room?.host ?? null);
	const meId = $derived(party.me?.singerId ?? null);
	const view = $derived(takeHostView(host, meId));
	const offline = $derived(party.connection !== 'online');
	const nameOf = (id: string) => party.people.get(id)?.firstName ?? t.state.someone;
	const me = $derived(nameOf(meId ?? ''));
	const hostName = $derived(nameOf(host?.by.singerId ?? ''));
	const invite = $derived(view === 'you' ? (host?.invite ?? null) : null);
	// Nothing here is queued, so the short line (#5127).
	const offlineReason = $derived(offline ? t.state.conn.chip : undefined);
	const fail = () => toast.fail(t.state.couldntSave);

	// The switches: each tap sends the whole state built on the last one sent, so quick taps on two rows both count
	// before the room.patch comes back (C-23 §11).
	// A save's answer stands in for the room until its room.patch lands, so a tap in between (Lock everything) builds
	// on it rather than on locks that are still stale (#2676).
	let sent = $state<RoomControl[] | null>(null);
	let seq = 0;
	let inFlight = 0;
	let announce = $state('');
	$effect(() => {
		void host?.locks;
		untrack(() => {
			if (inFlight === 0) sent = null;
		});
	});
	async function setLock(c: RoomControl, on: boolean): Promise<void> {
		if (!host) return;
		const mine = ++seq;
		const next = withLock(sent ?? host.locks, c, on);
		sent = next;
		inFlight++;
		try {
			const saved = await putLocks(next, host.all);
			if (mine === seq) sent = saved.locks;
			// The row's own name ("Editing the line"), not the control's ("The line"), so it reads as the row did.
			const label = k.lockLabel(c) ?? t.host.control[c].label;
			announce = on ? k.announceLocked(label) : k.announceUnlocked(label);
		} catch (e) {
			if (mine === seq) sent = null;
			throw e;
		} finally {
			inFlight--;
		}
	}
	async function setAll(on: boolean): Promise<void> {
		if (!host) return;
		const wasAll = host.all;
		// Undo flips only Lock everything back, over the single locks as they are when it runs (D-40), so one toggled
		// inside the window stays; `sent` covers a save whose room.patch hasn't landed yet (#2676).
		const saved = await putLocks(sent ?? host.locks, on);
		toast.undo(on ? t.toast.host.allOn : t.toast.host.allOff, {
			kind: 'local',
			run: () => void putLocks(sent ?? host?.locks ?? saved.locks, wasAll).catch(fail)
		});
	}
	const locked = (c: RoomControl) => !!host && (host.all || (sent ?? host.locks).includes(c));

	// Hand over host: a shallow entry with no URL of its own (AR-32); Back closes it.
	const handOpen = $derived(page.state.sheet === HAND_OVER_SHEET);
	// C-23: those here, minus you (app.js:1226); a phone that's away isn't here, so it can't answer the invite.
	const candidates = $derived(
		party.here
			.filter((p) => p.singerId !== meId)
			.flatMap((p) => party.personView(p.singerId) ?? [])
			.filter((v) => !v.away)
	);
	let picking = $state(false);
	async function pick(id: string): Promise<void> {
		if (picking || offline) return;
		picking = true;
		const sentTo = await handOver(id);
		picking = false;
		if (sentTo === 'gone') {
			toast.info(t.toast.host.expired(nameOf(id)));
			return closeOverlay();
		}
		if (!sentTo) return fail();
		toast.info(t.toast.host.inviteSent(nameOf(id)));
		closeOverlay();
	}
	// One DELETE per invite: a second tap's 410 would say Couldn't save after the cancelled toast.
	let cancelling = false;
	async function cancel(): Promise<void> {
		if (!invite || cancelling) return;
		const name = nameOf(invite.to.singerId);
		cancelling = true;
		const ok = await cancelInvite(invite.id);
		cancelling = false;
		if (ok) toast.info(t.toast.host.inviteCancelled(name));
		else fail();
	}

	// An invite this phone sent, until the room's host changes: then whether the invitee took it (C-23 §7).
	let waitingFor = $state<string | null>(null);
	$effect(() => {
		const h = host;
		untrack(() => {
			if (h && h.by.singerId === meId) waitingFor = h.invite?.to.singerId ?? null;
			else if (waitingFor && h?.by.singerId === waitingFor) {
				toast.info(t.toast.host.accepted(nameOf(waitingFor)));
				waitingFor = null;
			} else waitingFor = null;
		});
	});

	// Stop being host: the confirm's yes, then /room in this entry's place, so Back never reopens Host controls as the
	// host (C-23 §6). Its Undo puts back the same locks within 5 s (D-40).
	async function stop(): Promise<void> {
		if (!host) return;
		const restore = await stopHost(host);
		if (!restore) throw new Error('stop');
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

	// The parity pairs' `?state=hand-over` and `confirm-stophost` press Hand over host and Stop being host on load, once
	// this phone is host: opened from onMount, before the room was in, the sheet never showed.
	pressOnLoad('hand-over', '[data-region="host-actions"] a[href]', () => view === 'you');
	pressOnLoad('confirm-stophost', '[data-region="host-actions"] button[aria-haspopup="dialog"]', () => view === 'you');
</script>

<!-- R5-59: no HOST badge in the title; the status plate says it. -->
<RoomShell title={k.title} back="/room" control={null} screen="C-23">
	{#if view === 'you' && host}
		<section class="col" data-region="host-status">
			<StatusPlate
				tone="ok"
				icon={Host}
				lead={k.youAre(sinceTime(host.since)).lead}
				text={k.youAre(sinceTime(host.since)).text +
					(lockCount(host) ? k.nLocked(lockCount(host), LOCK_ORDER.length) : k.nothingLocked)}
			/>
			{#if invite}
				<StatusPlate
					tone="warn"
					icon={Clock}
					lead={k.pending(nameOf(invite.to.singerId)).lead}
					text={k.pending(nameOf(invite.to.singerId)).text}
					id="host-pending"
					data-region="host-pending"
				>
					{#snippet action()}
						<Button variant="quiet" size="mini" disabled={offline} onclick={cancel} data-cancel-invite>
							{t.state.cancel}
						</Button>
					{/snippet}
				</StatusPlate>
			{/if}
		</section>

		<section data-region="host-actions">
			<SettingsGroup title={t.singer.host}>
				<SettingsRow
					label={t.host.hand.title}
					icon={People}
					control={{
						kind: 'navigate',
						href: resolve('/room/host'),
						onnavigate: (e) => {
							e.preventDefault();
							openSheet('', HAND_OVER_SHEET);
						}
					}}
					disabled={!!invite || !candidates.length}
					describedBy={invite ? 'host-pending' : undefined}
					disabledReason={offlineReason ?? (candidates.length ? undefined : k.handNobody)}
				/>
				<SettingsRow
					label={t.confirm.stopHost.yes}
					icon={Close}
					control={{
						kind: 'destructive',
						confirm: {
							title: t.confirm.stopHost.title,
							body: t.confirm.stopHost.body,
							confirmLabel: t.confirm.stopHost.yes,
							icon: Close,
							danger: true,
							offline,
							onconfirm: stop
						}
					}}
					disabledReason={offlineReason}
				/>
			</SettingsGroup>
		</section>

		<section data-region="host-locks">
			<SettingsGroup title={k.groupLocks} info={k.locksNote(me)}>
				<SettingsRow
					label={k.allLabel}
					control={{ kind: 'toggle', checked: host.all, onchange: setAll }}
					disabledReason={offlineReason}
				/>
				<!-- Lean: under Lock everything a row is on and disabled, with no helper. -->
				{#each LOCK_ORDER as c (c)}
					<SettingsRow
						label={k.lockLabel(c) ?? t.host.control[c].label}
						control={{ kind: 'toggle', checked: locked(c), onchange: (v) => setLock(c, v) }}
						disabled={host.all}
						disabledReason={offlineReason}
					/>
				{/each}
			</SettingsGroup>
			<p class="vh" role="status">{announce}</p>
		</section>

		<section data-region="host-line">
			<SettingsGroup title={t.host.control.line.label}>
				<!-- #4654: under "The line", the row is its count, not a second "The line". -->
				<SettingsRow
					label={k.waiting(party.lineOrder.length)}
					icon={Queue}
					control={{
						kind: 'navigate',
						href: '/line',
						onnavigate: (e) => {
							e.preventDefault();
							openDrawer('line');
						}
					}}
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

{#if view === 'you'}
	<ResponsiveSheet open={handOpen} title={t.host.hand.title} size="tall" onclose={closeOverlay} data-region="hand-over">
		<ul class="picks" role="list">
			{#each candidates as p (p.id)}
				<li><PersonPick person={p} here={p.here} disabled={picking || offline} onpick={pick} /></li>
			{/each}
		</ul>
	</ResponsiveSheet>
{/if}

<style>
	.col {
		display: grid;
		gap: var(--enc-space-lg);
	}
	/* The prototype's `.whoq`. */
	.picks {
		display: grid;
		gap: var(--enc-space-2xs);
		margin: 0;
		padding: 0;
		list-style: none;
	}
</style>
