<!-- A sentence built with `markName` (names.ts): its words as text, each name in its own <bdi> (TVS-12). -->
<script lang="ts">
	import { nameParts } from './names';

	let { text }: { text: string } = $props();
	const parts = $derived(nameParts(text));
</script>

{#each parts as part, i (i)}{#if i % 2}<bdi>{part}</bdi>{:else}{part}{/if}{/each}
