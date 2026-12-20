<script lang="ts">
	// S-04: still loading after 5 s says so, once, calmly; before that only the screen's loading words are read.
	// Offline it never says so: the S-01 banner already says why (S-04 §5).
	import Clock from '../icons/Clock.svelte';
	import { kitWords } from '../kit-words';

	interface SlowLineProps {
		label: string;
		/** When loading began (ms, Date.now()). */
		since: number;
		/** The phone is not online (`party.connection !== 'online'`). */
		offline?: boolean;
	}

	let { label, since, offline = false }: SlowLineProps = $props();
	const kit = kitWords();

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

{#if slow && !offline}
	<p class="slow" role="status">
		<Clock aria-hidden="true" />
		<span><b>{kit.loading.slow}</b></span>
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
