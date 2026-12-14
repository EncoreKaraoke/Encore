<!-- C-25 Become host? (C9 ResponsiveSheet): the invitee accepts or declines the host's hand-over before it expires.
  × closes without answering (the invite stays, the Now bar's dot says so). Not optimistic: Accept loads until the
  server answers; a 410 shows the Expired view; an invite the host voided closes with "{name}'s host invite
  expired." The countdown is not announced each second, once at 30 s left. `PartyBecomeHost` opens it from
  `MeView.hostInvite`. -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { t } from '$lib/copy';
	import type { PersonView } from '$lib/party/types';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import SingerChip from '$lib/components/enc/singer/SingerChip.svelte';
	import { Button } from '$lib/components/ui/button';
	import { toast } from '$lib/components/enc/toast/toast';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Host from '$lib/components/enc/icons/Host.svelte';
	import Lock from '$lib/components/enc/icons/Lock.svelte';
	import CountdownChip from '$lib/components/enc/disclosure/CountdownChip.svelte';
	import SumRows from './SumRows.svelte';
	import { answerInvite, inviteLeftSec, type InviteOutcome } from './become-host';

	interface Props {
		open: boolean;
		invite: { id: string; expiresAt: string };
		/** The inviter: the host, or, in a room with none, whoever sent it (C-11 Make host). */
		from: PersonView;
		/** The room has no host, so No thanks doesn't say the inviter still is one. */
		hostless?: boolean;
		/** The host's locks, Lock everything counted as every room control. */
		locks: number;
		offline: boolean;
		/** Closed without answering: the invite stays valid. */
		onclose: () => void;
		/** Answered, voided or acknowledged as expired: the invite is done on this phone. */
		ondone: () => void;
		/** The Accept toast's Host controls. */
		onhostcontrols: () => void;
		/** The answer, swappable so the gallery shows the flow without a box. */
		answer?: (id: string, a: 'accept' | 'decline') => Promise<InviteOutcome>;
		/** Core's clock (`party.serverNow()`, #3744), swappable for the gallery's expired state and tests. */
		now?: () => number;
	}
	let {
		open = $bindable(),
		invite,
		from,
		hostless = false,
		locks,
		offline,
		onclose,
		ondone,
		onhostcontrols,
		answer = answerInvite,
		now = Date.now
	}: Props = $props();

	const k = t.host.invite;
	let nowMs = $state(Date.now());
	/** How far `now` (core's clock) runs from the page's. */
	let skewMs = $state(0);
	let pending = $state<'accept' | 'decline' | null>(null);
	let refused = $state(false);
	const read = () => {
		nowMs = now();
		skewMs = nowMs - Date.now();
	};
	onMount(() => {
		read();
		const tick = setInterval(read, 1000);
		return () => clearInterval(tick);
	});

	const left = $derived(inviteLeftSec(invite.expiresAt, nowMs));
	const expired = $derived(refused || left === 0);
	// The chip counts on the page's clock, so its end is the invite's on `now` (core's) moved onto the page's.
	const chipAt = $derived(Date.parse(invite.expiresAt) - skewMs);
	// One polite announcement at 30 s left (C-25 §6), not one a second.
	const thirty = $derived(!expired && left <= 30 ? k.thirty(from.firstName) : '');
	const rows = $derived([
		{ icon: Lock, lead: locks ? k.locked(from.firstName, locks) : t.host.take.nothingLocked, text: '' }
	]);

	function finish(): void {
		open = false;
		ondone();
	}

	async function run(a: 'accept' | 'decline'): Promise<void> {
		if (pending || offline) return;
		pending = a;
		const out = await answer(invite.id, a);
		pending = null;
		const name = from.firstName;
		if (out.kind === 'expired') {
			refused = true;
			return;
		}
		if (out.kind === 'failed') return void toast.fail(t.state.couldntSave);
		if (out.kind === 'accepted')
			toast.action(t.toast.host.youAreNow(name), { label: t.host.ctl.title, onaction: onhostcontrols });
		else if (out.kind === 'declined') toast.info(hostless ? t.toast.host.toldNoOpen(name) : t.toast.host.toldNo(name));
		else toast.info(t.toast.host.inviteExpired(name));
		finish();
	}

	function close(): void {
		if (expired) return finish();
		open = false;
		onclose();
	}
</script>

<ResponsiveSheet
	bind:open={open}
	title={expired ? k.expiredTitle : k.title}
	size="auto"
	onclose={close}
	aria-description={expired ? undefined : k.question(from.firstName)}
	data-region="become-host"
	data-view={expired ? 'expired' : 'invite'}
>
	<!-- R5-66: no subtitle or question line (the title, the chip and the time say it). R5-67: Expired has no body, so
	  the sheet's own goes empty and drops out (ResponsiveSheet, #3700). -->
	{#if !expired}
		<div class="body" data-region="become-host-body">
			<!-- Lean §3.6a.4: the time left is the kit's countdown chip beside the inviter's chip, not a sentence. -->
			<div class="chiprow">
				<SingerChip person={from} size="lg" showHost /><CountdownChip expiresAt={chipAt} />
			</div>
			<SumRows rows={rows} />
			<!-- Mounted with the invite, before its one line at 30 s left arrives. -->
			<p class="sr" aria-live="polite">{thirty}</p>
		</div>
	{/if}
	{#snippet footer()}
		<div class="actions" data-region="become-host-actions">
			{#if expired}
				<Button variant="primary" size="action" block onclick={finish} data-ok
					><Check aria-hidden="true" />{t.state.ok}</Button
				>
			{:else}
				<Button
					variant="primary"
					size="action"
					block
					loading={pending === 'accept'}
					loadingLabel={k.accept}
					disabled={offline}
					disabledReason={offline ? t.state.conn.chip : undefined}
					onclick={() => run('accept')}
					data-accept
				>
					<Host aria-hidden="true" />{k.accept}
				</Button>
				<Button
					variant="quiet"
					size="action"
					block
					disabled={offline}
					disabledReason={offline ? t.state.conn.chip : undefined}
					reasonToast
					aria-disabled={offline || pending !== null || undefined}
					onclick={() => run('decline')}
					data-no-thanks
				>
					{k.noThanks}
				</Button>
			{/if}
		</div>
	{/snippet}
</ResponsiveSheet>

<style>
	/* The prototype's `.sbody` gap. */
	.body {
		display: grid;
		gap: var(--enc-space-base);
	}
	p {
		margin: 0;
		color: var(--enc-color-text-secondary);
		text-wrap: pretty;
	}
	/* The prototype's `.chiprow`. */
	.chiprow {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-xs);
	}
	.sr {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
	.actions {
		display: grid;
		gap: var(--enc-space-xs);
	}
</style>
