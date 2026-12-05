<!-- 00-shell §6 DeviceBadge: the GPU/CPU square on a worker row (A-07). Hidden from assistive tech: the machine line
  says the same in words. -->
<script lang="ts">
	import { t } from '$lib/copy/en-admin';

	let { kind }: { kind: 'gpu' | 'cpu' } = $props();
</script>

<span class="badge" data-kind={kind} aria-hidden="true">{t.admin.parts.device[kind]}</span>

<style>
	.badge {
		display: inline-grid;
		place-items: center;
		flex: none;
		inline-size: var(--enc-size-tap-min);
		block-size: var(--enc-size-tap-min);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-surface-raised);
		color: var(--enc-color-text-secondary);
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-min);
		font-weight: var(--enc-font-weight-bold);
	}
	.badge[data-kind='gpu'] {
		color: var(--enc-color-status-ok-fg);
		border: var(--enc-border-hairline) solid var(--enc-color-status-ok-fg);
	}
</style>
