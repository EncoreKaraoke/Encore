<!-- C-25 on the party: opens the Become host? sheet for `MeView.hostInvite`, which the snapshot and `me.patch` carry
  (D-40), so a reload reopens it with the time left (AR-04). In the (client) layout only, so an invite that arrives
  during your turn waits for a (client) page (R4A-21). A newer invite replaces the older. × keeps the invite (the
  Now bar's dot says so); one that runs out while closed toasts "{name}'s host invite expired."; one the host
  cancels, or that is answered on another phone, closes with no toast, open or closed. shortcut: the dot's drawer row that reopens it is G-20's drawer, and Host controls
  is /room/host (C-23, #2066). -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import type { MyHostInvite } from '$lib/party/phone-view';
	import { toast } from '$lib/components/enc/toast/toast';
	import { lazySheet } from '$lib/client/shell/lazy-sheet.svelte';
	import { lockCount } from './take-host';
	import { closedInviteState, openInviteGone } from './become-host';

	// AR-08: the sheet's module loads only when an invite comes; an event sheet pushes no entry (AR-34).
	const sheet = lazySheet('become-host', () => import('./BecomeHostSheet.svelte'));

	// Invites this phone has finished with (answered, voided, acknowledged) or closed without answering.
	const done = new Set<string>();
	let closed = $state<MyHostInvite | null>(null);
	// The invite on screen: kept after the server clears it, so its Expired view can be acknowledged.
	let shown = $state<MyHostInvite | null>(null);
	let open = $state(false);

	const live = $derived(party.me?.hostInvite ?? null);
	/** This phone's singer is the host: an invite that goes then was accepted (here or on another phone), never expired. */
	const iAmHost = $derived(!!party.me && party.room?.host?.by.singerId === party.me.singerId);
	$effect(() => {
		const inv = live;
		if (inv && inv.id !== shown?.id && !done.has(inv.id) && inv.id !== closed?.id) {
			shown = inv;
			open = true;
			void sheet.load();
		} else if (!inv && shown && open && openInviteGone(shown.expiresAt, party.serverNow(), iAmHost) === 'gone') {
			// Cancelled by the host (or answered on another phone): close with no toast.
			open = false;
			shown = null;
		}
	});

	// An invite closed without answering: one toast when it really runs out; none when the host cancels it, it is
	// answered on another phone, or a newer one replaces it (the #2522 review).
	function settleClosed(): void {
		if (!closed) return;
		const state = closedInviteState(closed, live?.id ?? null, party.serverNow(), iAmHost);
		if (state === 'waiting') return;
		if (state === 'expired' && !done.has(closed.id))
			toast.info(t.toast.host.inviteExpired(nameOf(closed.from.singerId)));
		done.add(closed.id);
		closed = null;
	}
	$effect(() => {
		void live;
		settleClosed();
	});
	onMount(() => {
		const tick = setInterval(settleClosed, 1000);
		return () => clearInterval(tick);
	});

	// shortcut: not a route until C-23 (#2066), so resolve() can't type it yet.
	const HOST_CONTROLS = '/room/host';
	const nameOf = (id: string) => party.people.get(id)?.firstName ?? t.state.someone;
	const from = $derived(shown ? party.personView(shown.from.singerId) : null);
	const host = $derived(party.room?.host ?? null);
</script>

{#if shown && from && sheet.component}
	<sheet.component
		bind:open={open}
		invite={shown}
		from={from}
		hostless={!host}
		locks={host ? lockCount(host) : 0}
		offline={party.connection !== 'online'}
		onclose={() => {
			closed = shown;
			shown = null;
		}}
		ondone={() => {
			if (shown) done.add(shown.id);
			shown = null;
		}}
		onhostcontrols={() => void goto(HOST_CONTROLS)}
		now={() => party.serverNow()}
	/>
{/if}
