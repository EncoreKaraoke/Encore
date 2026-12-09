<!-- 00-shell §5.1: the phone's status pill over the tabs (the Now bar variant C pattern). One button that opens the box
  drawer; `compact` (the Status tab) shows the one short line, and 130 % text does too. -->
<script lang="ts">
	import Alert from '$lib/components/enc/icons/Alert.svelte';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import DotLine from '$lib/components/enc/DotLine.svelte';
	import type { Pulse } from '../pulse';

	interface Props {
		pulse: Pulse;
		compact: boolean;
		onopen: () => void;
	}
	let { pulse, compact, onopen }: Props = $props();
</script>

<div class="wrap">
	<button
		type="button"
		class="pill"
		data-level={pulse.level}
		data-region="admin-pill"
		aria-haspopup="dialog"
		aria-label={pulse.label}
		onclick={onopen}
	>
		<span class="grab" aria-hidden="true"></span>
		<span class="dot" aria-hidden="true">
			{#if pulse.level === 'ok'}<Check aria-hidden="true" />{:else}<Alert aria-hidden="true" />{/if}
		</span>
		<span class="tx">
			<!-- DotLine: a 390 phone wraps between items, never leaving "up" alone on a line. -->
			{#if compact}
				<b><DotLine text={pulse.short} /></b>
			{:else}
				<b
					><span class="l1"><DotLine text={pulse.line1} /></span><span class="s1"><DotLine text={pulse.short} /></span
					></b
				>
				<small><DotLine text={pulse.line2} /></small>
			{/if}
		</span>
		<span class="chev"><Back aria-hidden="true" /></span>
	</button>
</div>

<style>
	.wrap {
		padding: 0 var(--enc-space-sm) var(--enc-space-xs);
	}
	.pill {
		appearance: none;
		position: relative;
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		width: 100%;
		min-height: var(--enc-size-row);
		padding: var(--enc-space-sm) var(--enc-space-md);
		border: var(--enc-border-hairline) solid var(--enc-color-border-strong);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-bar);
		box-shadow: var(--enc-depth-toast);
		color: var(--enc-color-text-primary);
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.pill[data-level='warn'] {
		border-color: var(--enc-color-status-warn-fg);
	}
	.pill[data-level='no'] {
		border: var(--enc-border-tube) solid var(--enc-color-status-error-fg);
	}
	.grab {
		position: absolute;
		top: var(--enc-space-3xs);
		left: 50%;
		transform: translateX(-50%);
		width: calc(var(--enc-size-grab) * 0.75);
		height: var(--enc-space-3xs);
		border-radius: var(--enc-radius-pill);
		background: var(--enc-color-border-strong);
	}
	.dot {
		display: grid;
		place-items: center;
		flex: none;
		width: var(--enc-size-icon);
		height: var(--enc-size-icon);
		border-radius: 50%;
		background: var(--enc-color-status-ok-plate);
		color: var(--enc-color-status-ok-fg);
	}
	.pill[data-level='warn'] .dot {
		background: var(--enc-color-status-warn-plate);
		color: var(--enc-color-status-warn-fg);
	}
	.pill[data-level='no'] .dot {
		background: var(--enc-color-status-error-plate);
		color: var(--enc-color-status-error-text);
	}
	.dot :global(svg) {
		width: var(--enc-size-icon-xs);
		height: var(--enc-size-icon-xs);
	}
	.tx {
		display: grid;
		flex: 1 1 auto;
		gap: var(--enc-space-3xs);
		min-width: 0;
	}
	/* admin.css `.spill .tx b` and `small`: 1.25, between the ladder's snug and body. */
	b {
		font-size: var(--enc-font-size-phone-small);
		font-weight: var(--enc-font-weight-bold);
		line-height: 1.25;
	}
	small {
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-min);
		line-height: 1.25;
	}
	.s1 {
		display: none;
	}
	/* R2-19: at 130 % text the pill is one short line too. */
	:global(html[data-text='130']) .l1,
	:global(html[data-text='130']) small {
		display: none;
	}
	:global(html[data-text='130']) .s1 {
		display: block;
	}
	.chev {
		display: flex;
		flex: none;
		transform: rotate(90deg);
		color: var(--enc-color-text-secondary);
	}
	.chev :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
</style>
