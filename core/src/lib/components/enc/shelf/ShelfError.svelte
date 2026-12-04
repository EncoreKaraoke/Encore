<!-- C-SHELF-01: in place of the shelves that didn't load, the line, a quiet Try again, and what still works
  (prototype app.js:360). The shelves that did load stay above it. -->
<script lang="ts">
	import { t } from '$lib/copy';
	import Button from '$lib/components/ui/button/button.svelte';
	import Alert from '../icons/Alert.svelte';

	let { onretry }: { onretry: () => void } = $props();
</script>

<div class="err">
	<p class="line" role="status">
		<Alert aria-hidden="true" /><span>{t.discover.error}</span>
		<Button variant="quiet" size="tap" onclick={onretry}>{t.state.tryAgain}</Button>
	</p>
	<p class="note">{t.discover.errorNote}</p>
</div>

<style>
	.err {
		display: grid;
		gap: var(--enc-space-xs);
	}
	p {
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
	}
	.line {
		display: flex;
		align-items: center;
		gap: var(--enc-space-xs);
		flex-wrap: wrap;
		color: var(--enc-color-text-primary);
	}
	.line > :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		color: var(--enc-color-status-error-fg);
		flex: none;
	}
	.note {
		color: var(--enc-color-text-secondary);
	}
</style>
