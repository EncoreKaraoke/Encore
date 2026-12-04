<script lang="ts">
	// S-04: still loading after 5 s says so, once, calmly; before that only the screen's loading words are read.
	import { t } from '$lib/copy';
	import Alert from '../icons/Alert.svelte';

	interface SlowLineProps {
		label: string;
		/** When loading began (ms, Date.now()). */
		since: number;
	}

	let { label, since }: SlowLineProps = $props();

	const SLOW_MS = 5_000;
	let slow = $state(false);
	$effect(() => {
		const left = since + SLOW_MS - Date.now();
		if (left <= 0) {
			slow = true;
			return;
		}
		slow = false;
		const timer = setTimeout(() => (slow = true), left);
		return () => clearTimeout(timer);
	});
</script>

{#if slow}
	<p class="slow" role="status">
		<Alert aria-hidden="true" />
		<span><b>{t.state.slow.title}</b> {t.state.slow.body}</span>
	</p>
{:else}
	<p class="vh" role="status">{label}</p>
{/if}

<style>
	.slow {
		display: flex;
		gap: var(--enc-space-xs);
		align-items: flex-start;
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.slow :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		flex: none;
		color: var(--enc-color-status-warn-fg);
	}
	b {
		color: var(--enc-color-text-primary);
	}
</style>
