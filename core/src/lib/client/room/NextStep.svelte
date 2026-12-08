<!-- H-03 §3 the next step before the party starts: with a hard blocker, "N to fix"; with only soft problems, that and
  "Start the party anyway"; with none, "Start the party". No reason lines (lean): why guests can't come in yet is the
  checks' (i). The one primary (C-BTN-01). Start is joined-only, so no lock closes it (R4B-07, D-39). -->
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
		{/if}
	{/if}
</section>

<style>
	.next {
		display: grid;
		gap: var(--enc-space-xs);
	}
</style>
