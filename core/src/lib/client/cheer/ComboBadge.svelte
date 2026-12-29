<!-- NEW-08's combo badge (proto `.combo`): "×N" above a cheer button while its combo runs. The badge changes 8 times a
  second, so a screen reader doesn't get it; the button keeps its name, and the count is said politely only as it
  reaches ×10 and ×25, by the pressed button's badge only, so two Claps on screen don't say it twice (#6285). -->
<script lang="ts">
	import { t } from '$lib/copy';
	import { pressedCheer } from './useCheerStream.svelte';

	let { n }: { n: number } = $props();
	let line = $state<HTMLElement>();
	const mine = $derived(!!line && !!pressedCheer()?.contains(line));
	const said = $derived(!mine ? '' : n >= 25 ? t.cheer.combo(25) : n >= 10 ? t.cheer.combo(10) : '');
</script>

<b class="badge" aria-hidden="true" data-combo-badge>{t.cheer.combo(n)}</b><span
	bind:this={line}
	class="vh"
	aria-live="polite"
	data-combo-said>{said}</span
>

<style>
	.badge {
		position: absolute;
		top: 0;
		right: 0;
		translate: 25% -50%;
		z-index: 1;
		min-width: var(--enc-size-icon);
		padding: 0 var(--enc-space-3xs);
		border-radius: var(--enc-radius-pill);
		background: var(--enc-color-accent-cheer);
		color: var(--enc-color-surface-base);
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-min);
		font-weight: var(--enc-font-weight-bold);
		font-variant-numeric: tabular-nums;
		line-height: var(--enc-font-line-height-snug);
		text-align: center;
		white-space: nowrap;
		pointer-events: none;
	}
</style>
