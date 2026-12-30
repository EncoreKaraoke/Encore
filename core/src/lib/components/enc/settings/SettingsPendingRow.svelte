<!-- ENC-NGSET-002 in-row pending (settings.md §2, §4): a row that has asked and is waiting, with its one way back.
  "Asked Maya" over "You can take it in 2:00" and Cancel; "Asked Sam to host" and Undo. With `until`, the second line
  counts down each second and `onexpire` runs at 0:00 (Take host's offer to take it now). Replaces the Take host and
  Make host sheets. -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { kitWords } from '../kit-words';
	import { tapOfflineSoon } from '../disclosure/tap-offline';

	interface Props {
		/** "Asked Maya". */
		label: string;
		/** The second line, given the time left as "2:00" when there is a count. */
		sub?: (left: string) => string;
		/** When the wait ends, epoch ms. */
		until?: number;
		/** "Cancel" or "Undo". */
		action: string;
		onaction: () => void;
		onexpire?: () => void;
		/** #6363: a second way back before `action`, as Cancel beside Take host now at 0:00. */
		back?: { label: string; onaction: () => void };
		/** S-01 §6 (#6335): offline the actions are aria-disabled with the connection's reason, and a tap toasts it. */
		offline?: boolean;
	}
	let { label, sub, until, action, onaction, onexpire, back, offline = false }: Props = $props();
	const id = $props.id();
	const why = kitWords().tapOffline;

	let now = $state(Date.now());
	const left = $derived(until === undefined ? 0 : Math.max(0, Math.ceil((until - now) / 1000)));
	const clock = $derived(`${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`);

	onMount(() => {
		if (until === undefined) return;
		const t = setInterval(() => {
			now = Date.now();
			if (left > 0) return;
			clearInterval(t);
			onexpire?.();
		}, 1000);
		return () => clearInterval(t);
	});
</script>

<div class="row" data-pending-row>
	<span class="tx">
		<span>{label}</span>
		{#if sub}<span class="t2" aria-live={until === undefined ? undefined : 'off'}>{sub(clock)}</span>{/if}
	</span>
	{#if back}
		<button
			type="button"
			class="act"
			aria-disabled={offline || undefined}
			aria-describedby={offline ? `${id}-o` : undefined}
			onclick={offline ? tapOfflineSoon : back.onaction}>{back.label}</button
		>
	{/if}
	<button
		type="button"
		class="act"
		aria-disabled={offline || undefined}
		aria-describedby={offline ? `${id}-o` : undefined}
		onclick={offline ? tapOfflineSoon : onaction}>{action}</button
	>
	{#if offline}<span id="{id}-o" hidden>{why}</span>{/if}
</div>

<style>
	.row {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-tap);
		padding: var(--enc-space-xs) var(--enc-space-base);
		background: var(--enc-color-surface-raised);
		font-size: var(--enc-font-size-phone-body);
		color: var(--enc-color-text-primary);
	}
	.tx {
		flex: 1;
		min-width: 0;
		display: grid;
	}
	.t2 {
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
		font-variant-numeric: tabular-nums;
	}
	.act {
		appearance: none;
		flex: none;
		min-height: var(--enc-size-tap);
		padding: 0 var(--enc-space-base);
		border-radius: var(--enc-radius-pill);
		border: var(--enc-border-line) solid var(--enc-color-border-strong);
		background: var(--enc-color-surface-base);
		color: var(--enc-color-text-primary);
		font: inherit;
		font-weight: var(--enc-font-weight-bold);
		cursor: pointer;
	}
	.act[aria-disabled='true'] {
		cursor: not-allowed;
		color: var(--enc-color-text-secondary);
	}
</style>
