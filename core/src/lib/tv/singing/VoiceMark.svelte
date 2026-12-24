<!-- ENC-NGTV-004 (next-gen tv/README.md Duets): a duet voice's mark, by shape and slot colour: a disc for the first
  voice, a diamond for the second, so the two read apart without the colour (DL-BLD-171). Named for a reader. -->
<script lang="ts">
	import type { PersonView } from '$lib/party/types';
	import { slotColour } from '$lib/components/enc/singer/singer';

	let { person, voice }: { person: Pick<PersonView, 'firstName' | 'slot'>; voice: 'a' | 'b' } = $props();
</script>

<svg
	class="mark"
	viewBox="0 0 24 24"
	role="img"
	aria-label={person.firstName}
	data-voice={voice}
	style:--s={slotColour(person.slot)}
>
	{#if voice === 'a'}<circle cx="12" cy="12" r="8" />{:else}<path d="M12 3l9 9-9 9-9-9z" />{/if}
</svg>

<style>
	.mark {
		flex: none;
		inline-size: var(--mark-size, 1em);
		block-size: var(--mark-size, 1em);
		fill: var(--s);
	}
</style>
