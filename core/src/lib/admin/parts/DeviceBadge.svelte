<!-- 00-shell §6 DeviceBadge: the GPU/CPU square on a worker row (A-07). Hidden from assistive tech: the machine line
  says the same in words. -->
<script lang="ts">
	import { t } from '$lib/copy/en-admin';

	let { kind }: { kind: 'gpu' | 'cpu' } = $props();
</script>

<span class="badge" data-kind={kind} aria-hidden="true">{t.admin.parts.device[kind]}</span>

<style>
	/* The prototype's `.devbadge`: a row-art square in the row's own colour, the same for both kinds. */
	.badge {
		display: inline-grid;
		place-items: center;
		flex: none;
		inline-size: var(--enc-size-art-row);
		block-size: var(--enc-size-art-row);
		border: var(--enc-border-hairline) solid var(--enc-color-border-strong);
		border-radius: var(--enc-radius-sm);
		background: var(--enc-color-surface-raised);
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-min);
		font-weight: var(--enc-font-weight-black);
		letter-spacing: var(--enc-font-tracking-caps);
	}
</style>
