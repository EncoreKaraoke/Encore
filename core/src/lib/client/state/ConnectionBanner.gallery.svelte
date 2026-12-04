<script module lang="ts">
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'ConnectionBanner', title: 'ConnectionBanner', surfaces: ['app'] };
</script>

<script lang="ts">
	// S-01 (02 C16): offline while in the line (your place is kept), offline before or outside the line, and the
	// "Connected" plate on return. Try again counts its taps here.
	import ConnectionBanner from './ConnectionBanner.svelte';

	let retries = $state(0);
	const onretry = () => retries++;
</script>

<div class="states">
	<div data-state="offline-in-line">
		<ConnectionBanner connection="reconnecting" showFor="offline" inLine={true} onretry={onretry} />
	</div>
	<div data-state="offline">
		<ConnectionBanner connection="offline" showFor="offline" inLine={false} onretry={onretry} />
	</div>
	<div data-state="back">
		<ConnectionBanner connection="online" showFor="back" inLine={true} onretry={onretry} />
	</div>
	<div data-state="none">
		<ConnectionBanner connection="online" showFor="none" inLine={true} onretry={onretry} />
	</div>
	<output data-retries={retries} hidden></output>
</div>

<style>
	.states {
		display: grid;
		gap: var(--enc-space-md);
	}
</style>
