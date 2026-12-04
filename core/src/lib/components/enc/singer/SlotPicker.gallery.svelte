<script module lang="ts">
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'SlotPicker', title: 'SlotPicker', surfaces: ['app'] };
</script>

<script lang="ts">
	// C-SLOT-01: ten colours, two already taken (one of them the selected one, which R9 allows). Sample names.
	import type { Slot } from '$lib/contract';
	import SlotPicker from './SlotPicker.svelte';

	let value = $state<Slot>(4);
	const taken: Partial<Record<Slot, string>> = { 2: 'Jo', 4: 'Priya' };
</script>

<div data-state="picker" data-value={value}>
	<SlotPicker bind:value={value} taken={taken} initial="Sam" onchange={() => {}} />
</div>
