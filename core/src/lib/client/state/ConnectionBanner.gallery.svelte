<script module lang="ts">
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'ConnectionBanner', title: 'ConnectionBanner', surfaces: ['app'] };
</script>

<script lang="ts">
	// S-01 (02 C16): offline (the same in the line or not, lean #3548) and the "Connected" plate on return. Try again counts its taps here.
	import ConnectionBanner from './ConnectionBanner.svelte';

	let retries = $state(0);
	const onretry = () => retries++;
</script>

<div class="states">
	<div data-state="offline">
		<ConnectionBanner connection="reconnecting" showFor="offline" onretry={onretry} />
	</div>
	<div data-state="back">
		<ConnectionBanner connection="online" showFor="back" onretry={onretry} />
	</div>
	<div data-state="none">
		<ConnectionBanner connection="online" showFor="none" onretry={onretry} />
	</div>
	<output data-retries={retries} hidden></output>
</div>

<style>
	.states {
		display: grid;
		gap: var(--enc-space-md);
	}
</style>
