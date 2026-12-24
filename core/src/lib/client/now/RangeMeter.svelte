<!-- NEW-02: the Range readout and its mini bar (r6 `.mbar`, `.v`), the 5th–95th block on the C2–C6 axis. Decorative
  to a screen reader: the control holding it carries the words. -->
<script lang="ts">
	import { t } from '$lib/copy';
	import type { RangeMeter } from './range';

	let { m }: { m: RangeMeter } = $props();
</script>

<span class="mbar" aria-hidden="true"
	><i style:left="{(m.left * 100).toFixed(1)}%" style:width="{(m.width * 100).toFixed(1)}%"></i></span
><span class="v" aria-hidden="true">{t.turn.sound.rangeValue(m.low, m.high)}</span>

<style>
	.mbar {
		position: relative;
		flex: 1;
		height: calc(2 * var(--enc-border-tube-pressed));
		border-radius: var(--enc-border-tube-pressed);
		background: var(--enc-color-surface-raised);
	}
	.mbar i {
		position: absolute;
		inset-block: 0;
		border-radius: var(--enc-border-tube-pressed);
		background: var(--enc-color-accent-add);
	}
	.v {
		font-weight: var(--enc-font-weight-semibold);
		white-space: nowrap;
	}
</style>
