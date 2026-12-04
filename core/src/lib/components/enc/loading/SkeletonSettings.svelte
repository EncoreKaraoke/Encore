<script lang="ts">
	// S-04: a room settings page (C13) that is loading: rows the height of a SettingsRow, label and helper lines.
	import { t } from '$lib/copy';

	interface Props {
		count?: number;
		/** The screen's loading words, read out once; null when a `Loading` around it reads them. */
		label?: string | null;
	}

	let { count = 4, label = t.state.loading.generic }: Props = $props();
</script>

<div class="group" data-skeleton="settings">
	{#if label}<p class="vh" role="status">{label}</p>{/if}
	<ul aria-hidden="true">
		{#each { length: count }, i (i)}
			<li>
				<span class="sk sk-t"></span>
				<span class="sk sk-s"></span>
			</li>
		{/each}
	</ul>
</div>

<style>
	ul {
		display: grid;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	/* SettingsRow's box: at least a row tall, the same padding. */
	li {
		display: grid;
		align-content: center;
		min-height: var(--enc-size-row);
		padding: var(--enc-space-xs) var(--enc-space-base);
	}
</style>
