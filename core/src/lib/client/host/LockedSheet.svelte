<!-- C-24 the locked sheet (02 §7 C17): "{Control} is locked", who locked it, a quiet host's countdown, Ask {host} and
  OK. If the lock lifts while it shows, it says the control is open, with OK only. An event sheet: no history entry,
  and Back closes it in place (AR-34). -->
<script lang="ts">
	import type { RoomControl } from '$lib/contract';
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
	data-region="locked"
	data-locked={control}
>
	{#if locked}
		<p>{l.body(host)}</p>
		{#if lock?.away}
			<p class="quiet"><Clock aria-hidden="true" />{l.quiet(host, lock.away.opensInMin)}</p>
		{/if}
	{:else}
		<p>{lock ? l.openBody(host) : l.openNobody}</p>
	{/if}
	{#snippet footer()}
		<div class="foot">
			{#if locked && lock}
				<Button variant="primary" size="action" block onclick={onask}
					><People aria-hidden="true" />{t.host.ask(host)}</Button
				>
			{/if}
			<Button variant="quiet" size="action" block onclick={onclose}>{t.state.ok}</Button>
		</div>
	{/snippet}
</ResponsiveSheet>

<style>
	p {
		margin: 0;
		color: var(--enc-color-text-secondary);
	}
	.quiet {
		display: flex;
		gap: var(--enc-space-sm);
		margin-top: var(--enc-space-sm);
		padding: var(--enc-space-sm) var(--enc-space-md);
		border-radius: var(--enc-radius-sm);
		background: var(--enc-color-status-warn-plate);
		color: var(--enc-color-text-primary);
	}
	.quiet :global(svg) {
		flex: none;
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		color: var(--enc-color-status-warn-fg);
	}
	.foot {
		display: grid;
		gap: var(--enc-space-sm);
	}
</style>
