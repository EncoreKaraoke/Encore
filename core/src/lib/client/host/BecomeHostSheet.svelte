<!-- C-25 Become host? (C9 ResponsiveSheet): the invitee accepts or declines the host's hand-over before it expires.
  × closes without answering (the invite stays, the Now bar's dot says so). Not optimistic: Accept loads until the
  server answers; a 410 shows the Expired view; an invite the host voided closes with "{name}'s host invite
  expired." The countdown is not announced each second, once at 30 s left. `PartyBecomeHost` opens it from
  `MeView.hostInvite`. -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { t } from '$lib/copy';
	import { mmss } from '$lib/copy/format';
	import type { PersonView } from '$lib/party/types';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import SingerChip from '$lib/components/enc/singer/SingerChip.svelte';
	import { Button } from '$lib/components/ui/button';
	import { toast } from '$lib/components/enc/toast/toast';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Clock from '$lib/components/enc/icons/Clock.svelte';
	import Host from '$lib/components/enc/icons/Host.svelte';
	import Lock from '$lib/components/enc/icons/Lock.svelte';
	import Mic from '$lib/components/enc/icons/Mic.svelte';
	import SumRows from './SumRows.svelte';
	import { answerInvite, inviteLeftSec, type InviteOutcome } from './become-host';

	interface Props {
		open: boolean;
		invite: { id: string; expiresAt: string };
		/** The inviter, who is the host. */
		from: PersonView;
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
		/** The clock, swappable for the gallery's expired state and tests. */
		now?: () => number;
	}
	let {
		open = $bindable(),
		invite,
		from,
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
	let pending = $state<'accept' | 'decline' | null>(null);
	let refused = $state(false);
	onMount(() => {
		nowMs = now();
		const tick = setInterval(() => (nowMs = now()), 1000);
		return () => clearInterval(tick);
	});

	const left = $derived(inviteLeftSec(invite.expiresAt, nowMs));
	const expired = $derived(refused || left === 0);
	// One polite announcement at 30 s left (C-25 §6), not one a second.
	const thirty = $derived(!expired && left <= 30 ? k.thirty(from.firstName) : '');
	const rows = $derived([
		{ icon: Lock, ...(locks ? k.locked(from.firstName, locks) : k.nothingLocked) },
		{ icon: Mic, lead: '', text: k.still }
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
			toast.action(t.toast.host.youAreNow(name), { label: t.toast.host.controls, onaction: onhostcontrols });
		else if (out.kind === 'declined') toast.info(t.toast.host.toldNo(name));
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
	subtitle={expired ? undefined : k.from(from.firstName)}
	size="auto"
	onclose={close}
	data-region="become-host"
	data-view={expired ? 'expired' : 'invite'}
>
	<div class="body" data-region="become-host-body">
		{#if expired}
			{@const body = k.expiredBody(from.firstName)}
			<p class="warn"><Clock aria-hidden="true" /><span><b>{body.lead}</b>{body.text}</span></p>
		{:else}
			<div class="chip"><SingerChip person={from} size="lg" showHost /></div>
			<p class="question">{k.question(from.firstName)}</p>
			<SumRows rows={rows} />
			<p class="small">{k.expiresLead}<b class="num">{mmss(left)}</b>{k.expiresEnd}</p>
		{/if}
		<p class="sr" aria-live="polite">{thirty}</p>
	</div>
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
					disabledReason={offline ? t.state.offlineLine : undefined}
					onclick={() => run('accept')}
					data-accept
				>
					<Host aria-hidden="true" />{k.accept}
				</Button>
				<Button
					variant="quiet"
					size="action"
					block
					aria-disabled={offline || pending !== null}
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
	.question {
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-size: var(--enc-font-size-phone-title);
		line-height: var(--enc-font-line-height-snug);
		color: var(--enc-color-text-primary);
	}
	.small {
		font-size: var(--enc-font-size-phone-small);
	}
	.num {
		font-variant-numeric: tabular-nums;
		color: var(--enc-color-text-primary);
	}
	/* The warn plate (C-25 §3 Expired), as the prototype's .warnplate: the warn tint, dashed. */
	.warn {
		display: flex;
		align-items: flex-start;
		gap: var(--enc-space-sm);
		padding: var(--enc-space-md);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-status-warn-plate);
		border: var(--enc-border-line) dashed var(--enc-color-status-warn-fg);
		color: var(--enc-color-text-primary);
	}
	.warn :global(svg) {
		flex: none;
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		margin-top: var(--enc-space-3xs);
		color: var(--enc-color-status-warn-fg);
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
