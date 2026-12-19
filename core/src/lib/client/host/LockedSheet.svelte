<!-- C-24 the locked sheet (02 §7 C17): "{Control} is locked", who locked it, a quiet host's countdown, Ask {host} and
  OK. If the lock lifts while it shows, it says the control is open, with OK only. An event sheet: no history entry,
  and Back closes it in place (AR-34). -->
<script lang="ts">
	import type { RoomControl } from '$lib/party/phone-view';
	import DotLine from '$lib/components/enc/DotLine.svelte';
	import { dots } from '$lib/copy/sep';
	import type { LockView } from '$lib/party/types';
	import { t } from '$lib/copy';
	import { Button } from '$lib/components/ui/button';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import { holdBack } from '$lib/components/enc/sheet/back-hold';
	import Clock from '$lib/components/enc/icons/Clock.svelte';
	import People from '$lib/components/enc/icons/People.svelte';

	interface Props {
		open: boolean;
		control: RoomControl;
		lock: LockView | null;
		/** The control is still locked for this phone (`capabilities[control] === 'locked'`). */
		locked: boolean;
		onask: () => void;
		onclose: () => void;
	}
	let { open, control, lock, locked, onask, onclose }: Props = $props();

	const l = t.host.locked;
	const label = $derived(t.host.control[control].label);
	const host = $derived(lock?.by.firstName ?? t.singer.host);
	$effect(() => {
		if (open) return holdBack(onclose);
	});
</script>

<ResponsiveSheet
	open={open}
	title={locked ? l.title(label) : l.openTitle(label)}
	size="auto"
	onclose={onclose}
	aria-description={locked ? l.by(host) : undefined}
	data-region="locked"
	data-locked={control}
>
	<!-- R5-68: no body line; Ask names who locked it, and screen readers hear "Locked by {host}". -->
	{#if locked}
		{#if lock?.away}
			{@const mins = l.quiet.mins(lock.away.opensInMin)}
			<p class="quiet">
				<Clock aria-hidden="true" /><span
					><DotLine text={dots(l.quiet.lead(host), l.quiet.unlocks + mins)} lead>
						{#snippet last()}{l.quiet.unlocks}<b class="num">{mins}</b>{/snippet}
					</DotLine></span
				>
			</p>
		{/if}
	{:else}
		<p>{lock ? l.openBody(host) : l.openNobody}</p>
	{/if}
	{#snippet footer()}
		{#if locked && lock}
			<Button variant="primary" size="action" block onclick={onask}
				><People aria-hidden="true" />{t.host.ask(host)}</Button
			>
		{/if}
		<Button variant="quiet" size="action" block onclick={onclose}>{t.state.ok}</Button>
	{/snippet}
</ResponsiveSheet>

<style>
	/* The prototype's `p`: no last word alone on its line. */
	p {
		margin: 0;
		color: var(--enc-color-text-secondary);
		text-wrap: pretty;
	}
	/* The prototype's .warnplate (app.js `#locked/quiet`): the warn tint, dashed. */
	.quiet {
		display: flex;
		align-items: flex-start;
		gap: var(--enc-space-sm);
		padding: var(--enc-space-md);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-status-warn-plate);
		border: var(--enc-border-line) dashed var(--enc-color-status-warn-fg);
		color: var(--enc-color-text-primary);
		/* A `div` in the prototype, so not the `p` rule's pretty wrap. */
		text-wrap: wrap;
	}
	.quiet :global(svg) {
		flex: none;
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		margin-top: var(--enc-space-3xs);
		color: var(--enc-color-status-warn-fg);
	}
</style>
