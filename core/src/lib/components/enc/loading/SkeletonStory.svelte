<script lang="ts">
	// S-04: your night's story card (G-34) that is loading: the card frame holding a heading, a title and a sub line.
	import { t } from '$lib/copy';

	interface Props {
		/** The screen's loading words, read out once; null when a `Loading` around it reads them. */
		label?: string | null;
	}

	let { label = t.state.loading.night }: Props = $props();
</script>

<div class="group" data-skeleton="story">
	{#if label}<p class="vh" role="status">{label}</p>{/if}
	<div class="card" aria-hidden="true">
		<span class="sk sk-h"></span>
		<span class="sk sk-t"></span>
		<span class="sk sk-s"></span>
	</div>
</div>

<style>
	.card {
		display: grid;
		padding: var(--enc-space-md);
		border: var(--enc-border-line) solid var(--enc-color-border-strong);
		border-radius: var(--enc-radius-md);
	}
</style>
