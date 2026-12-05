<!-- G-34 Your night. A load that failed (not a 404) is S-02's line. -->
<script lang="ts">
	import { t } from '$lib/copy';
	import { invalidateAll } from '$app/navigation';
	import { Button } from '$lib/components/ui/button';
	import YourNight from '$lib/client/you/YourNight.svelte';

	let { data } = $props();
</script>

{#if data.night}
	<YourNight night={data.night} />
{:else}
	<main data-screen="G-34" class="failed" role="alert">
		<p>{t.state.someDidntLoad}</p>
		<span><Button variant="secondary" size="tap" onclick={() => void invalidateAll()}>{t.state.tryAgain}</Button></span>
	</main>
{/if}

<style>
	.failed {
		display: grid;
		gap: var(--enc-space-sm);
		justify-items: start;
		padding: var(--enc-space-xl) var(--enc-space-base);
	}
	.failed p {
		margin: 0;
		color: var(--enc-color-text-secondary);
	}
</style>
