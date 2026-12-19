<script module lang="ts">
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'SlotPicker', title: 'SlotPicker', surfaces: ['app'] };
</script>

<script lang="ts">
	// C-SLOT-01: ten colours, two already taken (one of them the selected one, which R9 allows), and a 16-character
	// taken name for the "…" cut. G-30's `named` form writes "{Name} too" under every taken swatch. Sample names.
	import type { Slot } from '$lib/contract';
	import { t } from '$lib/copy';
	import SlotPicker from './SlotPicker.svelte';

	let value = $state<Slot>(4);
	let namedValue = $state<Slot>(4);
	const words = { ...t.join.colour, taken: t.you.name.slotTaken };
	const taken: Partial<Record<Slot, string>> = { 2: 'Jo', 4: 'Priya', 9: 'Maximilianna Lee' };
</script>

<div data-state="picker" data-value={value}>
	<SlotPicker bind:value={value} words={words} taken={taken} initial="Sam" onchange={() => {}} />
</div>
<div data-state="named" data-value={namedValue}>
	<SlotPicker bind:value={namedValue} words={words} taken={taken} initial="Sam" onchange={() => {}} named />
</div>
