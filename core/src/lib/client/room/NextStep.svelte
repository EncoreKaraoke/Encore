<!-- H-03 §3 the next step before the party starts: with a hard blocker, "Ready for tonight: N to fix" and why guests
  can't come in yet; with only soft problems, that and "Start the party anyway"; with none, "Start the party". The
  one primary (C-BTN-01). Start is joined-only, so no lock closes it (R4B-07, D-39). -->
<script lang="ts">
	import { t } from '$lib/copy';
	import { Button } from '$lib/components/ui/button';
	import Alert from '$lib/components/enc/icons/Alert.svelte';
	import Mic from '$lib/components/enc/icons/Mic.svelte';
	import type { NextStep } from './checks';

	interface Props {
		step: NextStep;
		offline: boolean;
		starting: boolean;
		onstart: () => void;
		onfix: () => void;
	}
	let { step, offline, starting, onstart, onfix }: Props = $props();

	const n = t.room.next;
	const wait = $derived(offline ? t.state.conn.wait : undefined);
</script>

<section class="next" data-region="next-step" data-step={step.kind}>
	{#if step.kind === 'ready'}
		<Button
			variant="primary"
			size="tall"
			block
			loading={starting}
			loadingLabel={n.starting}
			disabled={offline}
			disabledReason={wait}
			onclick={onstart}
			data-start><Mic aria-hidden="true" />{n.start}</Button
		>
		<p class="reason">{n.startReason}</p>
	{:else}
		<Button variant="primary" size="tall" block onclick={onfix} data-to-fix
			><Alert aria-hidden="true" />{n.toFix(step.n)}</Button
		>
		{#if step.kind === 'soft'}
			<Button
				variant="quiet"
				size="action"
				block
				loading={starting}
				loadingLabel={n.starting}
				disabled={offline}
				disabledReason={wait}
				onclick={onstart}
				data-start><Mic aria-hidden="true" />{n.startAnyway}</Button
			>
			<p class="reason">{n.anywayReason}</p>
		{:else}
			<p class="reason">{n.blockedReason.before}<b>{t.room.check.join.name}</b>{n.blockedReason.after}</p>
		{/if}
	{/if}
</section>

<style>
	.next {
		display: grid;
		gap: var(--enc-space-xs);
	}
	.reason {
		margin: 0;
		/* The prototype's paragraph measure, from the start edge (its `p` rule). */
		max-inline-size: var(--enc-size-measure);
		text-align: center;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.reason b {
		color: var(--enc-color-text-primary);
	}
</style>
