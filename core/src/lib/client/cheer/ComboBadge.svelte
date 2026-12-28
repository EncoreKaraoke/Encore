<!-- NEW-08's combo badge (proto `.combo`): "×N" above a cheer button while its combo runs. The button's name carries
  the count ("Clap, 12"), so the badge is hidden from a screen reader. -->
<script lang="ts">
	import { t } from '$lib/copy';

	let { n }: { n: number } = $props();
</script>

<b class="badge" aria-hidden="true" data-combo-badge>{t.cheer.combo(n)}</b>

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
