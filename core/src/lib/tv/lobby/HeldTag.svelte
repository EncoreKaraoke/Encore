<!-- The quiet On hold tag (T-02 §3, SHARED LineCard + LineRow): a clock before its word. One component for a held
  LineRow and a held hero's song line (DL-BLD-173), so both draw the same colours. It never shrinks. -->
<script lang="ts">
	import { t } from '$lib/copy/en-tv';
	import Clock from '$lib/components/enc/icons/Clock.svelte';
</script>

<span class="held" data-held><Clock aria-hidden="true" /><span class="word">{t.tv.line.onHold}</span></span>

<style>
	.held {
		flex: none;
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-2xs);
		color: var(--enc-color-text-secondary);
		padding: 0 var(--enc-space-xs);
		border-radius: var(--enc-radius-tv-xs);
		background: var(--enc-color-surface-raised);
		font-size: var(--enc-font-size-tv960-secondary);
		white-space: nowrap;
	}
	.held :global(svg) {
		flex: none;
		width: 1em;
		height: 1em;
	}
</style>
